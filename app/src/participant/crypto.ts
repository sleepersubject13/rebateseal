// SPDX-License-Identifier: BSD-3-Clause-Clear
import { MemoryStorage, ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet as zama } from "@zama-fhe/sdk/chains";
import {
  createWalletClient,
  custom,
  type EIP1193Provider,
  type Address,
} from "viem";
import { bscTestnet } from "viem/chains";
import { client, RPC } from "../lib/gateway.ts";
import { requireValid as check, type State } from "../lib/domain.ts";
import type { Provider as Injected } from "../lib/wallet.ts";
import { gate } from "./metadata.mjs";
import { checkAcl, snapshot } from "../lib/gateway.ts";
import { decode, handles, sameContext } from "../lib/private.ts";
import { inspectPermit, verifyResponse } from "./permit.ts";
import { parseAbi, toHex, encodeAbiParameters, type Hex } from "viem";
import type { Proof } from "../lib/preview.ts";
import { encryptBound } from "../lib/encryption.mts";

// The SDK may verify the same public materials during initialization and
// encryption. Share byte-identical read results inside ONE cold operation.
// The external gate still validates each distinct request and rejects replay.
export function singleSnapshot(
  rpc: (q: unknown) => Promise<string>,
  active: () => void,
) {
  const results = new Map<string, Promise<string>>();
  const started = performance.now();
  let stopped = false;
  return async (q: unknown) => {
    try {
      active();
      check(
        !stopped && performance.now() - started < 150000,
        "Expired metadata snapshot",
      );
      const k = JSON.stringify(q);
      if (!results.has(k)) {
        check(results.size < 6, "Unexpected metadata request");
        results.set(k, rpc(q));
      }
      const result = await results.get(k)!;
      active();
      check(!stopped && performance.now() - started < 150000);
      return result;
    } catch (e) {
      stopped = true;
      throw e;
    }
  };
}
// Only the explicit wallet adapter can request a prompt. The SDK can read
// connector identity but cannot initiate an implicit permit or transaction.
export function openSdk(
  account: Address,
  provider: Pick<Injected, "request">,
  active: () => void,
  metadata: (query: unknown) => Promise<string>,
) {
  active();
  const aux = zama.keyVerification!.chain;
  check(
    aux.id === 11155111 &&
      aux.network === "https://ethereum-sepolia-rpc.publicnode.com" &&
      aux.keyVerification.contract.toLowerCase() ===
        "0x77389113d7000ecbcfc2bded57202f5f46109934",
  );
  const chain = {
    ...zama,
    network: RPC,
    keyVerification: {
      chain: {
        ...aux,
        network: {
          request: singleSnapshot(metadata, active),
          on() {
            throw Error("No metadata subscription");
          },
          removeListener() {},
        } as EIP1193Provider,
      },
    },
  };
  const walletClient = createWalletClient({
    chain: bscTestnet,
    account,
    transport: custom(
      {
        request: async ({ method }) => {
          active();
          check(
            method === "eth_accounts" || method === "eth_chainId",
            "Implicit SDK prompt blocked",
          );
          const response = await provider.request({ method });
          active();
          return response;
        },
      },
      { retryCount: 0 },
    ),
  });
  return new ZamaSDK(
    createConfig({
      chains: [chain],
      publicClient: client,
      walletClient,
      permitTTL: 1,
      transportKeyPairTTL: 86400,
      telemetry: "off",
      storage: new MemoryStorage(),
      permitStorage: new MemoryStorage(),
      relayers: { 97: web({ offloadEncrypt: false }) },
    }),
  );
}

export type Session = {
  account: Address;
  provider: Injected;
  signal: AbortSignal;
  verify: () => Promise<void>;
};
async function useSdk<T>(session: Session, fn: (sdk: ZamaSDK) => Promise<T>) {
  const { signal, account, provider, verify } = session;
  await verify();
  const sdk = openSdk(
    account,
    provider,
    () => signal.throwIfAborted(),
    gate().rpc,
  );
  const stop = () => sdk.terminate();
  signal.addEventListener("abort", stop, { once: true });
  try {
    await verify();
    const result = await fn(sdk);
    await verify();
    return result;
  } finally {
    signal.removeEventListener("abort", stop);
    sdk.terminate();
  }
}
export async function input(
  session: Session,
  s: State,
  op: string,
  value: bigint,
): Promise<Proof> {
  return useSdk(session, async (sdk) => {
    if (op === "confirmFunding") {
      await checkAcl(s, s.funding, true);
      const r = await sdk.decryption.decryptPublicValues([s.funding], {
        signal: session.signal,
        proof: true,
        timeout: 45000,
      });
      const raw = r.clearValues[s.funding],
        ok = [true, 1, 1n, "1"].includes(raw as bigint);
      check(
        Object.keys(r.clearValues).length === 1 &&
          (ok || [false, 0, 0n, "0"].includes(raw as bigint)) &&
          r.abiEncodedClearValues ===
            encodeAbiParameters([{ type: "bool" }], [ok]),
        "Unexpected public proof.",
      );
      return { handle: s.funding, proof: r.decryptionProof, ok };
    }
    const r = await encryptBound(
      sdk,
      {
        chainId: 97,
        pool: s.pool,
        sender: session.account,
        type: op === "fund" ? "euint64" : "euint32",
        value,
      },
      session.verify,
      session.signal,
    );
    return { handle: r.encryptedValues[0], proof: r.inputProof };
  });
}
export async function privateRead(session: Session, s: State) {
  const { account, verify, signal } = session;
  check(
    s.stage === 12 && account === s.account && s.role !== "Public",
    "Finish the period first.",
  );
  const rows = handles(s),
    unique = [...new Set(rows.map((r) => r.h))];
  async function fresh() {
    await verify();
    const next = await snapshot(s, account);
    sameContext(s, next);
    for (const h of unique) await checkAcl(next, h);
    await verify();
  }
  return useSdk(session, async (sdk) => {
    await fresh();
    const context = toHex(
      await client.readContract({
        address: zama.kmsContractAddress,
        abi: parseAbi([
          "function getCurrentKmsContextId() view returns (uint256)",
        ]),
        functionName: "getCurrentKmsContextId",
      }),
      { size: 32 },
    );
    const prepared = await sdk.offline.preparePermit({
      contracts: [s.pool],
      signer: account,
      durationDays: 1,
    });
    const scope = {
      pool: s.pool,
      account,
      context,
      publicKey: prepared.eip712.message.publicKey as Hex,
    };
    const { digest } = inspectPermit(prepared, scope);
    await verify();
    const signature = await session.provider.request({
      method: "eth_signTypedData_v4",
      params: [account, JSON.stringify(prepared.eip712)],
    });
    await verifyResponse(prepared, digest, signature, scope, verify);
    await fresh();
    await sdk.permits.registerPermit(prepared, signature);
    check(await sdk.permits.hasPermit([s.pool]));
    const plain = await sdk.decryption.decryptValues(
      unique.map((encryptedValue) => ({
        encryptedValue,
        contractAddress: s.pool,
      })),
      { signal, timeout: 45000 },
    );
    await fresh();
    return decode(s, plain);
  });
}
