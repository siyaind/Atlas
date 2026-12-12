package math

import "math/bits"

// MulDiv uses a full 128-bit intermediate. Expose only exact JS integers.
func MulDiv(x, y, d int64, up bool) int64 {
	if x < 0 || y < 0 || d <= 0 {
		panic("invalid ratio")
	}
	hi, lo := bits.Mul64(uint64(x), uint64(y))
	if hi >= uint64(d) {
		panic("ratio overflow")
	}
	q, r := bits.Div64(hi, lo, uint64(d))
	if q > 9007199254740990 {
		panic("amount too large")
	}
	if up && r != 0 {
		q++
	}
	return int64(q)
}

func Min(x, y int64) int64 {
	if x < y {
		return x
	}
	return y
}
func Multiplier(age int64) int64 { return Stage(age, [3]int64{5, 15, 45}) }
func Stage(age int64, tiers [3]int64) int64 {
	if age < 0 {
		panic("invalid age")
	}
	if age < tiers[0]*86400 {
		return 3000
	}
	if age < tiers[1]*86400 {
		return 5000
	}
	if age < tiers[2]*86400 {
		return 7000
	}
	return 10000
}

// Integrate in eligible seconds. At most four tiers per interval.
func Reward(age, elapsed, rate int64) int64 {
	return Scheduled(age, elapsed, rate, [3]int64{5, 15, 45})
}
func Scheduled(age, elapsed, rate int64, tiers [3]int64) int64 {
	if elapsed < 0 || elapsed > 31536000 || rate < 0 || rate > 10000000000 {
		panic("invalid emissions")
	}
	weighted := int64(0)
	for _, end := range []int64{tiers[0] * 86400, tiers[1] * 86400, tiers[2] * 86400, age + elapsed} {
		if age >= end || elapsed == 0 {
			continue
		}
		step := Min(elapsed, end-age)
		weighted += step * Stage(age, tiers)
		elapsed -= step
		age += step
	}
	return MulDiv(weighted, rate, 864000000, false)
}
