import { test } from "node:test";
import assert from "node:assert/strict";
import { asHash, describeReceipt } from "../src/lib/monitor.ts";
import { periods, token, factory } from "../src/lib/gateway.ts";
import { hexToString } from "viem";
import manifest from "../../deployments/bsc-testnet.json" with { type: "json" };
test("receipt confirmation depth and rejection", () => {
  assert.match(describeReceipt("success", 10n, 10n), /^Included/);
  assert.match(describeReceipt("success", 10n, 12n), /^Confirmed/);
  assert.match(describeReceipt("reverted", 10n, 21n), /^Reverted/);
  assert.throws(() => describeReceipt("success", 12n, 11n));
  for (const h of ["", "0x" + "0".repeat(64), "0x99", "0x" + "g".repeat(64)])
    assert.throws(() => asHash(h));
});
test("period identities, asset and registry match the deployment manifest", () => {
  assert.equal(token, manifest.wrapper);
  assert.equal(factory, manifest.factory);
  assert.equal(periods.length, 3);
  for (const [i, p] of periods.entries()) {
    const m = manifest.periods[i];
    assert.equal(p.expected, m.pool);
    assert.equal(p.creationTx, asHash(m.creation));
    assert.equal(hexToString(p.key, { size: 32 }), m.key);
    assert.equal(p.supplier, manifest.actors.Supplier);
  }
});
