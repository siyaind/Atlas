// This browser-only adapter is compiled with the financial code from chain/.
// Every simulation starts from the same initial state and runs a bounded list
// of intents. A failed simulation, including a panic, never mutates the log.
package main

import (
	"encoding/json"
	"fmt"
	"syscall/js"
)

var signers = [9]string{"demo-depositor", "demo-lender", "demo-trader", "demo-operator-a", "demo-operator-b", "demo-operator-c", "demo-liquidator", "demo-keeper", "demo-lab"}

type intent struct {
	Actor int64
	Op    string
	Args  [4]int64
}
type entry struct {
	Time  int64  `json:"time"`
	Delta string `json:"delta"`
}

func replay(_ js.Value, args []js.Value) (out any) {
	defer func() {
		if err := recover(); err != nil {
			out = js.ValueOf(map[string]any{"error": fmt.Sprint(err)})
		}
	}()
	restoreGenesis()
	var calls []intent
	if err := json.Unmarshal([]byte(args[0].String()), &calls); err != nil {
		panic("Invalid demo history")
	}
	require(len(calls) <= 515, "Demo session full. Reset the simulation to start again.")
	bank := [9]int64{}
	for i := range bank {
		bank[i] = 3000000 * unit
	}
	entries := make([]entry, 0, len(calls))
	for _, call := range calls {
		who, op, p := call.Actor, call.Op, call.Args
		member(who)
		before := users[who]
		sent := int64(0)
		switch op {
		case "bootstrap":
			sent = limit
		case "fund":
			positive(p[0])
			sent = 2 * p[0]
		case "cashOut":
			positive(p[0])
			sent = -p[0]
		}
		require(sent <= bank[who], "Insufficient simulated bank balance")
		bank[who] -= sent
		nativeBacking += sent
		note := ""
		if op == "step" {
			note = plan()
		}
		dispatch(who, op, p[0], p[1], p[2], p[3])
		checkBooks()
		checkInventory()
		revision++
		entries = append(entries, entry{now, note + delta(before, users[who])})
	}
	b, err := json.Marshal(struct {
		State   json.RawMessage `json:"state"`
		Bank    [9]int64        `json:"bank"`
		Entries []entry         `json:"entries"`
		Plan    string          `json:"plan"`
	}{json.RawMessage(snapshot()), bank, entries, plan()})
	if err != nil {
		panic(err)
	}
	return string(b)
}

func main() {
	captureGenesis()
	js.Global().Set("atlasReplay", js.FuncOf(replay))
	select {}
}
