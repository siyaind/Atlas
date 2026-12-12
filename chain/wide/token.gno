package wide

import (
	"chain/runtime"
	"gno.land/r/atlas/atlas"
)

func Name() string                           { return "Atlas wide receipt" }
func Symbol() string                         { return "aWIDE" }
func Decimals() uint8                        { return 6 }
func TotalSupply() int64                     { return atlas.ReceiptSupply(0) }
func BalanceOf(owner address) int64          { return atlas.ReceiptBalance(0, owner) }
func Allowance(owner, spender address) int64 { return atlas.ReceiptAllowance(0, owner, spender) }
func Transfer(cur realm, to address, amount int64) {
	runtime.AssertOriginCall()
	who := cur.Previous().Address()
	atlas.ReceiptCall(cross(cur), who, 0, "transfer", who, to, amount)
}
func Approve(cur realm, spender address, amount int64) {
	runtime.AssertOriginCall()
	who := cur.Previous().Address()
	atlas.ReceiptCall(cross(cur), who, 0, "approve", who, spender, amount)
}
func TransferFrom(cur realm, from, to address, amount int64) {
	runtime.AssertOriginCall()
	who := cur.Previous().Address()
	atlas.ReceiptCall(cross(cur), who, 0, "transferFrom", from, to, amount)
}
