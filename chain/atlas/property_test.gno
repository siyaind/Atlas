package atlas

import "testing"

// Deterministic Park-Miller stream. The largest intermediate fits int64.
type scenarioRng struct {
	seed int64
}

func (r *scenarioRng) next(n int64) int64 {
	r.seed = r.seed * 48271 % 2147483647
	return r.seed % n
}

// Count physical inventory once. Loan balances, lender claims, receipt shares
// and unrealized earnings are claims against these assets, not more assets.
func propertyInventory() (int64, int64) {
	native, gns := poolWrapped+sink+project.cash, poolGns
	for i := 0; i < len(books); i++ {
		native += books[i].cash
	}
	for i := 0; i < len(users); i++ {
		native += users[i].cash + users[i].wrapped
		gns += users[i].gns
	}
	for v := 0; v < len(funds); v++ {
		f := &funds[v]
		native += f.wrapped + f.pendingWrapped + f.cash
		gns += f.gns + f.pendingGns
	}
	return native, gns - issued
}

func assertPropertyInventory(t *testing.T, native, gns int64) {
	checkBooks()
	w, g := propertyInventory()
	if native != w || gns != g {
		t.Fatalf("physical inventory mismatch (ugnot, GNS delta net of issuance) = (%d, %d)", w-native, g-gns)
	}
}

func propertyRejected(t *testing.T, want string, who int64, op string, a, b, c, d int64) {
	defer func() {
		if got := recover(); got != want {
			t.Fatalf("%s expected rejection %s, got %v", op, want, got)
		}
	}()
	dispatch(who, op, a, b, c, d)
}

func TestPropertyVaultRoundingAndShareSegregation(t *testing.T) {
	r := scenarioRng{seed: 2671}
	for round := 0; round < 12; round++ {
		resetForTest()
		v := r.next(2)
		feeBps = 1 + r.next(120)
		for who := int64(0); who < 3; who++ {
			dispatch(who, "fund", 1000*unit, 0, 0, 0)
			dispatch(who, "approveTokens", 1000*unit, 0, 0, 0)
		}
		w, g := propertyInventory()
		a := 10*unit + r.next(90*unit)
		b := 100*unit + r.next(80*unit)
		dispatch(0, "deposit", v, a, a, 1)
		dispatch(1, "deposit", v, b, b, 1)
		p := &users[0].pos[v]
		if funds[v].shares != 2*(a+b) || p.free != 2*a {
			t.Fatal("unexpected initial supply")
		}
		post := a/2 + r.next(a/2)
		lock := r.next(a-1) + 1
		limitPrice := 800000 + r.next(400000)
		dispatch(0, "approve", v, 2, 2*a, 0)
		dispatch(0, "offer", v, post, limitPrice, now+day)
		dispatch(0, "lock", v, lock, 0, 0)
		propertyRejected(t, "insufficient free shares", 2, "transferFrom", v, 0, 2, p.free+1)
		if p.free != 2*a-post-lock || p.posted != post || p.locked != lock {
			t.Fatal("allowance bypassed encumbrance")
		}
		bought := 1 + r.next(post-1)
		payment := (bought*limitPrice + unit - 1) / unit
		dispatch(2, "fill", 1, bought, payment, 0)
		dispatch(0, "cancel", 1, 0, 0, 0)
		if balance(0) != 1000*unit+payment || balance(2) != 1000*unit-payment ||
			p.posted != 0 || p.free != 2*a-bought-lock || users[2].pos[v].free != bought {
			t.Fatal("escrow or rounded payment mismatch")
		}
		dispatch(0, "unlock", v, lock, 0, 0)
		dispatch(2, "swap", 0, 42*unit+r.next(unit), 1, now+day)
		dispatch(2, "swap", 1, 10*unit+r.next(unit), 1, now+day)
		advance(1 + r.next(15*day))
		assertPropertyInventory(t, w, g)
		for who := int64(0); who < 3; who++ {
			quantity := users[who].pos[v].free
			f := &funds[v]
			// These bounded operands fit in 64 bits, so this calculation
			// does not share the protocol's mul-div implementation.
			wantG, wantW := f.gns*quantity/f.shares, f.wrapped*quantity/f.shares
			beforeG, beforeW := users[who].gns, users[who].wrapped
			paused = true
			dispatch(who, "withdraw", v, quantity, 0, 0)
			id := lastExit
			propertyRejected(t, "dependency paused, resume to continue", 7, "settle", id, 0, 0, 0)
			assertPropertyInventory(t, w, g)
			paused = false
			dispatch(7, "settle", id, 0, 0, 0)
			dispatch(who, "claim", id, 0, 0, 0)
			propertyRejected(t, "not your claim or already claimed", who, "claim", id, 0, 0, 0)
			if users[who].gns-beforeG != wantG || users[who].wrapped-beforeW != wantW || users[who].pos[v].queued != 0 {
				t.Fatal("redemption or single-claim invariant failed")
			}
			assertPropertyInventory(t, w, g)
		}
		if funds[v].shares+funds[v].gns+funds[v].wrapped != 0 {
			t.Fatal("last redemption failed to receive dust")
		}
	}
}

func TestPropertyInterestPartitionAndCarry(t *testing.T) {
	resetForTest()
	r := scenarioRng{seed: 9743}
	for i := 0; i < 128; i++ {
		// Whole-day total but an arbitrary second between the calls.
		// 8% simple annual interest is exactly 2/25 of principal.
		amount := 1 + r.next(limit)
		days := 1 + r.next(365)
		seconds := days * day
		first := 1 + r.next(seconds-1)
		a, carry := interest(amount, first, 0)
		b, residual := interest(amount, seconds-first, carry)
		total, end := interest(amount, seconds, 0)
		if total != amount*days*2/(365*25) || a+b != total || end != residual || end < 0 || end >= divisor {
			t.Fatalf("interest depends on partition for %d ugnot at %d seconds", amount, seconds)
		}
	}
}

func TestPropertyOneMicroShareWithFeesAndRewards(t *testing.T) {
	resetForTest()
	feeBps = 30
	dispatch(0, "fund", 100*unit, 0, 0, 0)
	dispatch(2, "fund", 10*unit, 0, 0, 0)
	w, g := propertyInventory()
	dispatch(0, "approveTokens", 100*unit, 0, 0, 0)
	dispatch(0, "deposit", 0, 100*unit, 100*unit, 1)
	dispatch(2, "swap", 1, 10*unit, 1, now+day)
	advance(day)
	if funds[0].gnsFees == 0 || funds[0].rewards == 0 {
		t.Fatal("missing test accrual")
	}
	dispatch(0, "withdraw", 0, 200*unit-1, 0, 0)
	assertPropertyInventory(t, w, g)
	f := &funds[0]
	if f.shares != 1 || f.gns != 1 || f.gnsFees+f.rewards > f.gns {
		t.Fatal("two rounded earnings buckets exceeded last holder's inventory")
	}
	dispatch(7, "settle", lastExit, 0, 0, 0)
	dispatch(0, "claim", lastExit, 0, 0, 0)
	dispatch(0, "withdraw", 0, 1, 0, 0)
	if users[0].pos[0].queued > 0 {
		dispatch(7, "settle", lastExit, 0, 0, 0)
		dispatch(0, "claim", lastExit, 0, 0, 0)
	}
	if f.gns+f.gnsFees+f.rewards+f.wrapped+f.shares != 0 {
		t.Fatal("dust remained after final claim")
	}
	assertPropertyInventory(t, w, g)
}

func TestPropertyCreditRepaymentReservesAndBadDebt(t *testing.T) {
	r := scenarioRng{seed: 27643}
	for round := 0; round < 12; round++ {
		resetForTest()
		emission = 0
		v := r.next(2)
		for _, who := range []int64{0, 1, 2, 6} {
			dispatch(who, "fund", 2000*unit, 0, 0, 0)
		}
		w, g := propertyInventory()
		lenderA := 200*unit + r.next(600*unit)
		lenderB := 1000*unit - lenderA
		dispatch(1, "supply", v, lenderA, 0, 0)
		dispatch(2, "supply", v, lenderB, 0, 0)
		// A GNS-heavy starting portfolio makes reserve exhaustion possible.
		size := 10*unit + r.next(100*unit)
		dispatch(0, "approveTokens", 10*size, 0, 0, 0)
		dispatch(0, "deposit", v, 9*size, size, 1)
		dispatch(0, "lock", v, 10*size, 0, 0)
		principal := 3 * size
		dispatch(0, "borrow", v, principal, 0, 0)
		days := 1 + r.next(180)
		advance(days * day)
		interestDue := principal * days * 2 / (365 * 25)
		partial := interestDue + 1 + r.next(size)
		remaining := principal + interestDue - partial
		dispatch(0, "repay", v, partial, 0, 0)
		p := &users[0].pos[v]
		f := &funds[v]
		if p.debt != remaining || p.principal != remaining || f.reserves != interestDue/10 {
			t.Fatal("partial payment did not retire interest first")
		}
		if round%3 == 0 {
			dispatch(0, "repay", v, remaining, 0, 0)
			dispatch(0, "unlock", v, 10*size, 0, 0)
			if p.locked != 0 || p.debt != 0 || p.interestCarry != 0 || f.loans != 0 {
				t.Fatal("full repayment did not release collateral")
			}
		} else {
			quote := 1000 + r.next(20000)
			dispatch(8, "price", quote, 0, 0, 0)
			eligibleValue := (size + 9*size*quote/unit) * 95 / 100
			pay := eligibleValue * 100 / 105
			writtenOff := remaining - pay
			reserves := interestDue / 10
			if writtenOff <= reserves {
				t.Fatal("expected insolvency")
			}
			dispatch(6, "liquidate", v, 0, pay, 0)
			if p.locked != 0 || p.debt != 0 || users[6].pos[v].free != 10*size || f.badDebt != writtenOff ||
				f.loss != writtenOff-reserves || f.reserves != 0 || f.loans != 0 {
				t.Fatal("collateral, reserve or bad-debt accounting mismatch")
			}
			propertyRejected(t, "healthy position", 6, "liquidate", v, 0, 1, 0)
		}
		claims := users[1].pos[v].supply + users[2].pos[v].supply
		if claims != 1000*unit+interestDue-interestDue/10-f.loss || claims+f.reserves != f.cash {
			t.Fatal("loss allocation did not reconcile to cash")
		}
		for _, lender := range []int64{1, 2} {
			dispatch(lender, "unsupply", v, users[lender].pos[v].supply, 0, 0)
		}
		assertPropertyInventory(t, w, g)
	}
}

func TestPropertyLeveragedCloseAndLiquidation(t *testing.T) {
	r := scenarioRng{seed: 88713}
	for round := 0; round < 10; round++ {
		resetForTest()
		v := r.next(2)
		feeBps, costBps = 1+r.next(80), 1+r.next(50)
		for _, who := range []int64{0, 1, 6} {
			dispatch(who, "fund", 1000*unit, 0, 0, 0)
		}
		w, g := propertyInventory()
		dispatch(1, "supply", v, 500*unit, 0, 0)
		equity := 50*unit + r.next(100*unit)
		dispatch(0, "leverage", v, equity, equity/2, 1)
		p := &users[0].pos[v]
		if p.free != 0 || p.locked != 0 || p.leverage == 0 {
			t.Fatal("leverage escaped collateral custody")
		}
		if round%2 == 0 {
			dispatch(8, "price", 1000+r.next(20000), 0, 0, 0)
			start := p.leverage
			dispatch(6, "liquidate", v, 0, p.advance/2, 1)
			if users[6].pos[v].free+p.leverage != start || users[6].pos[v].free == 0 {
				t.Fatal("liquidation failed to transfer real collateral")
			}
		} else {
			shares := p.leverage
			part := shares/4 + r.next(shares/2)
			advance := p.advance
			dispatch(0, "close", v, part, 1, 0)
			if shares-part != p.leverage || p.advance != advance-(advance*part+shares-1)/shares {
				t.Fatal("partial unwind did not round debt upward")
			}
		}
		dispatch(0, "close", v, p.leverage, 1, 0)
		if p.leverage != 0 || p.advance != 0 || p.equity != 0 || funds[v].loans != 0 || funds[v].cash != 500*unit {
			t.Fatal("close failed to pay credit pool first")
		}
		propertyRejected(t, "insufficient leveraged units", 0, "close", v, 1, 1, 0)
		assertPropertyInventory(t, w, g)
	}
}

func TestPropertyIncreaseLeverageAndRetireInterestFirst(t *testing.T) {
	resetForTest()
	feeBps, costBps, emission = 30, 10, 0
	dispatch(0, "fund", 200*unit, 0, 0, 0)
	dispatch(1, "fund", 300*unit, 0, 0, 0)
	w, g := propertyInventory()
	dispatch(1, "supply", 0, 300*unit, 0, 0)
	dispatch(0, "leverage", 0, 100*unit, 50*unit, 1)
	p := &users[0].pos[0]
	original := p.leverage
	dispatch(0, "leverage", 0, 60*unit, 25*unit, 1)
	if p.leverage <= original || p.advance != 75*unit || p.equity != 160*unit || p.free != 0 || balance(0) != 40*unit {
		t.Fatal("increase released temporary funds or failed to aggregate debt")
	}
	advance(365 * day)
	if p.advance != 81*unit || p.leveragePrincipal != 75*unit {
		t.Fatal("annual advance interest mismatch")
	}
	dispatch(8, "price", unit, 0, 0, 0)
	// Sell a small portion that pays accrued interest only.
	dispatch(0, "close", 0, p.leverage/20, 1, 0)
	if p.advance >= 81*unit || p.advance <= 75*unit || p.leveragePrincipal != 75*unit {
		t.Fatal("partial deleverage unexpectedly retired principal")
	}
	dispatch(0, "close", 0, p.leverage, 1, 0)
	if p.advance != 0 || p.leverage != 0 || p.leveragePrincipal != 0 || funds[0].cash != 306*unit ||
		funds[0].reserves != 600000 || users[1].pos[0].supply != 305400000 || balance(0) >= 194*unit {
		t.Fatal("close must retire all interest and costs before returning residual equity")
	}
	assertPropertyInventory(t, w, g)
}

func TestPropertyTreasuryEarningsAndApprovers(t *testing.T) {
	r := scenarioRng{seed: 63253}
	for i := 0; i < 6; i++ {
		startProjectTest()
		feeBps, costBps = 30, 10
		dispatch(2, "fund", 1000*unit, 0, 0, 0)
		w, g := propertyInventory()
		qty := 100*unit + r.next(200*unit)
		first := 3 + r.next(3)
		second := 3 + (first-3+1+r.next(2))%3
		structured(3, "treasuryPropose", 1, 0, qty, 100)
		structured(first, "treasuryApprove", 1, 0, 0, 0)
		expectStructuredRejection(t, "operator already approved", first, "treasuryApprove", 1, 0, 0, 0)
		expectStructuredRejection(t, "two distinct approvals required", second, "treasuryExecute", 1, 0, 0, 0)
		structured(second, "treasuryApprove", 1, 0, 0, 0)
		structured(5, "treasuryExecute", 1, 0, 0, 0)
		dispatch(2, "swap", 0, 10*unit, 1, now+60)
		dispatch(2, "swap", 1, 20*unit, 1, now+60)
		advance(day)
		dispatch(8, "price", unit, 0, 0, 0)
		runProject(2, 0, 0, 0)
		f, rwd, gs := projectEarnings(0)
		if f != 30000 || gs != 60000 || rwd != 600000 {
			t.Fatal("fee currencies or incentives were conflated")
		}
		runProject(8, 0, project.shares[0]/4, 100)
		fAfter, rAfter, gAfter := projectEarnings(0)
		if fAfter != f || rAfter != rwd || gAfter <= gs || gAfter-gs != funds[0].gnsFees {
			t.Fatal("surviving shares did not earn their exit swap fee")
		}
		tick = 1500
		emission = 0
		oldID := funds[0].id
		runProject(3, 0, 0, 100)
		if !live(0) || funds[0].id == oldID || funds[0].age != 0 {
			t.Fatal("approved rebalance did not reset stake")
		}
		runProject(8, 0, project.shares[0], 100)
		if project.cash != project.deposited+project.realized || project.cost[0] != 0 {
			t.Fatal("project performance failed to reconcile")
		}
		assertPropertyInventory(t, w, g)
	}
}

func TestPropertySeriesAndProjectShareOneVault(t *testing.T) {
	startProjectTest()
	feeBps, costBps = 30, 10
	credit(0, 100*unit)
	credit(1, 100*unit)
	w, g := propertyInventory()
	runProject(1, 0, 300*unit, 100)
	owned := project.shares[0]
	structured(0, "seriesCreate", 0, 0, 0, 0)
	structured(0, "seriesFund", 1, 0, 0, 0)
	structured(1, "seriesFund", 1, 1, 0, 0)
	structured(1, "seriesActivate", 1, 198*unit, 0, 0)
	s := findSeries(1)
	if heldStructured(0) != s.shares+owned || funds[0].shares != heldStructured(0) {
		t.Fatal("co-invested shares do not match vault supply")
	}
	propertyRejected(t, "shares unavailable", 0, "withdraw", 0, 1, 0, 0)
	propertyRejected(t, "insufficient free shares", 3, "lock", 0, 1, 0, 0)
	advance(30 * day)
	dispatch(8, "price", unit, 0, 0, 0)
	structured(1, "seriesUnwind", 1, 0, 0, 0)
	projectCash := project.cash
	structured(7, "seriesSettle", 1, 1, 0, 0)
	if project.cash != projectCash || project.shares[0] != owned || funds[0].shares != owned || s.cash != s.recovery {
		t.Fatal("series exit altered project entitlement")
	}
	assertPropertyInventory(t, w, g)
	runProject(8, 0, owned, 100)
	if s.cash != s.recovery || project.cash != project.deposited+project.realized || funds[0].shares != 0 {
		t.Fatal("project exit consumed the series settlement")
	}
	structured(0, "seriesClaim", 1, 0, 0, 0)
	structured(1, "seriesClaim", 1, 1, 0, 0)
	if balance(0)+balance(1) != s.recovery || s.cash != 0 {
		t.Fatal("investor payouts did not reconcile")
	}
	assertPropertyInventory(t, w, g)
}
