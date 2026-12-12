package atlas

import (
	"gno.land/p/atlas/math"
	"gno.land/r/atlas/fixture"
)

type exit struct {
	id, vault, owner, shares, gns, wrapped, position int64
	stage                                            string
}

var exits [32]exit
var lastExit int64
var reverseIn, reverseOut int64

func value(v, s int64) int64 {
	valid(v)
	f := &funds[v]
	if f.shares == 0 {
		return s
	}
	return mul(f.wrapped+mul(f.gns, price, unit), s, f.shares)
}
func earned(v, s int64) (int64, int64) {
	f := &funds[v]
	if f.shares == 0 || s == 0 {
		return 0, 0
	}
	return mul(f.fees, s, f.shares), mul(f.rewards, s, f.shares)
}
func live(v int64) bool {
	f := &funds[v]
	return f.shares > 0 && tick >= f.lower && tick < f.upper
}
func advance(seconds int64) {
	require(seconds > 0 && seconds <= 365*day && now+seconds <= epoch+3650*day, "time must advance by up to one year within the ten-year sandbox")
	for v := int64(0); v < 2; v++ {
		f := &funds[v]
		if !paused && live(v) {
			reward := math.Scheduled(f.age, seconds, emission, tiers)
			f.rewards += reward
			f.gns += reward
			issued += reward
			f.age += seconds
		}
		accrue(v, seconds)
	}
	now += seconds
}

// Fees are taken from actual swap input, shared by in-range positions.
// Without eligible Atlas liquidity the reserve retains the entire fee.
func trade(dir, input, minimum, slip int64) int64 {
	available()
	positive(input)
	positive(minimum)
	require((dir == 0 || dir == 1) && slip >= 0 && slip <= 10000, "invalid swap parameters")
	rin, rout := poolWrapped, poolGns
	if dir == 1 {
		rin, rout = poolGns, poolWrapped
	}
	out := fixture.Output(input, rin, rout, feeBps)
	// A zero-cost exact inverse of the last buy returns its rounding remainder.
	if dir == 1 && feeBps == 0 && reverseOut == input && reverseIn > out {
		out = reverseIn
	}
	reverseIn = 0
	reverseOut = 0
	if dir == 0 && feeBps == 0 {
		reverseIn = input
		reverseOut = out
	}
	require(out >= minimum && out >= mul(mul(input, rout, rin), 10000-slip, 10000), "swap below minimum or slippage limit")
	fee := input - mul(input, 10000-feeBps, 10000)
	weight := int64(0)
	for i := int64(0); i < 2; i++ {
		if live(i) {
			weight += i + 1
		}
	}
	paid := int64(0)
	if weight > 0 && fee > 0 {
		for i := int64(0); i < 2; i++ {
			if live(i) {
				f := &funds[i]
				cut := mul(fee, i+1, weight)
				if dir == 0 {
					f.wrapped += cut
					f.fees += cut
				} else {
					f.gns += cut
					f.gnsFees += cut
				}
				paid += cut
			}
		}
	}
	if dir == 0 {
		poolGns -= out
		poolWrapped += input - paid
	} else {
		poolGns += input - paid
		poolWrapped -= out
	}
	swaps++
	return out
}

func newStake(v int64) {
	f := &funds[v]
	f.age = 0
	f.stake = now
	nextLP++
	f.id = nextLP
}
func mint(v, g, w, minimum int64) int64 {
	available()
	fresh()
	valid(v)
	positive(g)
	positive(w)
	positive(minimum)
	f := &funds[v]
	amount := mul(g, price, unit) + w
	minted := amount
	if f.shares > 0 {
		minted = mul(amount, f.shares, value(v, f.shares))
	} else {
		newStake(v)
	}
	require(minted >= minimum && minted > 0, "zero shares or below minimum")
	saveAccrued(v)
	f.gns += g
	f.wrapped += w
	f.shares += minted
	f.basis += amount
	f.holdGns += g
	f.holdWrapped += w
	f.liquid += minted / 10
	resetBasis(v)
	return minted
}

func deploy(v, cash, minShares, slipBps int64) int64 {
	positive(cash)
	valid(v)
	fresh()
	x := cash / 2
	g := trade(0, x, 1, slipBps)
	return mint(v, g, cash-x, minShares)
}

// Remove inventory and burn units together. No separately assignable fee IOUs.
func burn(v, s int64) (int64, int64) {
	positive(s)
	f := &funds[v]
	require(s <= f.shares, "insufficient shares")
	n := f.shares
	g, w := mul(f.gns, s, n), mul(f.wrapped, s, n)
	require(g+w > 0, "dust redemption")
	saveAccrued(v)
	f.fees -= mul(f.fees, s, n)
	f.gnsFees -= mul(f.gnsFees, s, n)
	f.rewards -= mul(f.rewards, s, n)
	f.gns -= g
	f.gnsFees = min(f.gnsFees, f.gns-f.rewards)
	f.wrapped -= w
	f.shares -= s
	f.holdGns -= mul(f.holdGns, s, n)
	f.holdWrapped -= mul(f.holdWrapped, s, n)
	f.basis -= mul(f.basis, s, n)
	f.idle -= mul(f.idle, s, n)
	f.liquid -= min(s, f.liquid)
	if f.shares == 0 {
		f.stake = 0
		f.age = 0
	}
	resetBasis(v)
	return g, w
}

func recoverLP(v, s, minimum, slip int64) int64 {
	available()
	valid(v)
	positive(minimum)
	require(slip >= costBps && slip <= 10000, "exit costs exceed limit")
	f := &funds[v]
	unstake := s > f.liquid
	g, w := burn(v, s)
	if unstake && f.shares > 0 {
		newStake(v)
	}
	if g > 0 {
		w += trade(1, g, 1, slip-costBps)
	}
	cost := ceil(w, costBps, 10000)
	f.costs += cost
	sink += cost
	require(w >= minimum+cost, "minimum proceeds not met")
	return w - cost
}

func harvest(v int64) {
	available()
	valid(v)
	f := &funds[v]
	require(f.shares > 0 && f.fees+f.rewards+f.gnsFees > 0, "nothing accrued to harvest")
	treasuryHarvest(v)
	f.realized += f.fees
	amount := f.fees + mul(f.rewards+f.gnsFees, price, unit)
	f.idle += amount
	f.harvested += amount
	f.rewards = 0
	f.fees = 0
	f.gnsFees = 0
}

const keeperCost int64 = 250000

func forecast(v int64) (int64, int64) {
	f := &funds[v]
	if f.shares == 0 {
		return 0, 0
	}
	gain := int64(0)
	total := value(v, f.shares)
	if !live(v) {
		gain = mul(total, 80*(v+1), 10000)
	}
	lost := math.Scheduled(f.age, 7*day, emission, tiers) - math.Scheduled(0, 7*day, emission, tiers)
	cost := mul(lost, price, unit) + ceil(total, feeBps+costBps, 10000) + keeperCost
	return gain, cost
}
func rebalance(v, slip int64) {
	available()
	valid(v)
	fresh()
	f := &funds[v]
	gain, cost := forecast(v)
	require(gain > cost, "forecast fees do not cover reset and execution costs")
	require(slip >= feeBps+costBps && slip <= 500, "rebalance slippage cap")
	if f.fees+f.rewards+f.gnsFees > 0 {
		harvest(v)
	}
	width := int64(1200)
	if v == 1 {
		width = 240
	}
	charge := ceil(value(v, f.shares), feeBps+costBps, 10000) + keeperCost
	require(f.wrapped > charge, "insufficient wrapped funds for keeper costs")
	f.wrapped -= charge
	sink += charge
	f.costs += charge
	f.lower = tick - width
	f.upper = tick + width
	f.idle = 0
	newStake(v)
}

func liquidity(who int64, op string, a, b, c, d int64) {
	u := &users[who]
	if op == "settle" || op == "claim" {
		for i := 0; i < len(exits); i++ {
			e := &exits[i]
			if e.id != a || a == 0 {
				continue
			}
			f := &funds[e.vault]
			if op == "settle" {
				available()
				require(e.stage == "queued", "already checkpointed")
				if f.shares > 0 && f.id == e.position {
					newStake(e.vault)
				}
				e.stage = "ready"
			} else {
				require(e.stage == "ready" && who == e.owner, "not your claim or already claimed")
				f.pendingGns -= e.gns
				f.pendingWrapped -= e.wrapped
				u.pos[e.vault].queued -= e.shares
				u.gns += e.gns
				u.wrapped += e.wrapped
				e.stage = "claimed"
			}
			return
		}
		panic("unknown withdrawal")
	}
	valid(a)
	f := &funds[a]
	p := &u.pos[a]
	switch op {
	case "deposit":
		positive(b)
		positive(c)
		if f.shares > 0 {
			if ceil(b, f.wrapped, f.gns) <= c {
				c = ceil(b, f.wrapped, f.gns)
			} else {
				b = ceil(c, f.gns, f.wrapped)
			}
		}
		require(u.gns >= b && u.wrapped >= c, "insufficient GNS or wrapped GNOT")
		require(u.approved >= b && u.approved >= c, "approve both assets before depositing")
		u.approved -= b + c - min(b, c)
		u.gns -= b
		u.wrapped -= c
		p.free += mint(a, b, c, d)
	case "single":
		require(now <= d, "quote expired")
		debit(who, b)
		x := b / 2
		g := trade(0, x, c, 10000)
		p.free += mint(a, g, b-x, 1)
	case "swap":
		require(now <= d, "quote expired")
		if a == 0 {
			require(u.wrapped >= b, "insufficient wrapped GNOT")
			u.wrapped -= b
			u.gns += trade(0, b, c, 10000)
		} else {
			require(u.gns >= b, "insufficient GNS")
			u.gns -= b
			u.wrapped += trade(1, b, c, 10000)
		}
	case "withdraw":
		positive(b)
		require(p.free >= b, "shares unavailable")
		instant := !paused && b <= f.liquid
		g, w := burn(a, b)
		p.free -= b
		if instant {
			u.gns += g
			u.wrapped += w
			return
		}
		for i := 0; i < len(exits); i++ {
			if exits[i].id == 0 || exits[i].stage == "claimed" {
				lastExit++
				exits[i] = exit{id: lastExit, vault: a, owner: who, shares: b, gns: g, wrapped: w, stage: "queued", position: f.id}
				f.pendingGns += g
				f.pendingWrapped += w
				p.queued += b
				return
			}
		}
		panic("withdrawal queue full")
	case "harvest":
		harvest(a)
	case "compound":
		available()
		if f.fees+f.rewards+f.gnsFees > 0 {
			harvest(a)
		}
		require(f.idle > 0, "nothing to reinvest")
		f.liquid = min(f.shares, f.liquid+mul(f.shares, f.idle, value(a, f.shares))/10)
		f.idle = 0
	case "rebalance":
		rebalance(a, b)
	}
}

func plan() string {
	if paused {
		return "Dependency paused"
	}
	for i := 0; i < len(exits); i++ {
		if exits[i].stage == "queued" {
			return "Settle exit " + num(exits[i].id)
		}
	}
	for v := int64(0); v < 2; v++ {
		f := &funds[v]
		gain, cost := forecast(v)
		if observed > 0 && now-observed <= 3600 && gain > cost && f.wrapped > ceil(value(v, f.shares), feeBps+costBps, 10000)+keeperCost && feeBps+costBps <= 500 {
			return "Rebalance vault " + num(v)
		}
		if f.fees+mul(f.rewards+f.gnsFees, price, unit) > keeperCost {
			return "Harvest vault " + num(v)
		}
	}
	return "No eligible work"
}
func step() {
	work := plan()
	for i := 0; i < len(exits); i++ {
		if exits[i].stage == "queued" && !paused {
			liquidity(7, "settle", exits[i].id, 0, 0, 0)
			return
		}
	}
	for v := int64(0); v < 2; v++ {
		if work == "Rebalance vault "+num(v) {
			rebalance(v, 500)
			return
		}
		if work == "Harvest vault "+num(v) {
			harvest(v)
			return
		}
	}
	panic(work)
}

func earnedGns(v, s int64) int64 {
	f := &funds[v]
	if f.shares == 0 {
		return 0
	}
	return mul(f.gnsFees, s, f.shares)
}
