import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getAddress,
  zeroAddress,
  toHex,
  decodeFunctionData,
  type Address,
} from "viem";
import {
  budget,
  assetCall,
  assetStep,
  independent,
  trialKey,
  newTrial,
  validateTrial,
  options,
  bid,
} from "../src/participant/plan.ts";
import { envelope, verifyMined } from "../src/participant/execute.ts";
import { inspectPermit } from "../src/participant/permit.ts";
import { singleSnapshot } from "../src/participant/crypto.ts";
import { gate } from "../src/participant/metadata.mjs";
import { factoryAbi } from "../src/lib/abi.ts";
import { factory, underlying, token } from "../src/lib/gateway.ts";
import { type State } from "../src/lib/domain.ts";
import manifest from "../../deployments/bsc-testnet.json" with { type: "json" };
const who = (i: number) => getAddress(toHex(i, { size: 20 }));
const supplier = who(101),
  ds = [who(102), who(103), who(104)] as const,
  code = "sample01";
const draft = newTrial(supplier, code, ds, 5000n);
test("fresh trial addresses, budget, code namespace and deadlines", () => {
  for (const a of [...Object.values(manifest.actors), zeroAddress])
    assert.throws(() => independent(a as Address));
  assert.throws(() => trialKey("RebateSeal 1.5 q4"));
  assert.throws(() => newTrial(supplier, code, [ds[0], ds[0], ds[2]], 5000n));
  assert.equal(draft.target, factory);
  const { args } = decodeFunctionData({ abi: factoryAbi, data: draft.data });
  assert.deepEqual(args, [
    trialKey(code),
    {
      budget: 1400_000000n,
      distributors: ds,
      caps: [1500, 1000, 1000],
      cutoff: 6800n,
      start: 7100n,
      end: 8900n,
    },
  ]);
});
test("asset sequence and exact mock token destinations", () => {
  assert.equal(assetStep(0n, 0n, false), "mint");
  assert.equal(assetStep(budget, 0n, false), "approve");
  assert.equal(assetStep(budget, budget, false), "wrap");
  assert.equal(assetStep(0n, 0n, true), "create");
  assert.throws(() => assetStep(0n, 1n, false));
  assert.throws(() => assetStep(budget, 0n, true));
  const mint = assetCall(supplier, "mint"),
    approve = assetCall(supplier, "approve"),
    wrap = assetCall(supplier, "wrap");
  assert.equal(mint.target, underlying);
  assert.equal(approve.target, underlying);
  assert.equal(wrap.target, token);
  assert.ok(mint.data.endsWith(toHex(budget, { size: 32 }).slice(2)));
  assert.ok(approve.data.toLowerCase().includes(token.slice(2).toLowerCase()));
  assert.ok(wrap.data.toLowerCase().includes(supplier.slice(2).toLowerCase()));
});
test("roles exclude other payees, arbitrary periods and duplicate submissions", () => {
  const s = {
    ...draft.terms,
    key: draft.key,
    supplier,
    account: ds[0],
    role: "Distributor",
    stage: 3,
    time: 7200n,
    reported: false,
    shipped: [true, true, true],
  } as State;
  validateTrial(s, code);
  assert.deepEqual(options(s), ["submitSales"]);
  assert.deepEqual(options({ ...s, reported: true }), []);
  assert.deepEqual(options({ ...s, stage: 6 }), []);
  assert.throws(() => validateTrial({ ...s, account: who(110) }, code));
  assert.throws(() => validateTrial({ ...s, key: trialKey("sample02") }, code));
  assert.throws(() => validateTrial({ ...s, budget: 10n }, code));
});
test("receipt reconciliation rejects wrong network, nonce, recipient, fees and stale simulation", () => {
  const call = {
    ...assetCall(supplier, "wrap"),
    account: supplier,
    nonce: 2,
    time: 100n,
    gas: 600000n,
  };
  const hash = toHex(11, { size: 32 }),
    blockHash = toHex(9, { size: 32 });
  const tx = {
    hash,
    from: supplier,
    to: token as Address,
    input: call.data,
    chainId: 97,
    nonce: 2,
    value: 0n,
    gas: call.gas,
    gasPrice: bid,
    type: "legacy",
    blockHash,
  };
  const receipt = {
    transactionHash: hash,
    status: "success",
    blockHash,
    gasUsed: 330000n,
    effectiveGasPrice: bid,
  };
  const block = { hash: blockHash, transactions: [hash], timestamp: 101n };
  assert.equal(envelope(call, 101000).chainId, "0x61");
  assert.throws(() => envelope(call, 130001));
  verifyMined(call, hash, tx, receipt, block);
  for (const bad of [
    { chainId: 1 },
    { from: ds[1] },
    { nonce: 3 },
    { input: "0x" as const },
    { type: "eip1559" },
    { value: 1n },
    { gasPrice: 1n },
    { to: supplier },
  ])
    assert.throws(() =>
      verifyMined(call, hash, { ...tx, ...bad }, receipt, block),
    );
  assert.throws(() =>
    verifyMined(call, hash, tx, { ...receipt, status: "reverted" }, block),
  );
  assert.throws(() =>
    verifyMined(call, hash, tx, receipt, { ...block, transactions: [] }),
  );
  assert.throws(() =>
    verifyMined(call, hash, tx, receipt, { ...block, timestamp: 221n }),
  );
});
test("metadata adapter only serves allowed verification calls and coalesces duplicates", async () => {
  let n = 0;
  const guard = gate(async () => {
    n++;
    return Response.json({ jsonrpc: "2.0", id: 1, result: "0xaa36a7" });
  });
  const request = singleSnapshot(guard.rpc, () => {});
  const q = { method: "eth_chainId" };
  await Promise.all([request(q), request(q)]);
  assert.equal(n, 1);
  await assert.rejects(request({ method: "eth_accounts" }));
  assert.equal(n, 1);
});
test("reject an empty decryption scope before wallet access", () => {
  assert.throws(() =>
    inspectPermit({} as never, {
      pool: who(77),
      account: supplier,
      publicKey: toHex(0),
      context: toHex(0),
    }),
  );
});
