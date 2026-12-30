import {
  createPublicClient,
  getAddress,
  getContract,
  http,
  keccak256,
  parseAbi,
  parseEventLogs,
  zeroAddress,
  zeroHash,
  type Hex,
  type Address,
} from "viem";
import { bscTestnet } from "viem/chains";
import { poolAbi, factoryAbi, immutableOffsets } from "./abi.ts";
import {
  identify,
  MAX64,
  periodKey,
  requireValid,
  validateTerms,
  type Period,
  type State,
  type Field,
} from "./domain.ts";
export const RPC = "https://bsc-testnet.bnbchain.org";
export const factory = "0x59c92a4f736a858ba80b9ba73982f57ef72904af";
export const token = "0xbD875FBC6048461f703691793049Da082CeF9e78";
export const underlying = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const implementation = "0xc2200ccdb8900a7678f0223528536332c2496795";
const registry = "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43";
export const acl = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36";
export const periods: Period[] = [
  [
    "q4",
    150714995n,
    "0xee5f31a0d890a5ae3e43f89df49eccec8e4f078fbae8e1e7faeca37ce6bfc758",
    "0x06C031918718f65fB561909FD552cFF273c30F15",
  ],
  [
    "donation",
    150720555n,
    "0xf68b9f1249f3ceafb6b9fe4404298b5b2ccc9beccdc6b60abb03dcf6799270c4",
    "0x2d793e57A04378058B4829c20EFC8197cFeb0419",
  ],
  [
    "thin",
    150721496n,
    "0x828a301b2ae75a8c87eb0a1ebe0471b8a094b8d1f90aadaa6d74615222c88aba",
    "0xB51FC65bbF50F6F399eE19d24F2C4A32Bc040162",
  ],
].map(([name, block, tx, pool]) => ({
  supplier: "0x195AD78628caC8a4ca84E715198AAB08Adf0eEC9",
  key: periodKey("RebateSeal 1.5 " + name),
  creation: BigInt(block),
  creationTx: tx as Hex,
  expected: getAddress(String(pool)),
}));
const readOnly = {
  include: [
    "eth_chainId",
    "eth_blockNumber",
    "eth_getBlockByNumber",
    "eth_getBalance",
    "eth_getTransactionByHash",
    "eth_getStorageAt",
    "eth_getCode",
    "eth_call",
    "eth_getTransactionReceipt",
  ],
};
export const client = createPublicClient({
  chain: bscTestnet,
  cacheTime: 0,
  transport: http(RPC, {
    methods: readOnly,
    batch: { batchSize: 8, wait: 8 },
    retryCount: 0,
    timeout: 10000,
    fetchOptions: { cache: "no-store", credentials: "omit" },
  }),
});
export const external = parseAbi([
  "function getConfidentialTokenAddress(address) view returns (bool,address)",
  "function observerCount() view returns (uint256)",
  "function underlying() view returns (address)",
  "function decimals() view returns (uint8)",
  "function rate() view returns (uint256)",
  "function isOperator(address,address) view returns (bool)",
  "function isAllowed(bytes32,address) view returns (bool)",
  "function isAllowedForDecryption(bytes32) view returns (bool)",
]);
export const operatorAbi = parseAbi(["function setOperator(address,uint48)"]);
const pins = [
  [
    factory,
    "0x903b14be481245f9ff7af23eab33b27060b099b7f1e692b6448c4a4623d2a6d0",
  ],
  [
    underlying,
    "0x30c5c5fee30da7c6725cffb2af65daaa880f21c0cb60d62ad7d8e34ad714ae45",
  ],
  [token, "0x4dd1ec8423d73471628d29a7581964d9133e1b2ba7922f242d2a7466fc61af83"],
  [
    implementation,
    "0x6d98842582269352d60edda8eb3537701b4efbbfcbbab4b4081e454d0a1908be",
  ],
] as const;
export function checkPool(code: Hex) {
  requireValid(code.length === 2 + 11922 * 2);
  for (const group of immutableOffsets) {
    let value = "";
    for (const start of group) {
      const offset = start * 2 + 2,
        current = code.slice(offset, offset + 64);
      requireValid(!value || value === current);
      value = current;
      code = code.slice(0, offset) + "0".repeat(64) + code.slice(offset + 64);
    }
  }
  requireValid(
    keccak256(code) ===
      "0xd0426bc83a577f9a4ad0ddcae2d8861cf1a6364acc8aa681c895c175911bb34c",
    "Unexpected pool runtime.",
  );
}
export function checkConfig(slot: Hex | undefined, observers: bigint) {
  requireValid(
    slot === "0x" + "0".repeat(24) + implementation.slice(2),
    "Wrapper implementation has changed.",
  );
  requireValid(
    observers === 0n,
    "An observer is active. Private access blocked.",
  );
}
export async function head() {
  requireValid((await client.getChainId()) === 97, "RPC network mismatch.");
  const latest = await client.getBlockNumber();
  const block = await client.getBlock({ blockNumber: latest - 3n });
  requireValid(
    block.number === latest - 3n &&
      Math.abs(Date.now() / 1000 - Number(block.timestamp)) < 120,
    "Stale block. Check the clock and refresh.",
  );
  return block;
}
export async function lookup(supplier: Address, key: Hex, blockNumber: bigint) {
  return client.readContract({
    abi: factoryAbi,
    address: factory,
    functionName: "pools",
    args: [supplier, key],
    blockNumber,
  });
}
export async function network(blockNumber: bigint) {
  const options = { address: token, abi: external, blockNumber } as const;
  const [slot, observers, [valid, listed], asset, rate, decimals, base] =
    await Promise.all([
      client.getStorageAt({
        address: token,
        slot: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
        blockNumber,
      }),
      client.readContract({ ...options, functionName: "observerCount" }),
      client.readContract({
        ...options,
        address: registry,
        functionName: "getConfidentialTokenAddress",
        args: [underlying],
      }),
      client.readContract({ ...options, functionName: "underlying" }),
      client.readContract({ ...options, functionName: "rate" }),
      client.readContract({ ...options, functionName: "decimals" }),
      client.readContract({
        ...options,
        address: underlying,
        functionName: "decimals",
      }),
      ...pins.map(async ([address, hash]) => {
        const code = await client.getCode({ address, blockNumber });
        requireValid(
          code && keccak256(code) === hash,
          "Contract code mismatch. Access blocked.",
        );
      }),
    ]);
  checkConfig(slot, observers);
  requireValid(
    valid &&
      listed === token &&
      asset === underlying &&
      rate === 1n &&
      decimals === 6 &&
      base === 6,
    "Token configuration mismatch.",
  );
}
async function creation(p: Period, pool: Address) {
  requireValid(p.creationTx, "Missing creation receipt.");
  const receipt = await client.getTransactionReceipt({ hash: p.creationTx });
  const events = parseEventLogs({
    abi: factoryAbi,
    logs: receipt.logs,
    eventName: "Created",
  });
  requireValid(
    receipt.status === "success" &&
      receipt.blockNumber === p.creation &&
      receipt.transactionHash === p.creationTx &&
      events.some(
        (e) =>
          e.address.toLowerCase() === factory &&
          e.args.pool === pool &&
          e.args.supplier === p.supplier &&
          e.args.period === p.key,
      ),
    "Creation receipt could not be verified.",
  );
  return receipt.transactionHash;
}
export async function snapshot(p: Period, account?: Address) {
  const { number: blockNumber, timestamp: time, hash } = await head();
  requireValid(p.creation <= blockNumber);
  const [pool] = await Promise.all([
    lookup(p.supplier, p.key, blockNumber),
    network(blockNumber),
  ]);
  requireValid(
    pool !== zeroAddress,
    "No pool registered for this supplier and period.",
  );
  requireValid(
    !p.expected || pool === p.expected,
    "Unexpected registry address.",
  );
  const options = { abi: poolAbi, address: pool, blockNumber };
  const { read } = getContract({ address: pool, abi: poolAbi, client });
  const roster = (i: bigint) =>
    client.readContract({
      ...options,
      functionName: "distributors",
      args: [i],
    });
  const [
    code,
    tx,
    supplier,
    budget,
    cutoff,
    start,
    end,
    stage,
    origin,
    mask,
    resume,
    wrapper,
    delay,
    withheld,
    funding,
    a,
    b,
    c,
  ] = await Promise.all([
    client.getCode({ address: pool, blockNumber }),
    creation(p, pool),
    read.supplier({ blockNumber }),
    read.budget({ blockNumber }),
    read.cutoff({ blockNumber }),
    read.start({ blockNumber }),
    read.end({ blockNumber }),
    read.stage({ blockNumber }),
    read.returnOrigin({ blockNumber }),
    read.mask({ blockNumber }),
    read.resumeAt({ blockNumber }),
    read.TOKEN({ blockNumber }),
    read.DELAY({ blockNumber }),
    read.WITHHELD({ blockNumber }),
    read.fundedOk({ blockNumber }),
    roster(0n),
    roster(1n),
    roster(2n),
  ]);
  requireValid(code);
  checkPool(code);
  requireValid(
    p.supplier === supplier &&
      wrapper === token &&
      delay === 60n &&
      withheld === MAX64,
  );
  requireValid(
    stage <= 12 && mask <= 7 && (stage < 11 || [4, 5, 10].includes(origin)),
    "Invalid execution stage.",
  );
  const distributors = [a, b, c] as const;
  const role = identify(supplier, distributors, account);
  const fields: State["fields"] = {};
  let reported = false;
  function add(field: Field, h: Hex) {
    if (h !== zeroHash) fields[field] = h;
  }
  // The tuple has no separate cap getter. Project the authorized fields immediately.
  const records = await Promise.all(
    distributors.map(async (d, i) => {
      const r = await client.readContract({
        ...options,
        functionName: "record",
        args: [d],
      });
      if (role === "Supplier")
        add((["ship1", "ship2", "ship3"] as const)[i], r.shipped);
      if (role === "Distributor" && account === d) {
        reported = r.sales !== zeroHash;
        for (const k of [
          "sales",
          "eligible",
          "bps",
          "due",
          "paid",
          "unpaid",
          "paidInFull",
        ] as const)
          add(k, r[k]);
        add("first", r.receipts[0]);
        add("second", r.receipts[1]);
      }
      return { shipped: r.shipped !== zeroHash, cap: r.cap };
    }),
  );
  const caps = [records[0].cap, records[1].cap, records[2].cap] as const;
  const terms = { distributors, caps, budget, cutoff, start, end };
  const sealed = origin === 10;
  const cancelled = origin === 4 || origin === 5;
  requireValid(
    stage === 0 || stage === 2 || records.every((r) => r.shipped),
    "Missing shipment record.",
  );
  requireValid(
    (stage < 6 || cancelled
      ? mask === 0
      : stage === 6 || stage === 8
        ? mask < 7
        : mask === 7) &&
      (stage < 11
        ? origin === ([4, 5, 10].includes(stage) ? stage : 0)
        : cancelled || sealed),
    "Inconsistent slot or origin state.",
  );
  if (role === "Distributor") {
    const slot = distributors.indexOf(account!);
    const first =
      !cancelled && (stage > 6 || (stage === 6 && Boolean(mask & (1 << slot))));
    const second =
      !cancelled && (stage > 8 || (stage === 8 && Boolean(mask & (1 << slot))));
    requireValid(
      ["eligible", "bps", "due", "first", "paid", "unpaid", "paidInFull"].every(
        (k) => Boolean(fields[k as Field]) === first,
      ) && Boolean(fields.second) === second,
      "Incomplete distributor record.",
    );
  }
  validateTerms(terms, supplier, 0n, pool);
  let operator = false;
  if (role === "Supplier") {
    const keys = [
      "depositReceipt",
      "credit",
      "statement",
      "entitlement",
      "unreturned",
    ] as const;
    await Promise.all(
      keys.map(async (k) => add(k, await read[k]({ blockNumber }))),
    );
    if (stage >= 11) {
      add("returned", await read.returned({ blockNumber }));
      for (let i = 0; i < (stage === 12 ? 2 : 1); i++)
        add(
          i ? "secondReturn" : "firstReturn",
          await client.readContract({
            ...options,
            functionName: "returnReceipts",
            args: [BigInt(i)],
          }),
        );
    }
    const deposited = stage !== 0 && stage !== 2;
    requireValid(
      Boolean(fields.depositReceipt) === deposited &&
        Boolean(fields.credit) === deposited &&
        Boolean(fields.statement) === sealed &&
        Boolean(fields.entitlement) === Boolean(origin) &&
        Boolean(fields.unreturned) === Boolean(origin) &&
        Boolean(fields.returned) === stage >= 11 &&
        Boolean(fields.firstReturn) === stage >= 11 &&
        Boolean(fields.secondReturn) === (stage === 12),
      "Incomplete supplier record.",
    );
    if (stage === 0)
      operator = await client.readContract({
        abi: external,
        address: token,
        functionName: "isOperator",
        args: [supplier, pool],
        blockNumber,
      });
  }
  requireValid(
    (await client.getBlock({ blockNumber })).hash === hash,
    "Block changed. Refresh required.",
  );
  return {
    ...p,
    ...terms,
    number: blockNumber,
    time,
    stage,
    origin,
    mask,
    resume,
    pool,
    role,
    account,
    operator,
    reported,
    fields,
    shipped: records.map((r) => r.shipped),
    funding,
    tx,
  } satisfies State & { tx: Hex };
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;
export async function checkAcl(s: State, h: Hex, publicOnly = false) {
  requireValid(h !== zeroHash);
  const options = {
    abi: external,
    address: acl,
    blockNumber: s.number,
  } as const;
  const isPublic = await client.readContract({
    ...options,
    functionName: "isAllowedForDecryption",
    args: [h],
  });
  if (publicOnly) {
    requireValid(h === s.funding && isPublic, "Funding proof unavailable.");
    return;
  }
  requireValid(
    !isPublic && s.account && Object.values(s.fields).includes(h),
    "Unexpected disclosure. Access blocked.",
  );
  const allowed = await Promise.all(
    [s.pool, s.account].map((who) =>
      client.readContract({
        ...options,
        functionName: "isAllowed",
        args: [h, who],
      }),
    ),
  );
  requireValid(
    allowed.every(Boolean),
    "Permission denied for this wallet or pool.",
  );
}
