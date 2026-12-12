package atlas

import "gno.land/p/atlas/math"

func positionJSON(p *position) string {
	list := ""
	for i := 0; i < 9; i++ {
		if i > 0 {
			list += ","
		}
		list += num(p.allowances[i])
	}
	return "{" + `"free":` + num(p.free) + `,` + `"locked":` + num(p.locked) + `,` + `"posted":` + num(p.posted) + `,` + `"queued":` + num(p.queued) + `,` + `"debt":` + num(p.debt) + `,` + `"principal":` + num(p.principal) + `,` + `"supply":` + num(p.supply) + `,` + `"leverage":` + num(p.leverage) + `,` + `"advance":` + num(p.advance) + `,` + `"equity":` + num(p.equity) + `,` + `"leveragePrincipal":` + num(p.leveragePrincipal) + `,"opted":` + flagJSON(p.opted) + `,"allowances":[` + list + "]}"
}
func accountJSON(i int) string {
	u := &users[i]
	return "{" + `"cash":` + num(u.cash) + `,` + `"wrapped":` + num(u.wrapped) + `,` + `"gns":` + num(u.gns) + `,` + `"approved":` + num(u.approved) + `,"address":"` + string(signers[i]) + `","positions":[` + positionJSON(&u.pos[0]) + "," + positionJSON(&u.pos[1]) + "]}"
}
func vaultJSON(v int64) string {
	f := &funds[v]
	gain, cost := forecast(v)
	return "{" + `"id":` + num(f.id) + `,` + `"lower":` + num(f.lower) + `,` + `"upper":` + num(f.upper) + `,` + `"age":` + num(f.age) + `,` + `"gns":` + num(f.gns) + `,` + `"wrapped":` + num(f.wrapped) + `,` + `"fees":` + num(f.fees) + `,` + `"gnsFees":` + num(f.gnsFees) + `,` + `"rewards":` + num(f.rewards) + `,` + `"realized":` + num(f.realized) + `,` + `"costs":` + num(f.costs) + `,` + `"shares":` + num(f.shares) + `,` + `"pendingGns":` + num(f.pendingGns) + `,` + `"pendingWrapped":` + num(f.pendingWrapped) + `,` + `"cash":` + num(f.cash) + `,` + `"loans":` + num(f.loans) + `,` + `"reserves":` + num(f.reserves) + `,` + `"badDebt":` + num(f.badDebt) + `,` + `"loss":` + num(f.loss) + `,` + `"stake":` + num(f.stake) + `,` + `"basis":` + num(f.basis) + `,` + `"harvested":` + num(f.harvested) + `,` + `"liquid":` + num(f.liquid) + `,` + `"holdGns":` + num(f.holdGns) + `,` + `"holdWrapped":` + num(f.holdWrapped) + `,` + `"idle":` + num(f.idle) + `,"forecast":` + num(gain) + `,"resetCost":` + num(cost) + `,"nav":` + num(value(v, unit)) + `,"rate":` + num(rate) + `,"multiplier":` + num(math.Stage(f.age, tiers)) + "}"
}
func snapshot() string {
	data := "{" + `"revision":` + num(revision) + `,` + `"now":` + num(now) + `,` + `"tick":` + num(tick) + `,` + `"price":` + num(price) + `,` + `"observed":` + num(observed) + `,` + `"emission":` + num(emission) + `,` + `"feeBps":` + num(feeBps) + `,` + `"costBps":` + num(costBps) + `,` + `"poolGns":` + num(poolGns) + `,` + `"poolWrapped":` + num(poolWrapped) + `,` + `"sink":` + num(sink) + `,` + `"issued":` + num(issued) + `,` + `"swaps":` + num(swaps) + `,"paused":` + flagJSON(paused) + `,"tiers":[` + num(tiers[0]) + "," + num(tiers[1]) + "," + num(tiers[2]) + "]" + `,"accounts":[`
	for i := 0; i < 9; i++ {
		if i > 0 {
			data += ","
		}
		data += accountJSON(i)
	}
	data += `],"vaults":[` + vaultJSON(0) + "," + vaultJSON(1) + `],"offers":[`
	sep := ""
	for i := 0; i < len(offers); i++ {
		o := &offers[i]
		if o.id == 0 {
			continue
		}
		stage := o.stage
		if stage == "open" && o.expiry <= now {
			stage = "expired"
		}
		data += sep + "{" + `"id":` + num(o.id) + `,` + `"vault":` + num(o.vault) + `,` + `"seller":` + num(o.seller) + `,` + `"remaining":` + num(o.remaining) + `,` + `"price":` + num(o.price) + `,` + `"expiry":` + num(o.expiry) + `,"stage":"` + stage + `"}`
		sep = ","
	}
	data += `],"exits":[`
	sep = ""
	for i := 0; i < len(exits); i++ {
		e := &exits[i]
		if e.id == 0 {
			continue
		}
		data += sep + "{" + `"id":` + num(e.id) + `,` + `"vault":` + num(e.vault) + `,` + `"owner":` + num(e.owner) + `,` + `"shares":` + num(e.shares) + `,` + `"gns":` + num(e.gns) + `,` + `"wrapped":` + num(e.wrapped) + `,"stage":"` + e.stage + `"}`
		sep = ","
	}
	return data + `],"reverseIn":` + num(reverseIn) + `,"reverseOut":` + num(reverseOut) + "," + structuredJSON() + "}"
}

func Render(path string) string {
	if path == "state" {
		return snapshot()
	}
	if path == "keeper" {
		return plan()
	}
	if path == "revision" {
		return num(revision)
	}
	if path == "positions" {
		return "# Position ledger\n\nRaw receipt balances in millionths.\n\n\x60\x60\x60json\n" + snapshot() + "\n\x60\x60\x60"
	}
	if path == "markets" {
		return "# Dated and treasury markets\n\n\x60\x60\x60json\n{" + structuredJSON() + "}\n\x60\x60\x60"
	}
	text := "# Atlas / Local liquidity\n\n[Positions](/r/atlas/atlas:positions) · [Markets](/r/atlas/atlas:markets) · [Fixture](/r/atlas/fixture)\n\nRevision " + num(revision) + " • Tick " + num(tick) + " • Oracle " + num(price) + " ugnot per GNS\n"
	for i := int64(0); i < 2; i++ {
		f := &funds[i]
		name := "Wide"
		if i == 1 {
			name = "Active"
		}
		text += "\n## " + name + " / LP " + num(f.id) + "\n\nRange [" + num(f.lower) + ", " + num(f.upper) + ") · eligible " + num(f.age) + " s\n\nInventory " + num(f.gns) + " micro-GNS + " + num(f.wrapped) + " wugnot. Supply " + num(f.shares) + " micro-shares.\n\nLending " + num(f.cash) + " ugnot available, " + num(f.loans) + " ugnot outstanding.\n"
	}
	return text
}
