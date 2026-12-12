package atlas

const rate int64 = 800
const divisor int64 = 365 * day * 10000

func interest(principal, seconds, carry int64) (int64, int64) {
	elapsed := seconds * rate
	due := mul(principal, elapsed, divisor)
	// Reconstruct the exact remainder without overflow via two small factors.
	r := principal % divisor
	hi, lo := r/100000, r%100000
	rem := ((hi*elapsed%divisor)*100000 + lo*elapsed + carry) % divisor
	if rem < carry {
		due++
	}
	return due, rem
}

// Each lender owns an integer cash claim. Allocate rounding to the final
// participant, evolving both the numerator and the denominator.
func distribute(v, amount int64, loss bool) {
	total := int64(0)
	for i := 0; i < 9; i++ {
		total += users[i].pos[v].supply
	}
	if !loss && total == 0 {
		funds[v].reserves += amount
		return
	}
	for i := 0; i < 9 && amount > 0; i++ {
		p := &users[i].pos[v]
		if p.supply == 0 {
			continue
		}
		cut := mul(amount, p.supply, total)
		total -= p.supply
		amount -= cut
		if loss {
			require(p.supply >= cut, "loss exceeds claims")
			p.supply -= cut
		} else {
			p.supply += cut
		}
	}
	require(amount == 0, "unassigned amount")
}
func accrue(v, seconds int64) {
	amount := int64(0)
	for i := 0; i < 9; i++ {
		p := &users[i].pos[v]
		if p.principal > 0 {
			due, r := interest(p.principal, seconds, p.interestCarry)
			p.interestCarry = r
			p.debt += due
			amount += due
		}
		if p.leveragePrincipal > 0 {
			due, r := interest(p.leveragePrincipal, seconds, p.leverCarry)
			p.leverCarry = r
			p.advance += due
			amount += due
		}
	}
	if amount > 0 {
		f := &funds[v]
		f.loans += amount
		f.reserves += amount / 10
		distribute(v, amount-amount/10, false)
	}
}
func eligible(v, s int64) int64 {
	return mul(mul(value(v, s), 10000-costBps, 10000), 9500, 10000)
}
func solvent(v, s, debt int64) {
	fresh()
	require(debt <= mul(eligible(v, s), 4000, 10000), "40% borrowing limit exceeded")
}
func lend(v, x int64) {
	positive(x)
	f := &funds[v]
	require(x <= f.cash && x <= limit-f.loans, "insufficient market liquidity")
	f.cash -= x
	f.loans += x
}
func payment(v, who, x int64, lever bool) {
	positive(x)
	p := &users[who].pos[v]
	f := &funds[v]
	if lever {
		require(x <= p.advance, "above outstanding advance")
		p.advance -= x
		p.leveragePrincipal = min(p.leveragePrincipal, p.advance)
		if p.advance == 0 {
			p.leverCarry = 0
		}
	} else {
		require(x <= p.debt, "above outstanding debt")
		p.debt -= x
		p.principal = min(p.principal, p.debt)
		if p.debt == 0 {
			p.interestCarry = 0
		}
	}
	f.cash += x
	f.loans -= x
}
func writeOff(v, x int64) {
	f := &funds[v]
	f.badDebt += x
	f.loans -= x
	used := min(f.reserves, x)
	f.reserves -= used
	f.loss += x - used
	distribute(v, x-used, true)
}
func liquidate(who, v, owner, amount, mode int64) {
	fresh()
	member(owner)
	positive(amount)
	require(owner != who && mode <= 1, "invalid liquidation target")
	p := &users[owner].pos[v]
	s, debt := p.locked, p.debt
	if mode == 1 {
		s = p.leverage
		debt = p.advance
	}
	val := eligible(v, s)
	require(s > 0 && debt > mul(val, 6000, 10000), "healthy position")
	maxPay := mul(val, 10000, 10500)
	if maxPay == 0 {
		maxPay = 1
	}
	if debt <= maxPay {
		maxPay = ceil(debt, 1, 2)
	}
	require(amount <= maxPay && amount <= debt, "liquidation exceeds close factor or recovery")
	// Repayments at the recovery bound exhaust collateral, crystalizing shortfall.
	seize := s
	if amount < mul(val, 10000, 10500) {
		seize = min(s, ceil(amount, s*105, val*100))
	}
	debit(who, amount)
	payment(v, owner, amount, mode == 1)
	users[who].pos[v].free += seize
	if mode == 1 {
		p.leverage -= seize
		p.equity -= mul(p.equity, seize, s)
		if p.leverage == 0 {
			writeOff(v, p.advance)
			p.advance = 0
			p.leveragePrincipal = 0
			p.leverCarry = 0
		}
	} else {
		p.locked -= seize
		if p.locked == 0 {
			writeOff(v, p.debt)
			p.debt = 0
			p.principal = 0
			p.interestCarry = 0
		}
	}
}
func creditAction(who int64, op string, v, x, y, z int64) {
	valid(v)
	p := &users[who].pos[v]
	f := &funds[v]
	if op != "optIn" && op != "liquidate" {
		positive(x)
	}
	switch op {
	case "supply":
		debit(who, x)
		f.cash += x
		p.supply += x
	case "unsupply":
		require(x <= p.supply && x <= f.cash, "supply exceeds available cash")
		f.cash -= x
		p.supply -= x
		credit(who, x)
	case "lock":
		take(who, v, x)
		p.locked += x
	case "unlock":
		require(p.locked >= x, "insufficient locked shares")
		if p.debt > 0 {
			solvent(v, p.locked-x, p.debt)
		}
		p.locked -= x
		p.free += x
	case "borrow":
		available()
		solvent(v, p.locked, p.debt+x)
		lend(v, x)
		p.debt += x
		p.principal += x
		credit(who, x)
	case "repay":
		debit(who, x)
		payment(v, who, x, false)
	case "liquidate":
		liquidate(who, v, x, y, z)
	case "optIn":
		require(x == 0 || x == 1, "choose on or off")
		p.opted = x == 1
	case "feeRepay":
		available()
		fresh()
		positive(y)
		require(p.opted && p.debt >= x, "opt in and quote within debt")
		accrued, _ := earned(v, p.locked)
		require(x <= accrued && x >= y, "fee share below request or minimum")
		// Redeem only embedded wGNOT. Burning receipt value preserves remaining NAV.
		saveAccrued(v)
		burnShares := ceil(x, f.shares, value(v, f.shares))
		require(burnShares > 0 && burnShares < p.locked, "insufficient receipt value")
		f.basis -= mul(f.basis, burnShares, f.shares)
		f.holdGns -= mul(f.holdGns, burnShares, f.shares)
		f.holdWrapped -= mul(f.holdWrapped, burnShares, f.shares)
		f.shares -= burnShares
		f.liquid = min(f.liquid, f.shares)
		p.locked -= burnShares
		f.wrapped -= x
		f.fees -= x
		resetBasis(v)
		f.realized += x
		f.harvested += x
		if f.fees+f.gnsFees+f.rewards > 0 {
			harvest(v)
		}
		payment(v, who, x, false)
	case "leverage":
		require(y > 0 && y <= x/2 && users[who].pos[0].debt == 0 && users[who].pos[1].debt == 0, "advance capped at half of unencumbered equity")
		debit(who, x)
		lend(v, y)
		p.leverage += deploy(v, x+y, z, 500)
		p.advance += y
		p.leveragePrincipal += y
		p.equity += x
		solvent(v, p.leverage, p.advance)
	case "close":
		require(x <= p.leverage, "insufficient leveraged units")
		net := recoverLP(v, x, y, 500)
		due := ceil(p.advance, x, p.leverage)
		require(net >= due, "insufficient proceeds to repay advance")
		if due > 0 {
			payment(v, who, due, true)
		}
		p.equity -= mul(p.equity, x, p.leverage)
		p.leverage -= x
		credit(who, net-due)
		if p.leverage > 0 && p.advance > 0 {
			solvent(v, p.leverage, p.advance)
		}
	}
}
