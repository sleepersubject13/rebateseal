import config from "../../deployments/bsc-testnet.json" with { type: "json" };
import receipts from "./app/demo/receipts.json" with { type: "json" };

export const periods = config.periods;
type Period = (typeof periods)[number];
type Entry = (typeof receipts)[number];
const word = (x: string | number) =>
  (typeof x === "number" ? x.toString(16) : x.slice(2).toLowerCase()).padStart(
    64,
    "0",
  );
const encoded = (s: string) =>
  Array.from(new TextEncoder().encode(s), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .padEnd(64, "0");
const same = (a: unknown, b: string) =>
  typeof a === "string" && a.toLowerCase() === b.toLowerCase();
type Read = [
  (
    | "eth_chainId"
    | "eth_blockNumber"
    | "eth_getCode"
    | "eth_getTransactionReceipt"
    | "eth_call"
  ),
  unknown[],
];

function match(ok: unknown) {
  if (!ok) throw Error("Mismatch");
}

// Fixed RPC, fixed calls, no provider discovery. Match response IDs even for reordered batches.
async function rpc(batch: Read[], signal: AbortSignal) {
  const payload = batch.map(([method, params], i) => ({
    id: i + 1,
    jsonrpc: "2.0",
    method,
    params,
  }));
  const response = await fetch(config.rpc, {
    method: "POST",
    body: JSON.stringify(payload),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) throw Error("Unavailable");
  const data = await response.json();
  if (!Array.isArray(data) || data.length !== batch.length)
    throw Error("Unavailable");
  return payload.map(({ id }) => {
    const entry = data.find((e) => e?.id === id);
    if (entry?.jsonrpc !== "2.0" || entry.error || entry.result == null)
      throw Error("Unavailable");
    return entry.result;
  });
}

async function head(signal: AbortSignal) {
  const [chain, block] = await rpc(
    [
      ["eth_chainId", []],
      ["eth_blockNumber", []],
    ],
    signal,
  );
  match(
    chain === "0x61" &&
      typeof block === "string" &&
      /^0x[1-9a-f][0-9a-f]*$/i.test(block),
  );
  return block as string;
}
function call(to: string, data: string, block: string): Read {
  return ["eth_call", [{ to, data: "0x" + data }, block]];
}
function assertWord(v: unknown): asserts v is string {
  match(typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v));
}

export async function snapshot(p: Period, signal: AbortSignal) {
  const block = await head(signal);
  const [mapping, stage, from, token, budget, shipment] = await rpc(
    [
      call(
        config.factory,
        "115b0f62" + word(config.actors.Supplier) + encoded(p.key),
        block,
      ),
      ...[
        "c040e6b8",
        "216a5757",
        "82bfefc8",
        "ed01bf29",
        "3465d6d5" + word(config.actors.A),
      ].map((data) => call(p.pool, data, block)),
    ],
    signal,
  );
  match(
    mapping === "0x" + word(p.pool) &&
      stage === "0x" + word(12) &&
      from === "0x" + word(p.returnOrigin === "Sealed" ? 10 : 4) &&
      token === "0x" + word(config.wrapper) &&
      budget === "0x" + word(p.budgetMicro),
  );
  // RecoveryPool.record(A) returns the public cap followed by the supplier's clamped shipment handle.
  match(
    typeof shipment === "string" &&
      /^0x[0-9a-f]{704}$/i.test(shipment) &&
      shipment.slice(2, 66) === word(p.caps[0]),
  );
  const h = shipment.slice(66, 130);
  match(h !== word(0));
  const readers = [
    p.pool,
    config.actors.Supplier,
    config.actors.A,
    config.actors.B,
    config.actors.C,
  ];
  const flags = await rpc(
    [
      call(config.acl, "c0d02943" + h, block),
      ...readers.map((a) => call(config.acl, "82027b6d" + h + word(a), block)),
    ],
    signal,
  );
  match(flags.every((v, i) => v === "0x" + word([0, 1, 1, 0, 0, 0][i])));
  return { block: Number(BigInt(block)), tag: block };
}

export function destination(row: Entry) {
  switch (row.operation) {
    case "mint":
    case "approve":
      return config.underlying;
    case "wrap":
    case "setOperator":
    case "confidentialTransfer":
      return config.wrapper;
    case "create":
    case "deploy":
      return config.factory;
    default:
      return periods.find((p) => p.first <= row.seq && row.seq <= p.last)!.pool;
  }
}

export async function checkReceipts(
  rows: Entry[],
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const latest = await head(signal);
  for (let i = 0; i < rows.length; i += 6) {
    const chunk = rows.slice(i, i + 6);
    const values = await rpc(
      chunk.map((row) => ["eth_getTransactionReceipt", [row.hash]]),
      signal,
    );
    values.forEach((r, j) => {
      const row = chunk[j],
        k = row.seq - 1;
      const role = config.senderRole[k] as keyof typeof config.actors;
      match(
        BigInt(latest) >= BigInt(row.block) &&
          same(r.transactionHash, row.hash) &&
          r.status === "0x1" &&
          r.blockNumber === "0x" + row.block.toString(16) &&
          same(r.from, config.actors[role]) &&
          same(
            row.operation === "deploy" ? r.contractAddress : r.to,
            destination(row),
          ) &&
          r.gasUsed === "0x" + config.gasUsed[k].toString(16) &&
          r.effectiveGasPrice === "0x" + config.gasPriceWei.toString(16),
      );
      if (row.operation === "create") {
        const p = periods.find((x) => x.first === row.seq)!;
        match(
          Array.isArray(r.logs) &&
            r.logs.some(
              (l: { address: string; data: string; topics: string[] }) =>
                same(l.address, config.factory) &&
                same(l.data, "0x" + word(p.pool)) &&
                same(l.topics?.[1], "0x" + word(config.actors.Supplier)) &&
                same(l.topics?.[2], "0x" + encoded(p.key)),
            ),
        );
      }
    });
    progress(i + chunk.length);
  }
  return rows.length;
}

// Extra CLI checks compare bytecode, including the actual immutable values at every compiler offset.
export async function runtime(p: Period, block: string, signal: AbortSignal) {
  const [factory, raw] = await rpc(
    [
      ["eth_getCode", [config.factory, block]],
      ["eth_getCode", [p.pool, block]],
    ],
    signal,
  );
  let code = raw;
  const immutable = [
    config.actors.Supplier,
    p.budgetMicro,
    p.cutoff,
    p.start,
    p.end,
  ];
  for (const [i, group] of config.immutableOffsets.entries())
    for (const offset of group) {
      const pos = 2 + offset * 2;
      const actual = "0x" + code.slice(pos, pos + 64);
      assertWord(actual);
      match(actual === "0x" + word(immutable[i]));
      code = code.slice(0, pos) + word(0) + code.slice(pos + 64);
    }
  async function sha(s: string) {
    match(/^0x([0-9a-f]{2})+$/i.test(s));
    const bytes = Uint8Array.from(s.slice(2).match(/../g)!, (x) =>
      parseInt(x, 16),
    );
    return Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
  }
  match(
    (await sha(factory)) === config.RecoveryFactoryRuntimeSha256 &&
      (await sha(code)) === config.RecoveryPoolRuntimeSha256,
  );
}
