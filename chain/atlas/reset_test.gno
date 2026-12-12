package atlas

func resetForTest() {
	tiers = [3]int64{5, 15, 45}
	users = [9]account{}
	funds = [2]vault{}
	funds[0].lower = -1200
	funds[0].upper = 1200
	funds[1].lower = -240
	funds[1].upper = 240
	exits = [32]exit{}
	offers = [32]order{}
	lastExit = 0
	nextOffer = 0
	reverseIn = 0
	reverseOut = 0
	nextLP = 0
	swaps = 0
	issued = 0
	revision = 0
	sink = 0
	nativeBacking = 0
	now = epoch
	observed = epoch
	price = unit
	tick = 0
	emission = 2 * unit
	paused = false
	feeBps = 0
	costBps = 0
	poolGns = limit
	poolWrapped = limit
	resetStructured()
}
