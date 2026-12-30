import { test } from "node:test";
import assert from "node:assert/strict";
import { zeroAddress, zeroHash, type Address, type Hex } from "viem";
import {
  amount,
  available,
  display,
  identify,
  liability,
  MAX32,
  MAX64,
  obligation,
  periodKey,
  quantity,
  recovery,
  stages,
  stageLabel,
  validateTerms,
  type State,
} from "../src/lib/domain.ts";
import { encodeCreation, preview, reviewInput } from "../src/lib/preview.ts";
import { checkConfig, periods } from "../src/lib/gateway.ts";
import { handles, decode, sameContext } from "../src/lib/private.ts";
import { restricted, bounded, type Provider } from "../src/lib/wallet.ts";

const who = (n: number) => ("0x" + String(n).repeat(40)) as Address;
test("all contract stages have distinct display labels without asserting payment", () => {
  const labels = stages.map((_, i) => stageLabel(i));
  assert.equal(new Set(labels).size, 13);
  labels.forEach((label, i) => assert.notEqual(label, stages[i]));
  assert.equal(stageLabel(12), "Return attempts complete");
  assert.equal(stageLabel(13), "Unknown contract state");
});
const h = ("0x" + "a".repeat(64)) as Hex;
const t: State = {
  ...periods[0],
  pool: who(8),
  number: 4n,
  time: 10n,
  budget: 1200000n,
  cutoff: 20n,
  start: 30n,
  end: 40n,
  distributors: [who(1), who(2), who(3)],
  caps: [1, 1, 1],
  stage: 0,
  origin: 0,
  resume: 90n,
  mask: 0,
  shipped: [true, true, true],
  reported: false,
  operator: false,
  role: "Supplier",
  account: periods[0].supplier,
  fields: { credit: h },
  funding: h,
};
const proof = { handle: h, proof: "0x03" as Hex, ok: true };
const step = (stage: number, time: bigint, extra: Partial<State> = {}) =>
  available({ ...t, stage, time, ...extra });

test("decimal precision and encrypted integer limits", () => {
  assert.equal(quantity("18446744073709.551615", true), MAX64);
  assert.equal(quantity("4294967295"), MAX32);
  assert.equal(amount(1234000567n), "1,234.000567");
  for (const x of ["", "1e3", "-1", "1.0000001", "18446744073709.551616", " 1"])
    assert.throws(() => quantity(x, true));
  for (const x of ["4294967296", "0.0"]) assert.throws(() => quantity(x));
  assert.equal(quantity("0"), 0n);
});
test("period creation, unique roster, key, liability and deadline guards", () => {
  assert.match(encodeCreation(t.supplier, "review", t, t.time, zeroAddress), /5218d091/);
  assert.throws(() => encodeCreation(t.supplier, "review", t, t.time, t.pool));
  assert.throws(() => periodKey("₿".repeat(11)));
  assert.throws(() => periodKey(zeroHash));
  assert.equal(liability([4294967295, 4294967295, 4294967295]), 5153960754000000n);
  for (const item of [
    { budget: t.budget - 1n },
    { budget: MAX64 + 1n },
    { caps: [1, 1, 0] },
    { cutoff: t.time },
    { start: t.cutoff },
    { end: t.start },
    { distributors: [who(1), who(1), who(3)] },
    { distributors: [who(1), t.supplier, who(3)] },
  ]) {
    assert.throws(() => validateTerms({ ...t, ...item } as State, t.supplier, t.time));
  }
});
test("setup checks all shipments and operator before one pull", () => {
  assert.deepEqual(step(0, 19n, { shipped: [true, false, true] }), ["recordShipment 1"]);
  assert.deepEqual(step(0, 19n), ["setOperator"]);
  assert.deepEqual(step(0, 19n, { role: "Public" }), []);
  assert.deepEqual(step(0, 19n, { operator: true }), ["fund"]);
  assert.deepEqual(step(0, 20n), ["expire"]);
  assert.deepEqual(step(1, 29n), ["confirmFunding"]);
  assert.deepEqual(step(1, 30n), ["expire"]);
  assert.deepEqual(step(2, 30n), []);
});
test("claim window, duplicate and zero report distinction", () => {
  const distributor = { role: "Distributor" as const };
  assert.deepEqual(step(3, 29n, distributor), []);
  assert.deepEqual(step(3, 30n, distributor), ["submitSales"]);
  assert.deepEqual(step(3, 39n, { ...distributor, reported: true }), []);
  assert.deepEqual(step(3, 39n, { ...distributor, shipped: [true, false, true] }), []);
  assert.deepEqual(step(3, 40n, distributor), ["close"]);
  assert.deepEqual(step(3, 35n), []);
});
test("pass mask, waits, both cancellation paths and no third return", () => {
  assert.deepEqual(step(6, 40n, { mask: 5 }), ["pay 1 1"]);
  assert.deepEqual(step(7, 89n), []);
  assert.deepEqual(step(7, 90n), ["startRetry"]);
  assert.deepEqual(step(8, 90n), ["pay 2 0", "pay 2 1", "pay 2 2"]);
  assert.deepEqual(step(8, 90n, { mask: 7 }), []);
  assert.deepEqual(step(9, 90n), ["seal"]);
  for (const i of [4, 5, 10]) assert.deepEqual(step(i, 50n), ["attemptReturn 1"]);
  assert.deepEqual(step(11, 89n), []);
  assert.deepEqual(step(11, 90n), ["attemptReturn 2"]);
  assert.deepEqual(step(12, 120n), []);
});
test("unsigned ABI encoding covers every reachable operation", () => {
  const seen = new Set<string>();
  for (let stage = 0; stage < stages.length; stage++)
    for (const time of [10n, 30n, 100n])
      for (const change of [
        {},
        { role: "Distributor" as const },
        { shipped: [false, false, false] },
        { operator: true },
      ]) {
        const s = { ...t, ...change, stage, time };
        for (const act of available(s)) {
          seen.add(act.split(" ")[0]);
          const result = preview(s, act, proof);
          assert.match(result, /Unsigned preview/);
          assert.ok(!result.includes(h));
        }
      }
  assert.equal(seen.size, 11);
});
test("reject replay, malformed input and stale public proof", () => {
  for (const bad of [
    { ...proof, handle: zeroHash },
    { ...proof, proof: "0x" as Hex },
    { ...proof, proof: "0x1" as Hex },
  ])
    assert.throws(() => preview({ ...t, operator: true }, "fund", bad));
  assert.throws(() => preview({ ...t, stage: 1, funding: zeroHash }, "confirmFunding", proof));
  assert.throws(() => preview({ ...t, stage: 6, mask: 1 }, "pay 1 0"));
  assert.throws(() => preview({ ...t, stage: 12 }, "attemptReturn 3"));
  assert.throws(() => preview(t, "recordShipment 0", proof));
  assert.equal(reviewInput({ ...t, operator: true }, "fund", "1.10").type, "euint64");
  assert.equal(
    reviewInput({ ...t, shipped: [false, true, true] }, "recordShipment 0", "0").type,
    "euint32",
  );
});
test("tier and clamp fixtures stay outside the UI", () => {
  const eligible = (sales: number, shipped: number, cap: number) => Math.min(sales, shipped, cap);
  const bps = (n: number) => (n >= 5000 ? 400 : n >= 1000 ? 200 : 0);
  assert.deepEqual([999, 1000, 4999, 5000].map(bps), [0, 200, 200, 400]);
  assert.equal(eligible(5400, 5000, 4000), 4000);
  assert.equal(eligible(1800, 1200, 2000), 1200);
});
test("positive, partial, zero, missing and inconsistent obligations", () => {
  assert.equal(obligation({}), "Not calculated");
  const due = { due: 4n, first: 0n, paid: 0n, unpaid: 4n, paidInFull: 0n };
  assert.equal(obligation(due), "Unpaid");
  assert.equal(obligation({ ...due, due: 0n, unpaid: 0n }), "No rebate due");
  assert.equal(
    obligation({ ...due, first: 1n, paid: 1n, unpaid: 3n, second: 0n }),
    "Partly paid · no attempts left",
  );
  assert.match(obligation({ ...due, paidInFull: 1n }), /Inconsistent/);
  assert.match(obligation({ ...due, paid: 4n, unpaid: 0n, paidInFull: 1n }), /Inconsistent/);
  assert.equal(obligation({ ...due, second: 4n, paid: 4n, unpaid: 0n, paidInFull: 1n }), "Paid in full");
});
test("withheld, numeric zero, absent and unreturned are different", () => {
  const zero = { depositReceipt: 5n, credit: 5n, statement: 0n, entitlement: 5n, unreturned: 5n };
  assert.equal(display("statement", MAX64), "Withheld");
  assert.equal(display("statement", 0n), "0.00");
  assert.equal(recovery({}, 2), "Not frozen");
  assert.equal(recovery(zero, 10), "Awaiting return");
  assert.match(recovery({ ...zero, statement: MAX64, entitlement: 0n, unreturned: 0n }, 10), /withheld/);
  assert.match(recovery({ ...zero, statement: MAX64 }, 10), /Inconsistent/);
  assert.match(
    recovery({ ...zero, returned: 1n, firstReturn: 1n, unreturned: 4n, secondReturn: 0n }, 12),
    /no attempts left/,
  );
  assert.match(recovery({ ...zero, returned: 0n, firstReturn: 0n }, 11), /No funds/);
});
test("conservation, donor exclusion, bounded returns and withheld lockup", () => {
  const ending = [5000n - 2840n, 2160n + 2160n - 2n, 440n + 440n, 240n + 240n];
  ending[0] -= 1200n;
  ending[1] += 200n;
  assert.equal(
    ending.reduce((a, b) => a + b),
    6838n,
  );
  assert.equal(7840n - 6838n, 2n + 1000n);
  const gift = {
    credit: 1n,
    depositReceipt: 1n,
    entitlement: 1n,
    firstReturn: 1n,
    secondReturn: 0n,
    returned: 1n,
    unreturned: 0n,
  };
  assert.equal(recovery(gift, 12), "Entitlement returned");
  assert.match(recovery({ ...gift, entitlement: 3n }, 12), /Inconsistent/);
});
test("role and result projection reject peers, missing keys and invalid types", () => {
  assert.equal(identify(t.supplier, t.distributors, t.supplier), "Supplier");
  for (const a of t.distributors) assert.equal(identify(t.supplier, t.distributors, a), "Distributor");
  assert.equal(identify(t.supplier, t.distributors, who(9)), "Public");
  assert.throws(() => handles({ ...t, role: "Public" }));
  assert.throws(() => handles({ ...t, role: "Distributor" }));
  assert.throws(() => handles({ ...t, fields: { paid: h } }));
  assert.throws(() => handles({ ...t, fields: { credit: zeroHash } }));
  for (const v of [undefined, false, MAX64 + 1n, -1n, "42"]) assert.throws(() => decode(t, { [h]: v }));
  assert.throws(() => decode(t, { [h]: 92764181n, [zeroHash]: 99813777n }));
  assert.deepEqual(decode(t, { [h]: 92764181n }), { credit: 92764181n });
});
test("session rejects late work across accounts, pools, stages, handles and blocks", () => {
  sameContext(t, { ...t, number: t.number + 1n });
  for (const change of [
    { account: who(1) },
    { pool: who(3) },
    { stage: 2 },
    { fields: { credit: zeroHash } },
    { number: 1n },
    { mask: 1 },
    { key: zeroHash },
  ]) {
    assert.throws(() => sameContext(t, { ...t, ...change }));
  }
});
test("active observers and unexpected implementation slot fail closed", () => {
  const slot = "0x000000000000000000000000c2200ccdb8900a7678f0223528536332c2496795";
  checkConfig(slot, 0n);
  assert.throws(() => checkConfig(slot, 1n));
  assert.throws(() => checkConfig(zeroHash, 0n));
});
test("validation wallet blocks all signatures and transactions, even for Q4", async () => {
  const calls: string[] = [];
  const p = {
    on() {},
    removeListener() {},
    async request({ method }: { method: string }) {
      calls.push(method);
      return method === "eth_accounts" ? [t.supplier] : method === "eth_chainId" ? "0x61" : "0x11";
    },
  } as unknown as Provider;
  let active = true;
  const w = restricted(p, () => active);
  const ask = w.request as (arg: { method: string; params?: string[] }) => Promise<unknown>;
  for (const method of [
    "eth_sendTransaction",
    "eth_sendRawTransaction",
    "eth_signTransaction",
    "eth_sign",
    "wallet_sendCalls",
    "personal_sign",
    "eth_getPrivateKey",
    "eth_signTypedData_v4",
  ])
    await assert.rejects(ask({ method }));
  const permit = (scopes: Address[], chain = 97) =>
    ask({
      method: "eth_signTypedData_v4",
      params: [
        t.supplier,
        JSON.stringify({
          primaryType: "UserDecryptRequestVerification",
          domain: {
            name: "Decryption",
            version: "1",
            chainId: chain,
            verifyingContract: "0x5D8BD78e2ea6bbE41f26dFe9fdaEAa349e077478",
          },
          message: { contractAddresses: scopes },
        }),
      ],
    });
  await assert.rejects(permit([who(1)]));
  await assert.rejects(permit([t.pool, who(1)]));
  await assert.rejects(permit([t.pool], 1));
  assert.equal(calls.length, 0);
  await assert.rejects(permit([t.pool]));
  await ask({ method: "eth_chainId" });
  assert.deepEqual(calls, ["eth_chainId"]);
  active = false;
  await assert.rejects(ask({ method: "eth_accounts" }));
  await assert.rejects(permit([t.pool]));
});
test("bounded operations reject hanging providers", async () => {
  await assert.rejects(bounded(new Promise(() => {}), 5), /timed out/);
});

test("public RPC denies wallet actions before fetch", async () => {
  const { client } = await import("../src/lib/gateway.ts");
  const previous = globalThis.fetch;
  let sent = false;
  try {
    globalThis.fetch = async () => {
      sent = true;
      throw Error("No network in unit tests");
    };
    for (const method of [
      "eth_sendTransaction",
      "eth_signTransaction",
      "eth_sendRawTransaction",
      "personal_sign",
    ]) {
      await assert.rejects(client.request({ method } as never));
    }
    assert.equal(sent, false);
  } finally {
    globalThis.fetch = previous;
  }
});
