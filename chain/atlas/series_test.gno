package atlas

import "testing"

// tests/priority.test.mjs verifies these rows against fixtures/priority.json,
// the same input used by the chart. Expected values are literals in GNOT.
var priorityCases = [5][3]int64{
	{240, 103, 137},
	{215, 103, 112},
	{200, 103, 97},
	{160, 103, 57},
	{90, 90, 0},
}

// These tests call internal functions directly. The guard compares state as
// well as the exact reason so unrelated adapter panics cannot pass as a veto.
func expectStructuredRejection(t *testing.T, reason string, who int64, op string, a, b, c, d int64) {
	before := structuredJSON()
	defer func() {
		err := recover()
		if err != reason {
			t.Fatalf("%s expected %s, got %v", op, reason, err)
		}
		if before != structuredJSON() {
			t.Fatalf("%s changed D/F state despite rejection", op)
		}
	}()
	structured(who, op, a, b, c, d)
}

func TestSeriesPublishedRecoveryAndClaims(t *testing.T) {
	resetForTest()
	for i, row := range priorityCases {
		openSeries(0, 0)
		id := int64(i + 1)
		s := findSeries(id)
		// Exercise settlement accounting with independently known net
		// recoveries. The integrated test below instead burns real LP.
		s.stage = "pending"
		s.senior, s.junior = 0, 1
		s.shares = 200 * unit
		s.bookRecovery(row[0] * unit)
		if s.seniorDue != row[1]*unit || s.juniorDue != row[2]*unit || s.cash != s.seniorDue+s.juniorDue || s.shares != 0 {
			t.Fatalf("incorrect split at %d GNOT", row[0])
		}
		expectStructuredRejection(t, "senior claim unavailable", 1, "seriesClaim", id, 0, 0, 0)
		structured(1, "seriesClaim", id, 1, 0, 0)
		if s.cash != row[1]*unit {
			t.Fatal("junior claim consumed senior cash")
		}
		expectStructuredRejection(t, "junior claim unavailable", 1, "seriesClaim", id, 1, 0, 0)
		structured(0, "seriesClaim", id, 0, 0, 0)
		if s.cash != 0 || !s.seniorClaimed || !s.juniorClaimed {
			t.Fatal("recovery did not distribute exactly once")
		}
		expectStructuredRejection(t, "senior claim unavailable", 0, "seriesClaim", id, 0, 0, 0)
	}
}

func TestSeriesRandomLossConservation(t *testing.T) {
	resetForTest()
	seed := int64(43823)
	for i := 0; i < 256; i++ {
		seed = (seed * 48271) % 2147483647
		recovery := seed % (400 * unit)
		if i < 3 {
			recovery = 103*unit + int64(i) - 1
		}
		if i == 3 {
			recovery = 0
		}
		s := datedSeries{stage: "pending", senior: 0, junior: 1, shares: 200 * unit}
		s.bookRecovery(recovery)
		if s.seniorDue < 0 || s.juniorDue < 0 || s.seniorDue > 103*unit ||
			s.seniorDue+s.juniorDue != recovery || (s.juniorDue > 0 && s.seniorDue != 103*unit) {
			t.Fatalf("priority invariant failed at recovery %d", recovery)
		}
		first := int64(i % 2)
		s.claim(first, first)
		s.claim(1-first, 1-first)
		if s.cash != 0 || !s.seniorClaimed || !s.juniorClaimed {
			t.Fatal("unallocated recovery")
		}
	}
}

func TestSeriesFundingDeadlineAndIsolatedRefunds(t *testing.T) {
	resetForTest()
	credit(0, 100*unit)
	credit(1, 100*unit)
	structured(0, "seriesCreate", 0, 0, 0, 0)
	structured(1, "seriesCreate", 1, 0, 0, 0)
	structured(0, "seriesFund", 1, 0, 0, 0)
	structured(1, "seriesFund", 2, 1, 0, 0)
	expectStructuredRejection(t, "investors must be distinct", 0, "seriesFund", 1, 1, 0, 0)
	expectStructuredRejection(t, "side already funded", 2, "seriesFund", 1, 0, 0, 0)
	expectStructuredRejection(t, "both sides must fund", 0, "seriesActivate", 1, 1, 0, 0)
	expectStructuredRejection(t, "cancellation unavailable", 2, "seriesCancel", 1, 0, 0, 0)
	structured(0, "seriesCancel", 1, 0, 0, 0)
	structured(0, "seriesClaim", 1, 0, 0, 0)
	if findSeries(1).cash != 0 || findSeries(2).cash != 100*unit {
		t.Fatal("refund crossed series boundary")
	}
	now = findSeries(2).deadline
	expectStructuredRejection(t, "series funding closed", 0, "seriesFund", 2, 0, 0, 0)
	structured(7, "seriesCancel", 2, 0, 0, 0)
	structured(1, "seriesClaim", 2, 1, 0, 0)
	expectStructuredRejection(t, "junior claim unavailable", 1, "seriesClaim", 2, 1, 0, 0)
	debit(0, 100*unit)
	debit(1, 100*unit)
}

func TestSeriesDeployUnwindAndSettle(t *testing.T) {
	resetForTest()
	credit(0, 100*unit)
	credit(1, 100*unit)
	structured(0, "seriesCreate", 0, 0, 0, 0)
	structured(0, "seriesFund", 1, 0, 0, 0)
	structured(1, "seriesFund", 1, 1, 0, 0)
	expectStructuredRejection(t, "cancellation unavailable", 0, "seriesCancel", 1, 0, 0, 0)
	expectStructuredRejection(t, "investor or keeper required", 2, "seriesActivate", 1, 1, 0, 0)
	structured(0, "seriesActivate", 1, 198*unit, 0, 0)
	s := findSeries(1)
	if s.cash != 0 || s.shares < 198*unit || heldStructured(0) != s.shares || heldStructured(1) != 0 {
		t.Fatal("funding did not become isolated vault ownership")
	}
	now = s.maturity - 1
	expectStructuredRejection(t, "series has not matured or exit already requested", 0, "seriesUnwind", 1, 0, 0, 0)
	now++
	paused = true
	structured(7, "seriesUnwind", 1, 0, 0, 0)
	if s.stage != "pending" || s.shares == 0 || s.cash != 0 {
		t.Fatal("checkpoint paid before recovery")
	}
	expectStructuredRejection(t, "series has no distributable cash", 0, "seriesClaim", 1, 0, 0, 0)
	paused = false
	structured(1, "seriesSettle", 1, 197*unit, 0, 0)
	if s.shares != 0 || heldStructured(0) != 0 || s.seniorDue != 103*unit || s.juniorDue != s.recovery-103*unit || s.cash != s.recovery {
		t.Fatal("unwind and recovery did not reconcile")
	}
	structured(0, "seriesClaim", 1, 0, 0, 0)
	structured(1, "seriesClaim", 1, 1, 0, 0)
	debit(0, s.seniorDue)
	debit(1, s.juniorDue)
	expectStructuredRejection(t, "request the series exit before settlement", 7, "seriesSettle", 1, 1, 0, 0)
}

func TestSeriesNeverEvictPendingEntitlement(t *testing.T) {
	resetForTest()
	credit(0, 100*unit)
	for i := 0; i < len(books); i++ {
		openSeries(0, 0)
	}
	structured(0, "seriesFund", 1, 0, 0, 0)
	structured(0, "seriesCancel", 1, 0, 0, 0)
	expectStructuredRejection(t, "all series occupied, finish outstanding claims", 0, "seriesCreate", 0, 0, 0, 0)
	structured(0, "seriesClaim", 1, 0, 0, 0)
	openSeries(0, 1)
	expectStructuredRejection(t, "unknown series", 0, "seriesClaim", 1, 0, 0, 0)
	if findSeries(9).vault != 1 {
		t.Fatal("failed to reuse an empty slot with a fresh id")
	}
}

func TestSeriesMatchedButInactiveAtDeadline(t *testing.T) {
	resetForTest()
	credit(0, 100*unit)
	credit(1, 100*unit)
	structured(0, "seriesCreate", 1, 0, 0, 0)
	structured(0, "seriesFund", 1, 0, 0, 0)
	structured(1, "seriesFund", 1, 1, 0, 0)
	now = findSeries(1).deadline
	expectStructuredRejection(t, "activation window closed", 1, "seriesActivate", 1, 1, 0, 0)
	structured(7, "seriesCancel", 1, 0, 0, 0)
	structured(0, "seriesClaim", 1, 0, 0, 0)
	structured(1, "seriesClaim", 1, 1, 0, 0)
	if balance(0) != 100*unit || balance(1) != 100*unit || findSeries(1).cash != 0 || heldStructured(1) != 0 {
		t.Fatal("matched but inactive series failed to refund both sides")
	}
}
