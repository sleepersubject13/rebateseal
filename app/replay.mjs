// Reproduce the contract results embedded in Explore from a clean local Foundry build.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { parameters, replay } from "./participant.mjs";
const scenarios = [
  ["Partial payment", 6000, 3, 1],
  ["A alone", 6000, 1, 1],
  ["Unpaid balance", 6000, 3, 3],
  ["No reports", 0, 0, 0],
  ["Full payment", 5500, 3, 0],
];
const cases = [];
for (const [title, sales, count, fill] of scenarios) {
  const result = await replay(
    parameters("/replay/" + sales + "/" + count + "/" + fill),
  );
  cases.push({ title, sales, count, fill, ...result });
  console.log(title, JSON.stringify(result));
}
const path = "src/replay.json";
if (process.argv[2] === "--record")
  writeFileSync(path, JSON.stringify(cases, null, 2) + "\n");
else assert.deepEqual(cases, JSON.parse(readFileSync(path, "utf8")));
