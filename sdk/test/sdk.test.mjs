import test from "node:test";
import assert from "node:assert/strict";
import { cctpHookPayload, cctpHookHex, parseUnits, formatUnits, scale6to7, scale7to6, plainError, releaseReason, TESTNET } from "../src/index.mjs";

test("cctp hook payload names receptionist then MANA escrow", () => {
  const escrow = "CCAXAKOAZAHZX2VV6N6SWBHCQNIUWF3NGJCH5Y67ENCN7MIWUM5HJNXO";
  const hook = cctpHookPayload({ receptionist: TESTNET.receptionist, escrow });
  assert.equal(hook.subarray(0, 28).every((b) => b === 0), true);
  assert.equal(hook.readUInt32BE(28), TESTNET.receptionist.length);
  assert.equal(hook.subarray(32, 32 + 56).toString(), TESTNET.receptionist);
  assert.equal(hook.subarray(88, 92).toString(), "MANA");
  assert.equal(hook.subarray(92).toString(), escrow);
  assert.equal(cctpHookHex({ receptionist: TESTNET.receptionist, escrow }).startsWith("0x"), true);
});

test("amount scaling between CCTP 6 decimals and Stellar 7 decimals", () => {
  assert.equal(scale6to7(10_000000n), 100_000000n);
  assert.equal(scale7to6(100_000000n), 10_000000n);
  assert.equal(parseUnits("100"), 1000_000000n);
  assert.equal(parseUnits("10.5"), 105_000000n);
  assert.equal(formatUnits(300000000n), "30");
  assert.equal(formatUnits(105_000000n), "10.5");
});

test("contract errors map to plain reasons", () => {
  assert.match(plainError(new Error("HostError: Error(Contract, #10)")).message, /cure window is still open/);
  assert.match(plainError(new Error("Error(Contract, #15)")).message, /referees still have time/);
  assert.match(plainError(new Error("Error(Contract, #2)"), "escrow").message, /amount must be above zero/);
  assert.match(plainError(new Error("Error(Contract, #2)"), "arbiter").message, /not a referee/);
  assert.match(plainError(new Error("Error(Contract, #5)"), "receptionist").message, /payload is invalid/);
});

test("release refusal states exact shortfall", () => {
  const reason = releaseReason({ code: 1, paid: "0", shortfall: "300000000" });
  assert.match(reason, /shortfall is 30/);
  assert.match(reason, /300000000 smallest units/);
  assert.match(releaseReason({ code: 0, paid: "1000000000", shortfall: "0" }), /released 100/);
  assert.match(releaseReason({ code: 2, paid: "0", shortfall: "0" }), /recipient is frozen/);
});
