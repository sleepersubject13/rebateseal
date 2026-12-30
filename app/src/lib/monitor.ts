import {
  getAddress,
  parseAbi,
  parseEventLogs,
  zeroHash,
  formatEther,
  TransactionReceiptNotFoundError,
  TransactionNotFoundError,
  type Hex,
  type Address,
} from "viem";
import {
  client,
  token,
  underlying,
  factory,
  head,
  type Snapshot,
} from "./gateway.ts";
import { factoryAbi, poolAbi } from "./abi.ts";
import { amount, requireValid, stageLabel, type Period } from "./domain.ts";
const asset = parseAbi([
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
]);
export async function balances(account: Address, blockNumber: bigint) {
  const options = { address: underlying, abi: asset, blockNumber } as const;
  const [gas, balance, allowance] = await Promise.all([
    client.getBalance({ address: account, blockNumber }),
    client.readContract({
      ...options,
      functionName: "balanceOf",
      args: [account],
    }),
    client.readContract({
      ...options,
      functionName: "allowance",
      args: [account, token],
    }),
  ]);
  return {
    gas: formatEther(gas),
    balance: amount(balance),
    allowance: amount(allowance),
  };
}
export function asHash(raw: string) {
  requireValid(
    /^0x[0-9a-f]{64}$/i.test(raw) && raw.toLowerCase() !== zeroHash,
    "Enter a 32-byte transaction hash including 0x.",
  );
  return raw.toLowerCase() as Hex;
}
export async function discover(raw: string): Promise<Period> {
  const hash = asHash(raw),
    height = await head();
  const r = await client.getTransactionReceipt({ hash });
  requireValid(
    r.transactionHash === hash &&
      r.status === "success" &&
      r.to?.toLowerCase() === factory &&
      r.blockNumber <= height.number,
    "Use a successful factory transaction with at least three later blocks.",
  );
  const events = parseEventLogs({
    abi: factoryAbi,
    logs: r.logs,
    eventName: "Created",
  }).filter((e) => e.address.toLowerCase() === factory);
  requireValid(
    events.length === 1,
    "This receipt must contain one pool creation.",
  );
  const { supplier, period, pool } = events[0].args;
  return {
    supplier,
    key: period,
    creationTx: hash,
    creation: r.blockNumber,
    expected: pool,
  };
}
export function describeReceipt(status: string, block: bigint, tip: bigint) {
  requireValid(
    (status === "reverted" || status === "success") && tip >= block,
    "Inconsistent receipt. Refresh to check again.",
  );
  const depth = tip - block + 1n;
  return (
    (status === "reverted"
      ? "Reverted"
      : depth < 3n
        ? "Included"
        : "Confirmed") +
    " · Block " +
    block +
    " · " +
    depth.toLocaleString("en-US") +
    " confirmation" +
    (depth === 1n ? "" : "s")
  );
}
export async function inspectTransaction(raw: string, s: Snapshot) {
  const hash = asHash(raw);
  requireValid((await client.getChainId()) === 97, "RPC network mismatch.");
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash });
  } catch (e) {
    if (!(e instanceof TransactionReceiptNotFoundError)) throw e;
    try {
      const tx = await client.getTransaction({ hash });
      requireValid(
        tx.hash === hash && tx.to?.toLowerCase() === s.pool.toLowerCase(),
        "Transaction belongs to another contract.",
      );
      return tx.blockNumber === null
        ? "Pending · No mined receipt yet. Check again before taking any action."
        : "Receipt pending. Recheck this hash.";
    } catch (err) {
      if (err instanceof TransactionNotFoundError)
        return "Unknown hash on chain 97. Check the hash or try again later.";
      throw err;
    }
  }
  const r = receipt;
  requireValid(
    r.transactionHash === hash &&
      r.to &&
      (getAddress(r.to) === s.pool ||
        (hash === s.tx && r.to.toLowerCase() === factory)),
    "Use the selected pool’s creation hash or a call directly to this pool.",
  );
  const [block, tip] = await Promise.all([
    client.getBlock({ blockNumber: r.blockNumber }),
    client.getBlockNumber(),
  ]);
  requireValid(
    block.hash === r.blockHash && block.transactions.includes(hash),
    "Block changed. Recheck before relying on this receipt.",
  );
  const events = parseEventLogs({ abi: poolAbi, logs: r.logs })
    .filter((e) => getAddress(e.address) === s.pool)
    .map((e) =>
      e.eventName === "Advanced"
        ? stageLabel(e.args.stage)
        : "Pass " + e.args.pass + " · Slot " + (e.args.slot + 1) + " attempted",
    );
  return (
    describeReceipt(r.status, r.blockNumber, tip) +
    " · " +
    r.gasUsed.toLocaleString("en-US") +
    " gas" +
    (events.length ? " · " + events.join(", ") : "")
  );
}
