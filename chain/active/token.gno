package active

import (
	"chain/runtime"
	"gno.land/r/atlas/atlas"
)

func Name() string                           { return "Atlas active receipt" }
func Symbol() string                         { return "aACTIVE" }
func Decimals() uint8                        { return 6 }
func TotalSupply() int64                     { return atlas.ReceiptSupply(1) }
func BalanceOf(owner address) int64          { return atlas.ReceiptBalance(1, owner) }
func Allowance(owner, spender address) int64 { return atlas.ReceiptAllowance(1, owner, spender) }
func Transfer(cur realm, to address, amount int64) {
	runtime.AssertOriginCall()
	who := cur.Previous().Address()
	atlas.ReceiptCall(cross(cur), who, 1, "transfer", who, to, amount)
}
func Approve(cur realm, spender address, amount int64) {
	runtime.AssertOriginCall()
	who := cur.Previous().Address()
	atlas.ReceiptCall(cross(cur), who, 1, "approve", who, spender, amount)
}
func TransferFrom(cur realm, from, to address, amount int64) {
	runtime.AssertOriginCall()
	who := cur.Previous().Address()
	atlas.ReceiptCall(cross(cur), who, 1, "transferFrom", from, to, amount)
}
