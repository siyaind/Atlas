package fixture

import (
	"chain/runtime"
	"gno.land/p/atlas/math"
	"strconv"
)

var issued int64
var trades int64
var owner [2]int64
var active [2]bool
var checkpoints [2]int64

// Only the isolated local Atlas build can request issuance or mutate the adapter.
func Record(cur realm, issuance, swaps, id0, id1 int64, live0, live1 bool) {
	id := runtime.ChainID()
	if (id != "atlas-review" && id != "atlas-clean" && id != "atlas-test") || cur.Previous().PkgPath() != "gno.land/r/atlas/atlas" {
		panic("local adapter only")
	}
	issued += issuance
	trades += swaps
	if owner[0] != id0 {
		checkpoints[0]++
	}
	if owner[1] != id1 {
		checkpoints[1]++
	}
	owner = [2]int64{id0, id1}
	active = [2]bool{live0, live1}
}

func Output(input, reserveIn, reserveOut, bps int64) int64 {
	if input <= 0 || reserveIn <= 0 || reserveOut <= 0 || bps < 0 || bps > 500 {
		panic("invalid swap")
	}
	net := math.MulDiv(input, 10000-bps, 10000, false)
	return math.MulDiv(net, reserveOut, reserveIn+net, false)
}

func Render(path string) string {
	return "# Local GnoSwap adapter\n\nSynthetic reserves, fixed tick eligibility and emissions. Sole LP custodian is [Atlas](/r/atlas/atlas).\n\nGNS issued (local micro units) " + strconv.FormatInt(issued, 10) + " • Swaps " + strconv.FormatInt(trades, 10) + "\n\nWide position " + strconv.FormatInt(owner[0], 10) + " / Active position " + strconv.FormatInt(owner[1], 10)
}
