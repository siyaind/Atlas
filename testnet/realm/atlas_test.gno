package atlas

import (
	"chain"
	"chain/banker"
	"strings"
	"testing"
	"time"
)

const (
	alice address = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
	bob   address = "g1fnakf9vrd6uqn8qdmp88yam4p0ngy572answ9f"
	carol address = "g1ffzxha57dh0qgv9ma5v393ur0zexfvp6lsjpae"
	dave  address = "g122n67es9vzs0rmharsggfr4sdkd45aysnuzf7m"
)

func emptyMarket() *market {
	return &market{book: make(map[address]*position)}
}

// Rebuild the totals and check the entire linked list independently of
// apply's constant-time checks. Every live borrower must occur exactly once.
func audit(t *testing.T, m *market) {
	var stake, debt, shares, claims, suppliers, borrowers int64
	for _, p := range m.book {
		if p.staked < 2*p.debt || p.debt < 0 || p.shares < 0 || p.staked+p.shares == 0 {
			t.Fatal("unsecured loan, negative balance or uncollected empty position")
		}
		stake += p.staked
		debt += p.debt
		shares += p.shares
		if p.shares > 0 {
			suppliers++
			claims += m.claim(p)
		}
		if p.debt > 0 {
			borrowers++
		} else if p.prev != "" || p.next != "" || p.due != 0 {
			t.Fatal("retired loan retained queue links")
		}
	}
	if m.stake != stake || m.debt != debt || m.shares != shares || m.supply < debt {
		t.Fatal("market totals diverged from user balances")
	}
	// Every pro-rata claim loses strictly less than one ugnot to flooring.
	if claims > m.supply || (suppliers > 0 && m.supply-claims >= suppliers) || (suppliers == 0 && m.supply != 0) {
		t.Fatal("claims exceed supply or strand too much dust")
	}
	var previous address
	var due int64
	for id := m.first; id != ""; {
		p := m.book[id]
		if p == nil || p.prev != previous || p.debt <= 0 || p.due < due || p.due == 0 || borrowers == 0 {
			t.Fatal("loan queue is cyclic, broken or out of order")
		}
		borrowers--
		previous, due, id = id, p.due, p.next
	}
	if previous != m.last || borrowers != 0 {
		t.Fatal("loan queue omitted a borrower or points at the wrong tail")
	}
}

// Compare book changes to the independently specified attached coins and
// expected payout. Settlement consumes collateral without moving bank coins.
func move(t *testing.T, m *market, who address, op string, amount, now, payout int64) {
	before := m.stake + m.supply - m.debt
	revision := m.revision
	got := m.apply(who, op, amount, revision, now)
	if got != payout || m.revision != revision+1 {
		t.Fatalf("%s returned %d at revision %d", op, got, m.revision)
	}
	in := int64(0)
	if op == "stake" || op == "lend" || op == "repay" {
		in = amount
	}
	if before+in-payout != m.stake+m.supply-m.debt {
		t.Fatalf("cash conservation failed on %s", op)
	}
	audit(t, m)
}

func reject(t *testing.T, m *market, who address, op string, amount, revision, now int64, why string) {
	before := m.snapshot(who, now)
	size := len(m.book)
	defer func() {
		if err := recover(); err != why {
			t.Fatalf("%s expected %s, got %v", op, why, err)
		}
		if m.snapshot(who, now) != before || len(m.book) != size {
			t.Fatalf("rejected %s changed balances or market revision", op)
		}
		audit(t, m)
	}()
	m.apply(who, op, amount, revision, now)
}

func TestFeeSharingLiquidityAndFinalDust(t *testing.T) {
	m := emptyMarket()
	move(t, m, alice, "lend", 10000, 1, 0)
	move(t, m, bob, "lend", 30000, 2, 0)
	move(t, m, carol, "stake", 80000, 3, 0)
	move(t, m, carol, "borrow", 10001, 4, 9900)
	move(t, m, carol, "borrow", 29999, 5, 29699)
	if m.supply != 40401 || m.claim(m.book[alice]) != 10100 || m.claim(m.book[bob]) != 30300 {
		t.Fatal("101 + 300 in fees must accrue 1:3, with one ugnot of dust")
	}
	reject(t, m, alice, "withdraw", 402, m.revision, 6, "insufficient liquidity")
	reject(t, m, alice, "withdraw", 10101, m.revision, 6, "insufficient supply")
	reject(t, m, carol, "unstake", 1, m.revision, 6, "insufficient free stake")
	reject(t, m, carol, "repay", 40001, m.revision, 6, "repayment exceeds debt")
	move(t, m, carol, "repay", 1, 7, 0)
	move(t, m, carol, "unstake", 2, 8, 2)
	move(t, m, carol, "repay", 39999, 9, 0)
	move(t, m, alice, "withdraw", 10100, 10, 10100)
	move(t, m, bob, "withdraw", 30301, 11, 30301)
	move(t, m, carol, "unstake", 79998, 12, 79998)
	if len(m.book) != 0 || m.supply+m.debt+m.stake+m.shares != 0 {
		t.Fatal("settled market retained balances")
	}
}

func TestLateEntryAndOneMicroWithdrawal(t *testing.T) {
	m := emptyMarket()
	move(t, m, alice, "lend", 10000, 1, 0)
	move(t, m, bob, "stake", 20000, 2, 0)
	move(t, m, bob, "borrow", 10000, 3, 9900)
	move(t, m, carol, "lend", 10001, 4, 0)
	// Floor(10001 * 10^10 / 10100), then ceil(19901980198 / 20101).
	if m.book[carol].shares != 9901980198 || m.claim(m.book[alice]) != 10100 {
		t.Fatal("late lender captured fees earned before entry")
	}
	move(t, m, carol, "withdraw", 1, 5, 1)
	if m.book[carol].shares != 9901980198-990100 || m.claim(m.book[carol]) != 9999 {
		t.Fatal("partial withdrawal burned the wrong number of shares")
	}
	move(t, m, carol, "withdraw", 9999, 6, 9999)
	move(t, m, bob, "repay", 10000, 7, 0)
	move(t, m, alice, "withdraw", 10101, 8, 10101)
	move(t, m, bob, "lend", 10000, 9, 0)
	if m.shares != 10000000000 {
		t.Fatal("empty pool did not reset the exchange rate")
	}
}

func TestQueueSpliceTopUpExpiryAndSettlement(t *testing.T) {
	m := emptyMarket()
	move(t, m, dave, "lend", 100000, 1, 0)
	for _, id := range []address{alice, bob, carol} {
		move(t, m, id, "stake", 60000, 2, 0)
	}
	move(t, m, alice, "borrow", 10000, 100, 9900)
	move(t, m, bob, "borrow", 20000, 110, 19800)
	move(t, m, carol, "borrow", 12000, 120, 11880)
	move(t, m, bob, "repay", 20000, 130, 0)
	if m.book[alice].next != carol || m.book[carol].prev != alice {
		t.Fatal("middle repayment failed to splice the queue")
	}
	move(t, m, carol, "repay", 12000, 140, 0)
	move(t, m, bob, "borrow", 13000, 150, 12870)
	move(t, m, alice, "borrow", 10000, 604899, 9900)
	move(t, m, alice, "repay", 1, 604899, 0)
	if m.book[alice].due != 604900 || m.book[bob].due != 604950 {
		t.Fatal("top-up or partial repayment changed the original seven-day term")
	}
	reject(t, m, dave, "settle", 19999, m.revision, 604899, "loan not ready for settlement")
	reject(t, m, alice, "borrow", 10000, m.revision, 604900, "loan matured")
	reject(t, m, dave, "settle", 13000, m.revision, 604900, "loan not ready for settlement")
	move(t, m, dave, "settle", 19999, 604900, 0)
	if m.first != bob || m.last != bob || m.book[alice].staked != 40001 || m.book[dave].staked != 0 {
		t.Fatal("settlement must take only the oldest debt from its owner's stake")
	}
	reject(t, m, dave, "settle", 13000, m.revision, 604949, "loan not ready for settlement")
	move(t, m, carol, "settle", 13000, 604950, 0)
	reject(t, m, carol, "settle", 13000, m.revision, 604950, "no loans")
	move(t, m, dave, "withdraw", 100650, 604951, 100650)
}

func TestLimitsAndWideProducts(t *testing.T) {
	m := emptyMarket()
	for _, op := range []string{"stake", "lend", "borrow"} {
		reject(t, m, alice, op, 9999, 0, 1, "minimum is 0.01 GNOT")
	}
	for _, amount := range []int64{-1, 0, 1000000000001} {
		reject(t, m, alice, "stake", amount, 0, 1, "invalid amount")
	}
	reject(t, m, alice, "other", 1, 0, 1, "unknown operation")
	move(t, m, alice, "stake", limit, 1, 0)
	reject(t, m, alice, "stake", 10000, 0, 2, "market changed, review again")
	reject(t, m, bob, "stake", 10000, 1, 2, "stake cap reached")
	reject(t, m, alice, "borrow", 10000, 1, 2, "insufficient liquidity")
	move(t, m, bob, "lend", limit, 3, 0)
	reject(t, m, bob, "lend", 10000, 2, 4, "supply cap reached")
	reject(t, m, alice, "borrow", 500000000001, 2, 4, "insufficient collateral")
	reject(t, m, alice, "borrow", 500000000000, 2, 4, "supply cap reached")
	move(t, m, bob, "withdraw", 5000000000, 5, 5000000000)
	move(t, m, alice, "borrow", 500000000000, 6, 495000000000)
	move(t, m, alice, "repay", 500000000000, 7, 0)
	move(t, m, bob, "withdraw", 1, 8, 1)
	if m.shares != 995000000000000000-995000 {
		t.Fatal("rounding a product beyond uint64 lost precision")
	}
	move(t, m, bob, "withdraw", limit-1, 9, limit-1)
}

func TestRepeatedIrregularLendingAndPartialRepayments(t *testing.T) {
	m := emptyMarket()
	move(t, m, alice, "lend", 1000000, 1, 0)
	move(t, m, bob, "stake", 800000, 2, 0)
	// The aggregate of all lender cash flows must equal principal plus fees
	// even when one lender repeatedly enters and exits at fractional prices.
	remaining := int64(1000000)
	seed := int64(58981)
	for i := int64(0); i < 32; i++ {
		now := 10 + i*10
		seed = seed * 48271 % 2147483647
		entry := 10000 + seed%800000
		draw := 10000 + seed%390000
		fee := draw / 100
		if draw%100 != 0 {
			fee++
		}
		move(t, m, carol, "lend", entry, now, 0)
		move(t, m, bob, "borrow", draw, now+1, draw-fee)
		partial := 1 + seed%(draw-1)
		move(t, m, bob, "repay", partial, now+2, 0)
		move(t, m, bob, "repay", draw-partial, now+3, 0)
		redeem := m.claim(m.book[carol])
		if redeem < entry-1 || redeem > entry+fee {
			t.Fatal("lender received more than the entire period's fees or lost principal")
		}
		move(t, m, carol, "withdraw", redeem, now+4, redeem)
		remaining += entry + fee - redeem
		if m.claim(m.book[alice]) != remaining {
			t.Fatal("remaining supplier's claim failed to reconcile to the cash ledger")
		}
	}
	move(t, m, alice, "withdraw", remaining, 400, remaining)
	move(t, m, bob, "unstake", 800000, 401, 800000)
}

func TestExecuteRejectsWrongChainAndPayment(cur realm, t *testing.T) {
	ctx := testing.GetContext()
	ctx.ChainID = "another-network"
	ctx.OriginCaller = alice
	ctx.CurrentRealm = testing.NewCodeRealm(cur.PkgPath())
	testing.SetContext(ctx)
	deny := func(op, want string, sent chain.Coins) {
		before := pool.snapshot(alice, 1)
		testing.SetOriginSend(sent)
		defer func() {
			if err := recover(); err != want {
				t.Fatalf("%s expected %s, got %v", op, want, err)
			}
			if before != pool.snapshot(alice, 1) {
				t.Fatal("rejected envelope changed user or market balances")
			}
		}()
		Execute(cur, op, 10000, pool.revision)
	}
	deny("stake", "Onyx testnet only", nil)
	ctx = testing.GetContext()
	ctx.ChainID = "onyx-1"
	testing.SetContext(ctx)
	for _, op := range []string{"stake", "lend", "repay"} {
		deny(op, "attach exact ugnot", nil)
		deny(op, "attach exact ugnot", chain.Coins{chain.NewCoin("ugnot", 9999)})
		deny(op, "attach exact ugnot", chain.Coins{chain.NewCoin("ugnot", 10001)})
		deny(op, "attach exact ugnot", chain.Coins{chain.NewCoin("other", 10000)})
		deny(op, "attach exact ugnot", chain.Coins{chain.NewCoin("other", 1), chain.NewCoin("ugnot", 10000)})
	}
	for _, op := range []string{"borrow", "withdraw", "unstake", "settle"} {
		deny(op, "no payment expected", chain.Coins{chain.NewCoin("ugnot", 1)})
	}
}

func TestExecuteNativeBankAndRender(cur realm, t *testing.T) {
	ctx := testing.GetContext()
	ctx.ChainID = "onyx-1"
	ctx.Time = time.Unix(1000, 0)
	testing.SetContext(ctx)
	escrow := cur.Address()
	bank := banker.NewReadonlyBanker()
	before := bank.GetCoin(escrow, "ugnot")
	userBefore := bank.GetCoin(alice, "ugnot")
	// The unit-test context supplies the origin envelope separately from the
	// realm's bank credit. Only payouts are transferred by Execute itself.
	testing.SetOriginCaller(alice)
	in := chain.Coins{chain.NewCoin("ugnot", 20000)}
	testing.SetOriginSend(in)
	testing.IssueCoins(escrow, in)
	Execute(cross(cur), "stake", 20000, 0)
	testing.SetOriginCaller(bob)
	in = chain.Coins{chain.NewCoin("ugnot", 10000)}
	testing.SetOriginSend(in)
	testing.IssueCoins(escrow, in)
	Execute(cross(cur), "lend", 10000, 1)
	testing.SetOriginCaller(alice)
	testing.SetOriginSend(nil)
	if Execute(cross(cur), "borrow", 10000, 2) != "borrow confirmed at revision 3" {
		t.Fatal("unexpected execution receipt")
	}
	if bank.GetCoin(alice, "ugnot")-userBefore != 9900 || bank.GetCoin(escrow, "ugnot")-before != 20100 {
		t.Fatal("borrower and realm bank deltas disagree")
	}
	own := Render("/state/" + string(alice))
	if !strings.Contains(own, `"debt":"10000","due":"605800"`) || !strings.Contains(Render("state"), `"headDebt":"10000"`) {
		t.Fatal("rendered account or queue head is stale")
	}
	testing.SetOriginSend(in)
	testing.IssueCoins(escrow, in)
	Execute(cross(cur), "repay", 10000, 3)
	testing.SetOriginSend(nil)
	Execute(cross(cur), "unstake", 20000, 4)
	testing.SetOriginCaller(bob)
	lenderBefore := bank.GetCoin(bob, "ugnot")
	Execute(cross(cur), "withdraw", 10100, 5)
	if bank.GetCoin(bob, "ugnot")-lenderBefore != 10100 || bank.GetCoin(escrow, "ugnot") != before || len(pool.book) != 0 {
		t.Fatal("native bank did not return all deposited principal and fees")
	}
}
