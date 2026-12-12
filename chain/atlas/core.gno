package atlas

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"gno.land/p/atlas/math"
	"gno.land/r/atlas/fixture"
	"strconv"
)

const (
	unit  int64 = 1000000
	day   int64 = 86400
	epoch int64 = 1797033600
	limit int64 = 1000000000000
)

type account struct {
	cash, wrapped, gns, approved int64
	pos                          [2]position
}

type position struct {
	free, locked, posted, queued, debt, principal, supply, leverage, advance, equity, leveragePrincipal int64
	opted                                                                                               bool
	allowances                                                                                          [9]int64
	interestCarry, leverCarry                                                                           int64
}

type vault struct {
	id, lower, upper, age, gns, wrapped, fees, rewards, realized, costs, shares, pendingGns, pendingWrapped    int64
	cash, loans, reserves, badDebt, loss, stake, basis, harvested, liquid, holdGns, holdWrapped, idle, gnsFees int64
}

var (
	tiers         = [3]int64{5, 15, 45}
	users         [9]account
	funds         [2]vault
	revision      int64
	now           int64 = epoch
	tick          int64
	observed      int64 = epoch
	price         int64 = unit
	feeBps        int64 = 30
	costBps       int64 = 10
	emission      int64 = 2 * unit
	poolGns       int64
	poolWrapped   int64
	swaps         int64
	issued        int64
	paused        bool
	nextLP        int64
	sink          int64
	nativeBacking int64
)

func init() {
	funds[0].lower = -1200
	funds[0].upper = 1200
	funds[1].lower = -240
	funds[1].upper = 240
}
func num(x int64) string { return strconv.FormatInt(x, 10) }
func require(ok bool, msg string) {
	if !ok {
		panic(msg)
	}
}
func positive(x int64) {
	require(x > 0 && x <= limit, "amount must be positive and within the local limit")
}
func valid(v int64)            { require(v == 0 || v == 1, "unknown vault") }
func member(who int64)         { require(who >= 0 && who < 9, "unknown account") }
func min(x, y int64) int64     { return math.Min(x, y) }
func mul(x, y, d int64) int64  { return math.MulDiv(x, y, d, false) }
func ceil(x, y, d int64) int64 { return math.MulDiv(x, y, d, true) }
func balance(who int64) int64  { return users[who].cash }
func credit(who, x int64) {
	require(x >= 0 && x <= 100*limit-users[who].cash, "credit overflow")
	users[who].cash += x
}
func debit(who, x int64) {
	positive(x)
	require(users[who].cash >= x, "insufficient available GNOT")
	users[who].cash -= x
}
func fresh() {
	require(price > 0 && observed > 0 && now >= observed && now-observed <= 3600, "stale or absent oracle, refresh the local feed")
}
func available() { require(!paused, "dependency paused, resume to continue") }
func signer(addr address) int64 {
	for i := 0; i < 9; i++ {
		if signers[i] == addr && addr != "" {
			return int64(i)
		}
	}
	panic("unregistered local identity")
}

func Execute(cur realm, expected int64, op string, a, b, c, d int64) string {
	runtime.AssertOriginCall()
	network := runtime.ChainID()
	require(network == "atlas-test" || network == "atlas-review" || network == "atlas-clean", "isolated local chain required")
	who := signer(cur.Previous().Address())
	require(revision == expected, "stale review, reload and review again")
	sent := unsafe.OriginSend()
	want := int64(0)
	if op == "fund" {
		positive(a)
		want = 2 * a
	}
	if op == "bootstrap" {
		want = limit
	}
	require(sent.AmountOf("ugnot") == want && ((want == 0 && len(sent) == 0) || (want > 0 && len(sent) == 1)), "incorrect native funding")
	nativeBacking += want
	if op == "cashOut" {
		nativeBacking -= a
	}
	before := users[who]
	oldTrades, oldIssued := swaps, issued
	note := ""
	if op == "step" {
		note = plan()
	}
	dispatch(who, op, a, b, c, d)
	if op == "cashOut" {
		bank := banker.NewBanker(banker.BankerTypeRealmSend, cur)
		bank.SendCoins(cur.Address(), signers[who], chain.Coins{chain.NewCoin("ugnot", a)})
	}
	fixture.Record(cross(cur), issued-oldIssued, swaps-oldTrades, funds[0].id, funds[1].id, funds[0].shares > 0, funds[1].shares > 0)
	checkBooks()
	checkInventory()
	revision++
	return num(revision) + "|" + num(who) + "|" + op + "|" + num(a) + "|" + num(b) + "|" + num(c) + "|" + num(d) + "|" + num(now) + "|" + note + delta(before, users[who])
}

func delta(old, next account) string {
	s := change("GNOT", next.cash-old.cash) + change("GNS", next.gns-old.gns) + change("wGNOT", next.wrapped-old.wrapped)
	for v := 0; v < 2; v++ {
		label := "Wide"
		if v == 1 {
			label = "Active"
		}
		x, y := old.pos[v], next.pos[v]
		s += change(label+" free", y.free-x.free) + change(label+" pledged", y.locked-x.locked) + change(label+" posted", y.posted-x.posted) + change(label+" queued", y.queued-x.queued) + change(label+" leveraged", y.leverage-x.leverage) + change("GNOT debt", y.debt+y.advance-x.debt-x.advance) + change("GNOT supplied", y.supply-x.supply)
	}
	return s
}
func change(name string, n int64) string {
	if n == 0 {
		return ""
	}
	sign := "+"
	if n < 0 {
		sign = "-"
		n = -n
	}
	frac := num(unit + n%unit)
	return sign + num(n/unit) + "." + frac[1:] + " " + name + "  "
}

func dispatch(who int64, op string, a, b, c, d int64) {
	member(who)
	for _, n := range []int64{a, b, c, d} {
		require(n >= 0 && n <= limit || (op == "tick" && n >= -50000 && n <= 50000), "invalid argument")
	}
	u := &users[who]
	switch op {
	case "bootstrap":
		require(who == 8 && poolWrapped == 0 && revision == 0, "pool already initialized")
		poolGns = limit
		poolWrapped = limit
		issued += limit
	case "fund":
		positive(a)
		require(a <= 100000*unit && u.gns < limit && u.wrapped < limit, "local funding limit")
		credit(who, a)
		u.gns += a
		u.wrapped += a
		issued += a
	case "cashOut":
		debit(who, a)
	case "wrap":
		debit(who, a)
		u.wrapped += a
	case "unwrap":
		positive(a)
		require(u.wrapped >= a, "insufficient wrapped balance")
		u.wrapped -= a
		credit(who, a)
	case "approveTokens":
		u.approved = a
	case "deposit", "withdraw", "claim", "settle", "harvest", "compound", "rebalance", "single", "swap":
		liquidity(who, op, a, b, c, d)
	case "transfer", "transferFrom", "approve", "offer", "cancel", "fill":
		exchange(who, op, a, b, c, d)
	case "lock", "unlock", "borrow", "repay", "supply", "unsupply", "liquidate", "optIn", "feeRepay", "leverage", "close":
		creditAction(who, op, a, b, c, d)
	case "step":
		require(who == 7, "keeper only")
		step()
	case "advance", "price", "tick", "pause", "costs", "stale", "emissions", "warmup":
		require(who == 8, "lab operator only")
		switch op {
		case "advance":
			advance(a)
		case "price":
			require(a >= 1000 && a <= 100*unit, "invalid oracle price")
			price = a
			observed = now
		case "tick":
			require(a >= -50000 && a <= 50000, "tick outside fixture")
			tick = a
		case "pause":
			require(a <= 1, "invalid pause")
			paused = a == 1
		case "costs":
			require(a <= 500 && b <= 500, "costs exceed 5%")
			feeBps = a
			costBps = b
		case "stale":
			observed = now - 3601
		case "warmup":
			require(a > 0 && a < b && b < c && c <= 365, "expected three increasing day boundaries within one year")
			tiers = [3]int64{a, b, c}
		case "emissions":
			require(a <= 10000*unit, "emission limit")
			emission = a
		}
	default:
		require(structured(who, op, a, b, c, d), "unsupported operation")
	}
}

func checkBooks() {
	for v := int64(0); v < 2; v++ {
		f := &funds[v]
		total := heldStructured(v)
		loans, claims := int64(0), int64(0)
		for i := 0; i < 9; i++ {
			p := &users[i].pos[v]
			require(p.free >= 0 && p.locked >= 0 && p.posted >= 0 && p.queued >= 0 && p.leverage >= 0 && p.advance >= 0 && p.debt >= 0 && p.supply >= 0, "segregation violated")
			total += p.free + p.locked + p.posted + p.leverage
			loans += p.debt + p.advance
			claims += p.supply
		}
		require(f.shares == total && f.shares >= 0 && f.gns >= f.rewards+f.gnsFees && f.wrapped >= f.fees && f.liquid <= f.shares, "share invariant")
		require(f.loans == loans && f.cash >= 0 && f.cash+loans == claims+f.reserves, "credit invariant")
	}
}

func checkInventory() {
	cash, g := poolWrapped+sink+project.cash, poolGns
	for i := 0; i < len(books); i++ {
		cash += books[i].cash
	}
	for i := 0; i < 9; i++ {
		cash += users[i].cash + users[i].wrapped
		g += users[i].gns
	}
	for i := 0; i < 2; i++ {
		f := &funds[i]
		cash += f.wrapped + f.pendingWrapped + f.cash
		g += f.gns + f.pendingGns
	}
	require(cash == nativeBacking && g == issued, "inventory mismatch")
}
