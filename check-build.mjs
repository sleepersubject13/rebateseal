import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import config from "./deployments/bsc-testnet.json" with { type: "json" };
import rows from "./app/src/app/demo/receipts.json" with { type: "json" };
for (const name of ["RecoveryPool", "RecoveryFactory"]) {
  const { object, immutableReferences } = JSON.parse(
    readFileSync("out/" + name + ".sol/" + name + ".json"),
  ).deployedBytecode;
  assert.equal(
    createHash("sha256")
      .update(Buffer.from(object.slice(2), "hex"))
      .digest("hex"),
    config[name + "RuntimeSha256"],
  );
  if (name === "RecoveryPool")
    assert.deepEqual(
      Object.values(immutableReferences).map((a) =>
        a.map((x) => {
          assert.equal(x.length, 32);
          return x.start;
        }),
      ),
      config.immutableOffsets,
    );
}
const index = readFileSync("docs/RECEIPTS.md", "utf8");
assert.equal(new Set(rows.map((r) => r.hash)).size, 54);
assert.equal(rows.length, 54);
rows.forEach(({ seq, block, hash, operation }, i) => {
  assert.equal(seq, i + 1);
  const fee = ((config.gasUsed[i] * config.gasPriceWei) / 1e18).toFixed(10);
  const line = index.split("\n").find((l) => l.includes("/tx/" + hash + ")"));
  assert.ok(
    line?.startsWith("| " + seq + " | " + operation + " | " + block + " | "),
  );
  assert.equal(Number(line.split("|")[4]), Number(fee));
});
for (const p of config.periods)
  assert.equal(rows[p.first - 1].hash, p.creation);
console.log(
  "Factory, pool, immutable offsets and public receipt index matched.",
);
