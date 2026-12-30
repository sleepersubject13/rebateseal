import assert from "node:assert/strict";
import { test } from "node:test";
import { encryptBound } from "../src/lib/encryption.mts";
import { periods } from "../src/lib/gateway.ts";
import { zeroHash } from "viem";
const scope = {
  chainId: 97,
  sender: periods[0].supplier,
  pool: periods[0].expected!,
  value: 1000n,
  type: "euint32",
} as const;
test("isolated SDK adapter binds sender, contract and FHE type", async () => {
  for (const type of ["euint32", "euint64"] as const) {
    const ac = new AbortController();
    let guards = 0;
    const sdk = {
      async encrypt(q, o) {
        assert.equal(guards, 1);
        assert.equal(o.signal, ac.signal);
        assert.deepEqual(q, {
          userAddress: scope.sender,
          contractAddress: scope.pool,
          values: [{ type, value: 1000n }],
        });
        return {
          inputProof: "0x1234",
          encryptedValues: [periods[0].creationTx],
        };
      },
    };
    const r = await encryptBound(
      sdk,
      { ...scope, type },
      async () => {
        guards++;
      },
      ac.signal,
    );
    assert.equal(r.inputProof, "0x1234");
    assert.equal(guards, 2);
  }
});
test("reject scope drift, overflow, aborted sessions and malformed responses", async () => {
  const ac = new AbortController();
  let calls = 0;
  const sdk = {
    async encrypt() {
      calls++;
      return { encryptedValues: [zeroHash], inputProof: "0x11" };
    },
  };
  const guard = async () => {};
  for (const change of [
    { chainId: 1 },
    { pool: scope.sender },
    { value: 2n ** 32n },
    { type: "euint64", value: 2n ** 64n },
    { value: -1n },
  ])
    await assert.rejects(
      encryptBound(sdk, { ...scope, ...change }, guard, ac.signal),
    );
  assert.equal(calls, 0);
  await assert.rejects(
    encryptBound(sdk, scope, guard, ac.signal),
    /Invalid input proof/,
  );
  ac.abort();
  await assert.rejects(encryptBound(sdk, scope, guard, ac.signal));
  assert.equal(calls, 1);
});
