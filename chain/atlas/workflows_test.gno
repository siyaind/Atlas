package atlas

import "testing"

func act(who int64, op string, a, b, c, d int64) {
	dispatch(who, op, a, b, c, d)
	checkBooks()
}
func veto(t *testing.T, reason string, who int64, op string, a, b, c, d int64) {
	defer func() {
		if err := recover(); err != reason {
			t.Fatalf("expected %s, received %v for %s", reason, err, op)
		}
	}()
	act(who, op, a, b, c, d)
}
func pair(who, g, w int64) {
	users[who].wrapped = w
	users[who].gns = g
	users[who].approved = g + w
	act(who, "deposit", 0, g, w, 1)
}
func TestProportionalAccountingAndResumableExits(t *testing.T) {
	resetForTest()
	pair(0, 50*unit, 50*unit)
	pair(1, 150*unit, 150*unit)
	if users[0].pos[0].free != 100*unit || users[1].pos[0].free != 300*unit {
		t.Fatal("initial ownership")
	}
	users[2].wrapped = 4000 * unit
	feeBps = 100
	act(2, "swap", 0, 4000*unit, 1, now)
	if funds[0].fees != 40*unit || value(0, 100*unit) != 110*unit || value(0, 300*unit) != 330*unit {
		t.Fatal("fee ownership")
	}
	act(8, "pause", 1, 0, 0, 0)
	act(0, "withdraw", 0, 100*unit, 0, 0)
	act(1, "withdraw", 0, 300*unit, 0, 0)
	veto(t, "dependency paused, resume to continue", 7, "settle", 1, 0, 0, 0)
	if funds[0].pendingWrapped != 240*unit || funds[0].shares != 0 {
		t.Fatal("unbacked exits")
	}
	act(8, "pause", 0, 0, 0, 0)
	for i := int64(0); i < 2; i++ {
		act(7, "step", 0, 0, 0, 0)
		act(i, "claim", i+1, 0, 0, 0)
		veto(t, "not your claim or already claimed", i, "claim", i+1, 0, 0, 0)
	}
	if users[0].gns+users[0].wrapped != 110*unit || users[1].gns+users[1].wrapped != 330*unit || funds[0].pendingGns+funds[0].pendingWrapped != 0 {
		t.Fatal("withdrawal or dust mismatch")
	}
}
func TestWarmupHarvestAndReset(t *testing.T) {
	resetForTest()
	pair(0, 100*unit, 100*unit)
	emission = 100 * unit
	act(8, "advance", 5*day, 0, 0, 0)
	if funds[0].rewards != 150*unit {
		t.Fatal("first tier")
	}
	act(0, "harvest", 0, 0, 0, 0)
	act(8, "tick", 1200, 0, 0, 0)
	act(8, "advance", 9*day, 0, 0, 0)
	act(8, "tick", -1200, 0, 0, 0)
	act(8, "advance", 40*day, 0, 0, 0)
	f := &funds[0]
	if f.age != 45*day || f.harvested+f.rewards != 2750*unit {
		t.Fatal("harvest must not reset, ineligible periods must not count")
	}
	act(0, "compound", 0, 0, 0, 0)
	act(8, "advance", 45*day, 0, 0, 0)
	if f.rewards != 4500*unit {
		t.Fatal("mature stake")
	}
	act(0, "withdraw", 0, 100*unit, 0, 0)
	act(7, "settle", 1, 0, 0, 0)
	if f.age != 0 || f.id == 1 {
		t.Fatal("exit reset missing")
	}
}
func TestOwnershipEscrowAllowanceAndSale(t *testing.T) {
	resetForTest()
	pair(0, 50*unit, 50*unit)
	credit(2, 20*unit)
	act(0, "approve", 0, 2, 100*unit, 0)
	act(0, "offer", 0, 40*unit, unit, now+1)
	act(0, "lock", 0, 30*unit, 0, 0)
	veto(t, "insufficient free shares", 2, "transferFrom", 0, 0, 2, 31*unit)
	act(2, "fill", 1, 15*unit, 15*unit, 0)
	act(0, "cancel", 1, 0, 0, 0)
	p := &users[0].pos[0]
	if p.free != 55*unit || p.locked != 30*unit || users[2].pos[0].free != 15*unit || users[0].cash != 15*unit || users[2].cash != 5*unit {
		t.Fatal("delivery or cash mismatch")
	}
	veto(t, "shares unavailable", 0, "withdraw", 0, 56*unit, 0, 0)
}
func TestCreditAtLimitsAndPriceShock(t *testing.T) {
	resetForTest()
	// 0.95 * 1052.631579 floors to 1000. At half price it floors to 600.
	pair(0, 842105262, 210526317)
	act(0, "lock", 0, 1052631579, 0, 0)
	credit(1, 1000*unit)
	act(1, "supply", 0, 1000*unit, 0, 0)
	if eligible(0, 1052631579) != 1000*unit {
		t.Fatal("haircut")
	}
	veto(t, "40% borrowing limit exceeded", 0, "borrow", 0, 401*unit, 0, 0)
	act(0, "borrow", 0, 400*unit, 0, 0)
	act(8, "stale", 0, 0, 0, 0)
	veto(t, "stale or absent oracle, refresh the local feed", 6, "liquidate", 0, 0, 100*unit, 0)
	act(8, "price", 500000, 0, 0, 0)
	if eligible(0, 1052631579) != 600*unit {
		t.Fatal("stressed collateral")
	}
	credit(6, 300*unit)
	veto(t, "liquidation exceeds close factor or recovery", 6, "liquidate", 0, 0, 201*unit, 0)
	act(6, "liquidate", 0, 0, 200*unit, 0)
	if users[6].pos[0].free != 368421053 || users[0].pos[0].debt != 200*unit {
		t.Fatal("liquidation transfer")
	}
	act(8, "advance", 365*day, 0, 0, 0)
	if users[0].pos[0].debt != 216*unit || funds[0].reserves != 1600000 || users[1].pos[0].supply != 1014400000 {
		t.Fatal("interest or reserve discrepancy")
	}
	act(0, "repay", 0, 216*unit, 0, 0)
	act(0, "unlock", 0, users[0].pos[0].locked, 0, 0)
	act(1, "unsupply", 0, 1014400000, 0, 0)
}
func TestFlatRoundTripAndInterruptedClose(t *testing.T) {
	resetForTest()
	credit(1, 1000*unit)
	credit(0, 100*unit)
	act(1, "supply", 0, 1000*unit, 0, 0)
	act(0, "leverage", 0, 100*unit, 50*unit, 1)
	p := &users[0].pos[0]
	if p.equity+p.advance != 150*unit || users[0].cash != 0 || p.free != 0 || p.leverage == 0 {
		t.Fatal("gross exposure or collateral")
	}
	act(8, "pause", 1, 0, 0, 0)
	veto(t, "dependency paused, resume to continue", 0, "close", 0, p.leverage, 1, 0)
	act(8, "pause", 0, 0, 0, 0)
	act(0, "close", 0, p.leverage, 1, 0)
	if p.advance+p.leverage+p.equity != 0 || users[0].cash != 100*unit || funds[0].cash != 1000*unit {
		t.Fatal("flat inverse must return remaining rounding unit")
	}
}
