package atlas

import "testing"

func startProjectTest() {
	resetForTest()
	credit(4, 1000*unit)
	structured(3, "treasuryCreate", 0, 0, 0, 0)
	structured(4, "treasuryDeposit", 1000*unit, 0, 0, 0)
}

func authorizeProject(action, vault, amount, slip int64) int64 {
	structured(3, "treasuryPropose", action, vault, amount, slip)
	id := project.nonce
	structured(4, "treasuryApprove", id, 0, 0, 0)
	structured(5, "treasuryApprove", id, 0, 0, 0)
	return id
}

func runProject(action, vault, amount, slip int64) {
	id := authorizeProject(action, vault, amount, slip)
	structured(3, "treasuryExecute", id, 0, 0, 0)
}

func TestTreasuryDistinctApprovalsAndImmutableTransfer(t *testing.T) {
	startProjectTest()
	structured(3, "treasuryPropose", 4, 0, 50*unit, 0)
	expectStructuredRejection(t, "two distinct approvals required", 3, "treasuryExecute", 1, 0, 0, 0)
	structured(3, "treasuryApprove", 1, 0, 0, 0)
	expectStructuredRejection(t, "operator already approved", 3, "treasuryApprove", 1, 0, 0, 0)
	expectStructuredRejection(t, "two distinct approvals required", 5, "treasuryExecute", 1, 0, 0, 0)
	expectStructuredRejection(t, "treasury operator required", 7, "treasuryApprove", 1, 0, 0, 0)
	structured(4, "treasuryApprove", 1, 0, 0, 0)
	expectStructuredRejection(t, "unexpected treasury parameters", 5, "treasuryExecute", 1, 0, 51*unit, 0)
	expectStructuredRejection(t, "treasury operator required", 2, "treasuryExecute", 1, 0, 0, 0)
	if project.cash != 1000*unit || project.withdrawn != 0 {
		t.Fatal("failed approval or execution moved funds")
	}
	structured(5, "treasuryExecute", 1, 0, 0, 0)
	if project.cash != 950*unit || project.withdrawn != 50*unit || findMotion(1).status() != "executed" {
		t.Fatal("incorrect execution")
	}
	debit(3, 50*unit)
	expectStructuredRejection(t, "proposal closed, expired or superseded", 5, "treasuryExecute", 1, 0, 0, 0)
}

func TestTreasuryPermissionsAndBounds(t *testing.T) {
	resetForTest()
	expectStructuredRejection(t, "treasury operator required", 7, "treasuryCreate", 0, 0, 0, 0)
	startProjectTest()
	expectStructuredRejection(t, "project already exists", 4, "treasuryCreate", 0, 0, 0, 0)
	expectStructuredRejection(t, "treasury operator required", 7, "treasuryPropose", 0, 2, 1000*unit, 250)
	expectStructuredRejection(t, "treasury operator required", 0, "treasuryPropose", 4, 0, unit, 0)
	expectStructuredRejection(t, "vault outside policy", 4, "treasuryPropose", 1, 1, 100*unit, 100)
	expectStructuredRejection(t, "exposure cap exceeded", 4, "treasuryPropose", 1, 0, 500*unit+1, 100)
	expectStructuredRejection(t, "slippage exceeds policy", 4, "treasuryPropose", 1, 0, 100*unit, 101)
	expectStructuredRejection(t, "unknown vault policy", 4, "treasuryPropose", 0, 3, 100*unit, 100)
	expectStructuredRejection(t, "slippage must be 0 to 300 basis points", 4, "treasuryPropose", 0, 2, 100*unit, 301)
	expectStructuredRejection(t, "withdrawal needs idle cash and zero slippage", 5, "treasuryPropose", 4, 0, 1000*unit+1, 0)
	expectStructuredRejection(t, "pause before emergency exit", 5, "treasuryPropose", 7, 0, 0, 100)
	if project.cash != project.deposited || project.nonce != 0 {
		t.Fatal("an invalid proposal changed treasury state")
	}
}

func TestTreasuryExpiryCancellationAndPolicyEpoch(t *testing.T) {
	startProjectTest()
	id := authorizeProject(4, 0, unit, 0)
	now = findMotion(id).expiry
	if findMotion(id).status() != "expired" {
		t.Fatal("expiry must be exclusive")
	}
	expectStructuredRejection(t, "proposal closed, expired or superseded", 5, "treasuryExecute", id, 0, 0, 0)
	id = authorizeProject(4, 0, unit, 0)
	structured(5, "treasuryCancel", id, 0, 0, 0)
	expectStructuredRejection(t, "proposal closed, expired or superseded", 5, "treasuryExecute", id, 0, 0, 0)
	id = authorizeProject(4, 0, unit, 0)
	runProject(0, 2, 900*unit, 180)
	if findMotion(id).status() != "superseded" || project.allowed != 2 || project.cap != 900*unit || project.tolerance != 180 {
		t.Fatal("policy change did not invalidate stale approvals")
	}
	expectStructuredRejection(t, "proposal closed, expired or superseded", 5, "treasuryExecute", id, 0, 0, 0)
	if project.cash != 1000*unit || project.withdrawn != 0 {
		t.Fatal("stale proposal moved funds")
	}
}

func TestTreasuryConcurrentProposalsRevalidateLimits(t *testing.T) {
	startProjectTest()
	first := authorizeProject(1, 0, 260*unit, 100)
	second := authorizeProject(1, 0, 250*unit, 100)
	structured(3, "treasuryExecute", first, 0, 0, 0)
	expectStructuredRejection(t, "exposure cap exceeded", 4, "treasuryExecute", second, 0, 0, 0)
	if project.cash != 740*unit || project.cost[0] != 260*unit || heldStructured(0) < 257*unit || findMotion(second).status() != "pending" {
		t.Fatal("second proposal overcommitted available capacity")
	}
}

func TestTreasuryRedeemAndEmergencyDestination(t *testing.T) {
	startProjectTest()
	runProject(0, 2, 900*unit, 200)
	runProject(1, 0, 200*unit, 150)
	runProject(1, 1, 80*unit, 150)
	expectStructuredRejection(t, "redeem excluded vault before changing policy", 3, "treasuryPropose", 0, 0, 900*unit, 200)
	expectStructuredRejection(t, "cap below current exposure", 3, "treasuryPropose", 0, 2, 279*unit, 200)
	if project.cost[0] != 200*unit || project.cost[1] != 80*unit || project.cash != 720*unit {
		t.Fatal("costs did not segregate")
	}
	before := project.shares[0]
	runProject(8, 0, before/2, 150)
	if project.shares[0] != before-before/2 || project.cash <= 720*unit || project.cost[0] < 100*unit {
		t.Fatal("partial redemption lost shares or cost basis")
	}
	runProject(5, 0, 0, 0)
	expectStructuredRejection(t, "treasury paused", 4, "treasuryDeposit", unit, 0, 0, 0)
	expectStructuredRejection(t, "treasury paused", 4, "treasuryPropose", 4, 0, 5*unit, 0)
	expectStructuredRejection(t, "treasury operator required", 7, "treasuryPropose", 7, 0, 0, 200)
	runProject(7, 0, 0, 200)
	if !project.frozen || project.cash != 0 || heldStructured(0) != 0 || heldStructured(1) != 0 ||
		project.cost[0] != 0 || project.cost[1] != 0 || project.withdrawn != project.deposited+project.realized {
		t.Fatal("emergency exit failed to reconcile")
	}
	debit(3, project.withdrawn)
	runProject(6, 0, 0, 0)
	if project.frozen {
		t.Fatal("treasury did not resume")
	}
}

func TestTreasuryRetentionAndIdReplay(t *testing.T) {
	startProjectTest()
	for i := 0; i < len(project.proposals); i++ {
		structured(3, "treasuryPropose", 4, 0, unit, 0)
	}
	expectStructuredRejection(t, "all proposal slots occupied, cancel or execute an open proposal", 3, "treasuryPropose", 4, 0, unit, 0)
	structured(5, "treasuryCancel", 1, 0, 0, 0)
	id := authorizeProject(4, 0, unit, 0)
	if id != 17 {
		t.Fatal("slot reuse must never recycle a proposal id")
	}
	expectStructuredRejection(t, "unknown proposal", 3, "treasuryExecute", 1, 0, 0, 0)
	structured(5, "treasuryExecute", id, 0, 0, 0)
	if project.withdrawn != unit {
		t.Fatal("stale id changed withdrawal")
	}
}
