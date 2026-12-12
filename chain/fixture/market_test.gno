package fixture

import "testing"

func TestConstantProduct(t *testing.T) {
	if Output(100, 1000, 1000, 0) != 90 || Output(100, 1000, 1000, 100) != 90 || Output(1000000, 1000000000, 1000000000, 30) != 996006 {
		t.Fatal("incorrect fee or impact")
	}
}
