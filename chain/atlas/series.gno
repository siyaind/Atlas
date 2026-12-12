package atlas

// A series owns either cash or shares. The vault never treats these shares as
// available to a signer, even when both signers have ordinary vault balances.
const (
	seriesTarget = 100 * unit
	seniorLimit  = 103 * unit
	seriesSlip   = 100
)

type datedSeries struct {
	id, creator, vault           int64
	deadline, maturity           int64
	senior, junior               int64
	stage                        string
	cash, shares, recovery       int64
	seniorDue, juniorDue         int64
	seniorClaimed, juniorClaimed bool
}

var books [8]datedSeries
var lastSeriesID int64

func structured(who int64, op string, a, b, c, d int64) bool {
	switch op {
	case "seriesCreate", "seriesCancel", "seriesUnwind":
		require(b == 0 && c == 0 && d == 0, "unexpected series parameters")
	case "seriesFund", "seriesActivate", "seriesSettle", "seriesClaim":
		require(c == 0 && d == 0, "unexpected series parameters")
	default:
		return treasuryAction(who, op, a, b, c, d)
	}
	if op == "seriesCreate" {
		openSeries(who, a)
		return true
	}
	s := findSeries(a)
	if op == "seriesFund" || op == "seriesClaim" {
		require(b == 0 || b == 1, "choose senior or junior")
	}
	switch op {
	case "seriesFund":
		require(s.stage == "funding" && now < s.deadline, "series funding closed")
		require(who != s.senior && who != s.junior, "investors must be distinct")
		require((b == 0 && s.senior == -1) || (b == 1 && s.junior == -1), "side already funded")
		debit(who, seriesTarget)
		s.cash += seriesTarget
		if b == 0 {
			s.senior = who
		} else {
			s.junior = who
		}
	case "seriesCancel":
		require(s.stage == "funding", "series no longer funding")
		// A matched pair is committed until the activation deadline.
		require(now >= s.deadline ||
			(s.cash == 0 && who == s.creator) ||
			(s.cash == seriesTarget && (who == s.senior || who == s.junior)), "cancellation unavailable")
		if s.senior != -1 {
			s.seniorDue = seriesTarget
		}
		if s.junior != -1 {
			s.juniorDue = seriesTarget
		}
		s.stage = "cancelled"
	case "seriesClaim":
		s.claim(who, b)
	default:
		require(who == s.senior || who == s.junior || who == 7, "investor or keeper required")
		if op == "seriesActivate" {
			require(s.stage == "funding" && now < s.deadline, "activation window closed")
			require(s.senior != -1 && s.junior != -1 && s.cash == 2*seriesTarget, "both sides must fund")
			positive(b)
			minted := deploy(s.vault, s.cash, b, seriesSlip)
			require(minted > 0 && minted >= b, "not enough series shares")
			s.shares = minted
			s.cash = 0
			s.stage = "active"
		} else if op == "seriesUnwind" {
			// This checkpoint can be entered even when conversions are paused.
			// Failure in a subsequent transaction leaves all shares reserved.
			require(s.stage == "active" && now >= s.maturity, "series has not matured or exit already requested")
			s.stage = "pending"
		} else {
			require(s.stage == "pending" && s.shares > 0, "request the series exit before settlement")
			positive(b)
			net := recoverLP(s.vault, s.shares, b, seriesSlip)
			require(net >= b, "series recovery below minimum")
			s.bookRecovery(net)
		}
	}
	return true
}

func openSeries(who, vault int64) {
	require(vault == 0 || vault == 1, "invalid series vault")
	index := -1
	for i := 0; i < len(books); i++ {
		s := &books[i]
		if s.id == 0 {
			index = i
			break
		}
		if (s.stage == "cancelled" || s.stage == "settled") &&
			(s.senior == -1 || s.seniorClaimed) && (s.junior == -1 || s.juniorClaimed) &&
			s.cash == 0 && s.shares == 0 && (index < 0 || books[index].id > s.id) {
			index = i
		}
	}
	require(index >= 0, "all series occupied, finish outstanding claims")
	lastSeriesID++
	books[index] = datedSeries{
		id: lastSeriesID, creator: who, vault: vault, stage: "funding",
		deadline: now + 7*day, maturity: now + 30*day, senior: -1, junior: -1,
	}
}

func findSeries(id int64) *datedSeries {
	for i := 0; i < len(books); i++ {
		if id > 0 && books[i].id == id {
			return &books[i]
		}
	}
	panic("unknown series")
}

// The only non-test caller supplies proceeds returned by the vault exit.
// No marked NAV, external quote or caller-supplied recovery funds the ledger.
func (s *datedSeries) bookRecovery(net int64) {
	require(s.stage == "pending" && s.cash == 0 && net >= 0, "invalid recovery")
	s.recovery = net
	s.cash = net
	s.shares = 0
	s.seniorDue = net
	if net > seniorLimit {
		s.seniorDue = seniorLimit
	}
	s.juniorDue = net - s.seniorDue
	s.stage = "settled"
}

func (s *datedSeries) claim(who, side int64) {
	require(s.stage == "settled" || s.stage == "cancelled", "series has no distributable cash")
	amount := s.seniorDue
	if side == 0 {
		require(s.senior == who && !s.seniorClaimed, "senior claim unavailable")
	} else {
		require(s.junior == who && !s.juniorClaimed, "junior claim unavailable")
		amount = s.juniorDue
	}
	require(s.cash >= amount, "series balance mismatch")
	if amount > 0 {
		credit(who, amount)
	}
	s.cash -= amount
	if side == 0 {
		s.seniorClaimed = true
	} else {
		s.juniorClaimed = true
	}
}

func heldStructured(vault int64) int64 {
	total := project.shares[vault]
	for i := 0; i < len(books); i++ {
		if books[i].vault == vault {
			total += books[i].shares
		}
	}
	return total
}

func flagJSON(x bool) string {
	if x {
		return "true"
	}
	return "false"
}

func structuredJSON() string {
	result := `"series":[`
	sep := ""
	for i := 0; i < len(books); i++ {
		s := &books[i]
		if s.id == 0 {
			continue
		}
		result += sep + `{"id":` + num(s.id) + `,"creator":` + num(s.creator) + `,"vault":` + num(s.vault) +
			`,"deadline":` + num(s.deadline) + `,"maturity":` + num(s.maturity) + `,"senior":` + num(s.senior) +
			`,"junior":` + num(s.junior) + `,"stage":"` + s.stage + `","cash":` + num(s.cash) +
			`,"shares":` + num(s.shares) + `,"recovery":` + num(s.recovery) + `,"seniorDue":` + num(s.seniorDue) +
			`,"juniorDue":` + num(s.juniorDue) + `,"seniorClaimed":` + flagJSON(s.seniorClaimed) +
			`,"juniorClaimed":` + flagJSON(s.juniorClaimed) + `}`
		sep = ","
	}
	return result + `],"treasury":` + treasuryJSON()
}
