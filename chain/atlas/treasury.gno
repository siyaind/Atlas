package atlas

// Signers are indices in the realm's fixed local identity registry.
// Every transfer out of the project has one immutable destination.
const treasuryRecipient int64 = 3

type projectLedger struct {
	created, frozen                      bool
	allowed, cap, tolerance              int64
	cash, deposited, withdrawn, realized int64
	shares, cost                         [2]int64
	fees, rewards, gnsFees               [2]int64
	feeBasis, rewardBasis, gnsFeeBasis   [2]int64
	epoch, nonce                         int64
	proposals                            [16]projectMotion
}

type projectMotion struct {
	// Immutable after proposal. Operators vote on id, which cannot be reused.
	id, action, vault, amount, slip, minimum int64
	creator, expiry, epoch                   int64
	// Votes use fixed slots, one per eligible signer.
	votes [3]bool
	stage string
}

var project projectLedger

func resetStructured() {
	project = projectLedger{}
	books = [8]datedSeries{}
	lastSeriesID = 0
}

func treasuryAction(who int64, op string, a, b, c, d int64) bool {
	switch op {
	case "treasuryCreate":
		require(a == 0 && b == 0 && c == 0 && d == 0, "unexpected creation parameters")
	case "treasuryApprove", "treasuryCancel", "treasuryExecute", "treasuryDeposit":
		require(b == 0 && c == 0 && d == 0, "unexpected treasury parameters")
	case "treasuryPropose":
		// All four arguments define the proposal.
	default:
		return false
	}
	require(who >= 3 && who <= 5, "treasury operator required")
	if op == "treasuryCreate" {
		require(!project.created, "project already exists")
		project = projectLedger{created: true, allowed: 0, cap: 500 * unit, tolerance: 100}
		return true
	}
	require(project.created, "create a project first")
	if op == "treasuryDeposit" {
		require(!project.frozen, "treasury paused")
		positive(a)
		positive(project.deposited + a)
		debit(who, a)
		project.cash += a
		project.deposited += a
	} else if op == "treasuryPropose" {
		proposeTreasury(who, a, b, c, d)
	} else {
		p := findMotion(a)
		require(p.status() == "pending", "proposal closed, expired or superseded")
		switch op {
		case "treasuryApprove":
			require(!p.votes[who-3], "operator already approved")
			p.votes[who-3] = true
		case "treasuryCancel":
			p.stage = "cancelled"
		case "treasuryExecute":
			votes := 0
			for i := 0; i < 3; i++ {
				if p.votes[i] {
					votes++
				}
			}
			require(votes >= 2, "two distinct approvals required")
			p.validate()
			p.execute()
			p.stage = "executed"
		}
	}
	return true
}

func (p *projectMotion) status() string {
	if p.stage != "pending" {
		return p.stage
	}
	if p.epoch != project.epoch {
		return "superseded"
	}
	if now >= p.expiry {
		return "expired"
	}
	return "pending"
}

func findMotion(id int64) *projectMotion {
	for i := 0; i < len(project.proposals); i++ {
		if id > 0 && project.proposals[i].id == id {
			return &project.proposals[i]
		}
	}
	panic("unknown proposal")
}

func proposeTreasury(who, action, vault, amount, slip int64) {
	p := projectMotion{
		id: project.nonce + 1, action: action, vault: vault, amount: amount, slip: slip,
		creator: who, epoch: project.epoch, expiry: now + 3*day, stage: "pending",
	}
	p.validate()
	p.minimum = p.quoteMinimum()
	index := -1
	for i := 0; i < len(project.proposals); i++ {
		prior := &project.proposals[i]
		if prior.id == 0 {
			index = i
			break
		}
		if prior.status() != "pending" && (index < 0 || project.proposals[index].id > prior.id) {
			index = i
		}
	}
	require(index >= 0, "all proposal slots occupied, cancel or execute an open proposal")
	project.nonce = p.id
	project.proposals[index] = p
}

func projectExposure() int64 {
	var exposure int64
	for i := int64(0); i < 2; i++ {
		mark := project.cost[i]
		if project.shares[i] > 0 {
			nav := value(i, project.shares[i])
			if nav > mark {
				mark = nav
			}
		}
		exposure += mark
	}
	return exposure
}

// Check limits on submission AND again on execution. An outstanding proposal
// reserves neither cash nor shares and may become infeasible before execution.
func (p *projectMotion) validate() {
	a, v, x, slip := p.action, p.vault, p.amount, p.slip
	require(a >= 0 && a <= 8, "unknown treasury action")
	require(slip >= 0 && slip <= 300, "slippage must be 0 to 300 basis points")
	require(!project.frozen || a == 6 || a == 7, "treasury paused")
	if a == 1 || a == 3 || a == 8 || (a == 0 && (project.shares[0] > 0 || project.shares[1] > 0)) {
		fresh()
	}
	if a == 0 {
		require(v >= 0 && v <= 2, "unknown vault policy")
		positive(x)
		require(x >= projectExposure(), "cap below current exposure")
		require(v == 2 || project.shares[1-v] == 0, "redeem excluded vault before changing policy")
		return
	}
	require(slip <= project.tolerance, "slippage exceeds policy")
	require(v == 0 || v == 1, "unknown vault")
	if a == 1 || a == 2 || a == 3 || a == 8 {
		require(project.allowed == 2 || project.allowed == v, "vault outside policy")
	} else {
		require(v == 0, "unexpected vault argument")
	}
	switch a {
	case 1:
		positive(x)
		require(x <= project.cash, "insufficient idle GNOT")
		require(projectExposure()+x <= project.cap, "exposure cap exceeded")
	case 2, 3:
		require(x == 0 && project.shares[v] > 0, "requires a funded vault and zero amount")
		if a == 2 {
			require(slip == 0, "collection requires no swap")
		} else {
			require(projectExposure() <= project.cap, "redeem to meet cap before rebalancing")
		}
	case 4:
		positive(x)
		require(slip == 0 && x <= project.cash, "withdrawal needs idle cash and zero slippage")
	case 5, 6:
		require(slip == 0 && x == 0 && (a == 5 || project.frozen), "invalid pause transition")
	case 7:
		require(project.frozen && x == 0, "pause before emergency exit")
		require(project.cash > 0 || project.shares[0] > 0 || project.shares[1] > 0, "empty treasury")
	case 8:
		positive(x)
		require(x <= project.shares[v], "insufficient project shares")
	}
}

func (p *projectMotion) quoteMinimum() int64 {
	var quote int64
	switch p.action {
	case 1:
		quote = mul(p.amount, unit, value(p.vault, unit))
	case 8:
		quote = value(p.vault, p.amount)
	default:
		return 0
	}
	floor := mul(quote, 10000-p.slip, 10000)
	require(floor > 0, "proposal too small to set a minimum")
	return floor
}

// The only asset the treasury accepts or pays out is GNOT. The vault
// adapter handles the fixed GNS / wrapped GNOT pair during deployment.
func (p *projectMotion) execute() {
	v, x := p.vault, p.amount
	switch p.action {
	case 0:
		project.allowed = v
		project.cap = x
		project.tolerance = p.slip
		project.epoch++
	case 1:
		saveAccrued(v)
		minted := deploy(v, x, p.minimum, p.slip)
		require(minted >= p.minimum, "allocation below approved minimum")
		project.cash -= x
		project.shares[v] += minted
		project.cost[v] += x
		resetBasis(v)
		require(projectExposure() <= project.cap, "allocation would exceed exposure cap")
	case 2:
		harvest(v)
	case 3:
		rebalance(v, p.slip)
		require(projectExposure() <= project.cap, "rebalance would exceed exposure cap")
	case 4:
		payRecipient(x)
	case 5, 6:
		project.frozen = p.action == 5
		project.epoch++
	case 7:
		// The whole unwind is atomic, including the transfer to operator A.
		// An adapter failure leaves the paused treasury and approvals intact.
		for i := int64(0); i < 2; i++ {
			if project.shares[i] > 0 {
				redeemProject(i, project.shares[i], 1, p.slip)
			}
		}
		payRecipient(project.cash)
		project.epoch++
	case 8:
		redeemProject(v, x, p.minimum, p.slip)
	}
}

func redeemProject(v, shares, floor, slip int64) {
	available()
	saveAccrued(v)
	released := mul(project.cost[v], shares, project.shares[v])
	// The burn checkpoint must see only the surviving project shares.
	// They can earn GNS fees on the following exit swap. The transaction
	// rolls back the entire redemption if either leg misses its limit.
	project.shares[v] -= shares
	net := recoverLP(v, shares, floor, slip)
	require(net >= floor, "redemption below approved minimum")
	project.cost[v] -= released
	project.cash += net
	project.realized += net - released
}

func payRecipient(amount int64) {
	require(amount > 0 && amount <= project.cash, "payment exceeds project balance")
	credit(treasuryRecipient, amount)
	project.cash -= amount
	project.withdrawn += amount
}

// Attribute accrued fees and rewards once. Embedded yield purchased on a
// deposit is cost basis, not earnings. Vault harvests checkpoint all project
// accrual before the adapter rolls it into active inventory.
func projectEarnings(v int64) (int64, int64, int64) {
	fees, rewards, gnsFees := project.fees[v], project.rewards[v], project.gnsFees[v]
	if project.shares[v] > 0 {
		f, r := earned(v, project.shares[v])
		g := earnedGns(v, project.shares[v])
		if f > project.feeBasis[v] {
			fees += f - project.feeBasis[v]
		}
		if r > project.rewardBasis[v] {
			rewards += r - project.rewardBasis[v]
		}
		if g > project.gnsFeeBasis[v] {
			gnsFees += g - project.gnsFeeBasis[v]
		}
	}
	return fees, rewards, gnsFees
}

func resetBasis(v int64) {
	if project.shares[v] == 0 {
		project.feeBasis[v], project.rewardBasis[v], project.gnsFeeBasis[v] = 0, 0, 0
	} else {
		project.feeBasis[v], project.rewardBasis[v] = earned(v, project.shares[v])
		project.gnsFeeBasis[v] = earnedGns(v, project.shares[v])
	}
}

func saveAccrued(v int64) {
	project.fees[v], project.rewards[v], project.gnsFees[v] = projectEarnings(v)
	resetBasis(v)
}

func treasuryHarvest(v int64) {
	if project.shares[v] > 0 {
		project.fees[v], project.rewards[v], project.gnsFees[v] = projectEarnings(v)
		project.feeBasis[v], project.rewardBasis[v], project.gnsFeeBasis[v] = 0, 0, 0
	}
}

func pairJSON(a, b int64) string {
	return "[" + num(a) + "," + num(b) + "]"
}

func treasuryJSON() string {
	f0, r0, g0 := projectEarnings(0)
	f1, r1, g1 := projectEarnings(1)
	out := `{"created":` + flagJSON(project.created) + `,"paused":` + flagJSON(project.frozen) +
		`,"allowed":` + num(project.allowed) + `,"cap":` + num(project.cap) + `,"slipBps":` + num(project.tolerance) +
		`,"cash":` + num(project.cash) + `,"deposited":` + num(project.deposited) + `,"withdrawn":` + num(project.withdrawn) +
		`,"shares":` + pairJSON(project.shares[0], project.shares[1]) + `,"cost":` + pairJSON(project.cost[0], project.cost[1]) +
		`,"fees":` + pairJSON(f0, f1) + `,"gnsFees":` + pairJSON(g0, g1) + `,"rewards":` + pairJSON(r0, r1) + `,"realized":` + num(project.realized) +
		`,"proposals":[`
	sep := ""
	for i := 0; i < len(project.proposals); i++ {
		p := &project.proposals[i]
		if p.id == 0 {
			continue
		}
		out += sep + `{"id":` + num(p.id) + `,"action":` + num(p.action) + `,"vault":` + num(p.vault) +
			`,"amount":` + num(p.amount) + `,"slipBps":` + num(p.slip) + `,"minimum":` + num(p.minimum) +
			`,"creator":` + num(p.creator) + `,"expiry":` + num(p.expiry) + `,"stage":"` + p.status() + `","votes":[`
		comma := ""
		for j := int64(0); j < 3; j++ {
			if p.votes[j] {
				out += comma + num(j+3)
				comma = ","
			}
		}
		out += "]}"
		sep = ","
	}
	return out + "]}"
}
