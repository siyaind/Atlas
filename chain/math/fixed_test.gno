package math

import "testing"

func TestFullWidthRounding(t *testing.T) {
	if MulDiv(1000000000000, 1000000000000, 1000000*1000000, false) != 1000000000000 || MulDiv(5, 7, 3, true) != 12 || MulDiv(5, 7, 3, false) != 11 {
		t.Fatal("inexact rounding")
	}
	defer func() {
		if recover() == nil {
			t.Fatal("unsafe integer")
		}
	}()
	MulDiv(9007199254740991, 2, 1, false)
}
func TestEligibleBoundaries(t *testing.T) {
	const day int64 = 86400
	ages := [7]int64{0, day*5 - 1, day * 5, day*15 - 1, day * 15, day*45 - 1, day * 45}
	want := [7]int64{3000, 3000, 5000, 5000, 7000, 7000, 10000}
	for i, n := range ages {
		if Multiplier(n) != want[i] {
			t.Fatal("wrong eligibility")
		}
	}
	if Reward(0, 5*day, 100) != 150 || Reward(5*day, 10*day, 100) != 500 || Reward(15*day, 30*day, 100) != 2100 || Reward(0, 45*day, 100) != 2750 || Reward(45*day, 45*day, 100) != 4500 {
		t.Fatal("wrong emission integral")
	}
}
