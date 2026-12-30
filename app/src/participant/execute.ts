// SPDX-License-Identifier: BSD-3-Clause-Clear
import {
  createPublicClient,
  formatEther,
  getAddress,
  http,
  parseAbi,
  toHex,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { bscTestnet } from "viem/chains";
import {
  client,
  head,
  lookup,
  network,
  RPC,
  snapshot,
  token,
  underlying,
} from "../lib/gateway.ts";
import {
  address,
  quantity,
  requireValid as check,
  type Terms,
  type State,
} from "../lib/domain.ts";
import { sameContext } from "../lib/private.ts";
import { encodeStep } from "../lib/preview.ts";
import { discover } from "../lib/monitor.ts";
import { bounded, injected } from "../lib/wallet.ts";
import { input, type Session } from "./crypto.ts";
import {
  assetCall,
  assetStep,
  bid,
  budget,
  independent,
  label,
  maxGas,
  newTrial,
  options,
  trialKey,
  validateTrial,
  type Call,
} from "./plan.ts";

const simulation = createPublicClient({
  chain: bscTestnet,
  cacheTime: 0,
  transport: http(RPC, {
    methods: {
      include: [
        "eth_call",
        "eth_estimateGas",
        "eth_getTransactionCount",
        "eth_gasPrice",
        "eth_chainId",
      ],
    },
    retryCount: 0,
    timeout: 15000,
    fetchOptions: { credentials: "omit", cache: "no-store" },
  }),
});
export async function connect(
  controller: AbortController,
  invalidate: () => void,
): Promise<Session> {
  const p = injected(),
    signal = controller.signal;
  check(
    location.origin === "http://127.0.0.1:4107" &&
      window.top === window &&
      p?.on &&
      p.removeListener,
    "Open the local participant server with an injected test wallet.",
  );
  const chain = async () =>
    check(
      (await bounded(p.request({ method: "eth_chainId" }), 8000)) === "0x61",
      "Switch to BSC Testnet (97) and reconnect.",
    );
  const guard = () => {
    signal.throwIfAborted();
    check(!document.hidden && p === injected(), "Wallet session changed.");
  };
  guard();
  await chain();
  guard();
  const accounts = await bounded(p.request({ method: "eth_requestAccounts" }));
  check(
    accounts.length === 1,
    "Share exactly one fresh test account per profile.",
  );
  const account = independent(address(accounts[0]));
  guard();
  const verify = async () => {
    guard();
    await chain();
    const list = await bounded(p.request({ method: "eth_accounts" }), 8000);
    check(
      list.length === 1 && address(list[0]) === account,
      "Account changed. Reconnect.",
    );
    await chain();
    guard();
  };
  for (const event of [
    "accountsChanged",
    "chainChanged",
    "disconnect",
  ] as const) {
    p.on(event, invalidate);
    signal.addEventListener(
      "abort",
      () => p.removeListener(event, invalidate),
      { once: true },
    );
  }
  await verify();
  return { signal, account, verify, provider: p };
}
const abi = parseAbi([
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function confidentialBalanceOf(address) view returns(bytes32)",
]);
export async function setup(who: Address, code: string) {
  independent(who);
  const key = trialKey(code);
  const { number: blockNumber } = await head();
  await network(blockNumber);
  const base = { abi, address: underlying, blockNumber } as const;
  const [pool, gas, bal, allowance, wrapped] = await Promise.all([
    lookup(who, key, blockNumber),
    client.getBalance({ address: who, blockNumber }),
    client.readContract({ ...base, functionName: "balanceOf", args: [who] }),
    client.readContract({
      ...base,
      functionName: "allowance",
      args: [who, token],
    }),
    client.readContract({
      ...base,
      address: token,
      functionName: "confidentialBalanceOf",
      args: [who],
    }),
  ]);
  check(
    pool === zeroAddress,
    "This code is already in use. Open the period with its creation hash.",
  );
  return {
    op: assetStep(bal, allowance, wrapped !== zeroHash),
    gas: formatEther(gas),
    bal,
    allowance,
  };
}
export async function loadPeriod(hash: string, account: Address, code: string) {
  const p = await discover(hash);
  const s = await snapshot(p, account);
  validateTrial(s, code);
  return s;
}
export type Request = {
  op: string;
  code: string;
  s?: State;
  raw: string;
  roster: readonly [Address, Address, Address];
};
export async function buildCall(
  session: Session,
  req: Request,
): Promise<Call & { terms?: Terms; coverage?: boolean }> {
  const { account, verify } = session,
    { op, code, s, raw, roster } = req;
  independent(account);
  await verify();
  if (!s) {
    check(
      (await setup(account, code)).op === op,
      "Setup changed. Refresh first.",
    );
    if (op === "create")
      return newTrial(account, code, roster, (await head()).timestamp);
    return assetCall(account, op);
  }
  check(s.account === account);
  validateTrial(s, code);
  check(options(s).includes(op), "No action for this role.");
  const proof =
    op.startsWith("recordShipment ") ||
    ["fund", "submitSales", "confirmFunding"].includes(op)
      ? await input(
          session,
          s,
          op,
          op === "fund" ? budget : op === "confirmFunding" ? 0n : quantity(raw),
        )
      : undefined;
  const current = await snapshot(s, account);
  sameContext(s, current);
  check(options(current).includes(op), "The action is no longer available.");
  return { ...encodeStep(current, op, proof), coverage: proof?.ok };
}
export type Envelope = Call & {
  gas: bigint;
  nonce: number;
  account: Address;
  time: bigint;
};
export function verifyMined(
  call: Envelope,
  hash: Hex,
  tx: {
    hash: Hex;
    chainId?: number;
    from: Address;
    to: Address | null;
    input: Hex;
    value: bigint;
    nonce: number;
    gas: bigint;
    gasPrice?: bigint;
    type: string;
    blockHash: Hex | null;
  },
  r: {
    transactionHash: Hex;
    status: string;
    blockHash: Hex;
    gasUsed: bigint;
    effectiveGasPrice: bigint;
  },
  block: { hash: Hex | null; transactions: readonly Hex[]; timestamp: bigint },
) {
  check(
    tx.hash === hash &&
      r.transactionHash === hash &&
      tx.chainId === 97 &&
      tx.to &&
      getAddress(tx.to) === getAddress(call.target) &&
      getAddress(tx.from) === call.account &&
      tx.input === call.data &&
      tx.value === 0n &&
      tx.nonce === call.nonce &&
      tx.type === "legacy" &&
      tx.gas === call.gas &&
      tx.gasPrice === bid &&
      r.effectiveGasPrice === bid &&
      r.gasUsed <= call.gas &&
      r.status === "success" &&
      tx.blockHash === block.hash &&
      r.blockHash === block.hash &&
      block.transactions.includes(hash) &&
      block.timestamp >= call.time &&
      block.timestamp <= call.time + 120n,
    "Receipt mismatch. Keep the hash and stop.",
  );
}
export async function simulate(
  session: Session,
  op: string,
  call: Call,
): Promise<Envelope> {
  const { account, verify } = session;
  const { timestamp: time, number: blockNumber } = await head();
  await network(blockNumber);
  check((await simulation.getChainId()) === 97);
  const [nonce, pending, gasPrice, balance] = await Promise.all([
    simulation.getTransactionCount({ address: account, blockTag: "latest" }),
    simulation.getTransactionCount({ address: account, blockTag: "pending" }),
    simulation.getGasPrice(),
    client.getBalance({ address: account }),
  ]);
  const gas = maxGas[op.split(" ")[0]];
  check(
    gas &&
      balance >= gas * bid &&
      nonce === pending &&
      gasPrice > 0n &&
      gasPrice <= bid,
    "Check test gas, pending activity and network price.",
  );
  const params = {
    account,
    to: call.target,
    data: call.data,
    value: 0n,
    gasPrice: bid,
    gas,
  };
  await simulation.call(params);
  const estimate = await simulation.estimateGas(params);
  check(
    estimate > 0n && estimate * 11n <= gas * 10n,
    "Gas estimate exceeds the trial limit.",
  );
  await verify();
  return { ...call, account, time, gas, nonce };
}
export function envelope(call: Envelope, now = Date.now()) {
  const age = now - Number(call.time) * 1000;
  check(
    age >= 0 && age <= 30000,
    "Simulation expired. Prepare the action again.",
  );
  return {
    from: call.account,
    to: call.target,
    data: call.data,
    value: "0x0",
    chainId: "0x61",
    type: "0x0",
    gas: toHex(call.gas),
    gasPrice: toHex(bid),
    nonce: toHex(call.nonce),
  } as const;
}
export async function send(
  session: Session,
  req: Request,
  call: Envelope,
  status: (msg: string) => void,
) {
  const { op, code, s } = req,
    { account, provider, verify } = session;
  check(account === call.account && independent(account) === account);
  if (s) {
    validateTrial(s, code);
    const current = await snapshot(s, account);
    sameContext(s, current);
    check(options(current).includes(op));
  } else check((await setup(account, code)).op === op);
  check(
    (await simulation.getTransactionCount({
      address: account,
      blockTag: "pending",
    })) === call.nonce,
  );
  await verify();
  const request = envelope(call);
  const key = "rebateseal-trial:" + account;
  check(
    !localStorage.getItem(key),
    "A previous request is unresolved. Reconcile the wallet history before any further action.",
  );
  check(navigator.locks, "Use a browser supporting exclusive Web Locks.");
  return navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
    check(lock && !localStorage.getItem(key), "Account already in use.");
    await verify();
    envelope(call);
    localStorage.setItem(
      key,
      JSON.stringify({ op, nonce: call.nonce, stage: "requested" }),
    );
    status(
      "Confirm " +
        label(op) +
        " in your wallet. Check chain 97, gas, sender and destination.",
    );
    let hash: Hex;
    try {
      hash = await bounded(
        provider.request({ method: "eth_sendTransaction", params: [request] }),
        60000,
      );
    } catch (e) {
      if ((e as { code?: number })?.code === 4001) localStorage.removeItem(key);
      throw e;
    }
    check(/^0x[\da-f]{64}$/i.test(hash) && hash !== zeroHash);
    localStorage.setItem(key, JSON.stringify({ op, nonce: call.nonce, hash }));
    status("Waiting for confirmation · " + hash);
    await verify();
    const receipt = await client.waitForTransactionReceipt({
      hash,
      confirmations: 4,
      timeout: 120000,
      retryCount: 0,
      pollingInterval: 1600,
    });
    const [block, tx] = await Promise.all([
      client.getBlock({ blockNumber: receipt.blockNumber }),
      client.getTransaction({ hash }),
    ]);
    verifyMined(call, hash, tx, receipt, block);
    await verify();
    check(
      localStorage.getItem(key) ===
        JSON.stringify({ op, nonce: call.nonce, hash }),
      "Receipt record changed. Stop and reconcile.",
    );
    localStorage.removeItem(key);
    return hash;
  });
}
