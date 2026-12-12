package atlas

type order struct {
	id, vault, seller, remaining, price, expiry int64
	stage                                       string
}

var offers [32]order
var nextOffer int64

func take(who, v, s int64) {
	positive(s)
	member(who)
	p := &users[who].pos[v]
	require(p.free >= s, "insufficient free shares")
	p.free -= s
}
func move(from, to, v, s int64) {
	member(to)
	require(from != to, "choose a different recipient")
	take(from, v, s)
	users[to].pos[v].free += s
}
func exchange(who int64, op string, a, b, c, d int64) {
	if op == "cancel" || op == "fill" {
		for i := 0; i < len(offers); i++ {
			o := &offers[i]
			if o.id != a || a == 0 {
				continue
			}
			require(o.stage == "open", "offer closed")
			p := &users[o.seller].pos[o.vault]
			if op == "cancel" {
				require(who == o.seller, "seller only")
				p.free += o.remaining
				p.posted -= o.remaining
				o.remaining = 0
				o.stage = "cancelled"
				return
			}
			positive(b)
			positive(c)
			require(now < o.expiry && who != o.seller, "expired offer or self fill")
			cost := ceil(b, o.price, unit)
			require(b <= o.remaining && c >= cost, "fill size or payment limit")
			debit(who, cost)
			credit(o.seller, cost)
			p.posted -= b
			users[who].pos[o.vault].free += b
			o.remaining -= b
			if o.remaining == 0 {
				o.stage = "filled"
			}
			return
		}
		panic("unknown offer")
	}
	valid(a)
	p := &users[who].pos[a]
	switch op {
	case "offer":
		positive(b)
		positive(c)
		require(d > now && d <= now+365*day, "expiry must be within 365 days")
		take(who, a, b)
		p.posted += b
		for i := 0; i < len(offers); i++ {
			if offers[i].stage != "open" {
				nextOffer++
				offers[i] = order{nextOffer, a, who, b, c, d, "open"}
				return
			}
		}
		panic("offer book full")
	case "transfer":
		move(who, b, a, c)
	case "approve":
		member(b)
		require(b != who && c <= p.free, "allowance exceeds free shares or self approval")
		p.allowances[b] = c
	case "transferFrom":
		member(b)
		q := &users[b].pos[a]
		require(q.allowances[who] >= d, "insufficient allowance")
		move(b, c, a, d)
		q.allowances[who] -= d
	}
}

// GRC20 facades may spend only balances belonging to the verified initiating user.
func ReceiptCall(cur realm, caller address, v int64, op string, from, to address, amount int64) {
	path := cur.Previous().PkgPath()
	require((v == 0 && path == "gno.land/r/atlas/wide") || (v == 1 && path == "gno.land/r/atlas/active"), "receipt facade only")
	who := signer(caller)
	require(amount >= 0 && amount <= limit, "invalid share amount")
	if op == "transferFrom" {
		exchange(who, op, v, signer(from), signer(to), amount)
	} else {
		require(op == "transfer" || op == "approve", "invalid receipt operation")
		exchange(who, op, v, signer(to), amount, 0)
	}
	checkBooks()
	revision++
}
func ReceiptSupply(v int64) int64                 { return funds[v].shares }
func ReceiptBalance(v int64, owner address) int64 { return users[signer(owner)].pos[v].free }
func ReceiptAllowance(v int64, owner, spender address) int64 {
	return users[signer(owner)].pos[v].allowances[signer(spender)]
}
