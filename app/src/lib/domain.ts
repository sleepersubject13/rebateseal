import { getAddress, isAddress, stringToHex, zeroAddress, zeroHash, type Address, type Hex } from "viem";
export const stages = [
  "Setup",
  "Pending",
  "ExpiredEmpty",
  "Funded",
  "CancelledFailed",
  "CancelledExpired",
  "Pass1",
  "RetryWait",
  "Pass2",
  "Ready",
  "Sealed",
  "ReturnWait",
  "AttemptsEnded",
] as const;
// Display copy is separate from the ABI enum used for transition guards.
const stageNames: Record<(typeof stages)[number], string> = {
  Setup: "Preparing the period",
  Pending: "Awaiting funding verification",
  ExpiredEmpty: "Expired without funding",
  Funded: "Funding verified",
  CancelledFailed: "Cancelled after funding failed",
  CancelledExpired: "Cancelled after the proof deadline",
  Pass1: "First payment round",
  RetryWait: "Waiting for the second payment round",
  Pass2: "Second payment round",
  Ready: "Ready for the statement decision",
  Sealed: "Statement decision finalized",
  ReturnWait: "Waiting for the final return attempt",
  AttemptsEnded: "Return attempts complete",
};
export function stageLabel(stage: number) {
  return stageNames[stages[stage]] ?? "Unknown contract state";
}
export type Role = "Supplier" | "Distributor" | "Public";
export const MAX64 = (1n << 64n) - 1n;
export const MAX32 = (1n << 32n) - 1n;
export type Terms = {
  budget: bigint;
  cutoff: bigint;
  start: bigint;
  end: bigint;
  distributors: readonly [Address, Address, Address];
  caps: readonly [number, number, number];
};
export type Period = {
  supplier: Address;
  key: Hex;
  creation: bigint;
  creationTx?: Hex;
  expected?: Address;
};
export type State = Terms &
  Period & {
    pool: Address;
    number: bigint;
    time: bigint;
    stage: number;
    origin: number;
    resume: bigint;
    mask: number;
    shipped: boolean[];
    reported: boolean;
    operator: boolean;
    role: Role;
    account?: Address;
    fields: Partial<Record<Field, Hex>>;
    funding: Hex;
  };
export const labels = {
  ship1: "Shipment 1",
  ship2: "Shipment 2",
  ship3: "Shipment 3",
  depositReceipt: "Deposit receipt",
  credit: "Validated credit",
  statement: "Final paid statement",
  entitlement: "Recovery entitlement",
  firstReturn: "First return receipt",
  secondReturn: "Second return receipt",
  returned: "Validated returns",
  unreturned: "Unreturned entitlement",
  sales: "My sales",
  eligible: "Eligible units",
  bps: "Rebate rate",
  due: "Obligation",
  first: "First receipt",
  second: "Second receipt",
  paid: "Validated payments",
  unpaid: "Outstanding",
  paidInFull: "Positive debt paid in full",
};
export type Field = keyof typeof labels;
export type Values = Partial<Record<Field, bigint>>;
export const personal: Field[] = [
  "sales",
  "eligible",
  "bps",
  "due",
  "first",
  "second",
  "paid",
  "unpaid",
  "paidInFull",
];
export const supplierFields = (Object.keys(labels) as Field[]).filter((k) => !personal.includes(k));
export function requireValid(
  condition: unknown,
  message = "Unexpected contract data. Access blocked.",
): asserts condition {
  if (!condition) throw new ReviewError(message);
}
export class ReviewError extends Error {}
export function message(error: unknown) {
  if (error instanceof ReviewError) return error.message;
  if ((error as { code?: number })?.code === 4001) return "Wallet request declined.";
  return "Request unavailable. Check your connection and refresh.";
}
export function address(input: string) {
  requireValid(isAddress(input) && input !== zeroAddress, "Enter a valid nonzero address.");
  return getAddress(input);
}
export function periodKey(raw: string) {
  if (/^0x[\da-fA-F]{64}$/.test(raw) && raw !== zeroHash) return raw.toLowerCase() as Hex;
  requireValid(
    raw.trim() === raw &&
      raw.length > 0 &&
      !raw.includes("\0") &&
      new TextEncoder().encode(raw).length <= 32,
    "Use 1–32 bytes of text or a bytes32 key.",
  );
  return stringToHex(raw, { size: 32 });
}
export function quantity(raw: string, money = false) {
  requireValid(
    raw.length <= 22 && (money ? /^\d+(\.\d{1,6})?$/ : /^\d+$/).test(raw),
    money ? "Use up to six decimal places." : "Enter whole units.",
  );
  const [whole, decimal = ""] = raw.split(".");
  const n = money ? BigInt(whole + decimal.padEnd(6, "0")) : BigInt(whole);
  requireValid(n <= (money ? MAX64 : MAX32), "Amount outside the contract range.");
  return n;
}
export function amount(n: bigint) {
  const decimal = (n % 1000000n).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return (n / 1000000n).toLocaleString("en-US") + "." + decimal;
}
export function display(field: Field, n: bigint) {
  if (field === "statement" && n === MAX64) return "Withheld";
  if (field === "bps") return String(Number(n) / 100) + "%";
  if (field === "paidInFull") return n === 1n ? "Yes" : "No";
  if (["sales", "eligible", "ship1", "ship2", "ship3"].includes(field))
    return n.toLocaleString("en-US") + " units";
  return amount(n);
}
export function liability(caps: readonly number[]) {
  return caps.reduce((s, c) => s + BigInt(c) * 400000n, 0n);
}
export function validateTerms(t: Terms, supplier: Address, now: bigint, pool?: Address) {
  requireValid(
    t.cutoff > now && t.cutoff < t.start && t.start < t.end && t.end <= MAX64,
    "Order future deadlines as funding, opening, then closing.",
  );
  const addresses = [supplier, ...t.distributors, ...(pool ? [pool] : [])].map(address);
  requireValid(new Set(addresses).size === addresses.length, "Each participant must be distinct.");
  requireValid(
    t.caps.every((n) => Number.isInteger(n) && n > 0 && BigInt(n) <= MAX32),
    "Each cap must be a positive uint32.",
  );
  requireValid(
    t.budget >= liability(t.caps) && t.budget <= MAX64,
    "Budget must cover the maximum rebate liability.",
  );
}
export function identify(supplier: Address, distributors: readonly Address[], account?: Address): Role {
  return account === supplier
    ? "Supplier"
    : account && distributors.includes(account)
      ? "Distributor"
      : "Public";
}
export function available(s: State): string[] {
  const supplier = s.role === "Supplier";
  switch (stages[s.stage]) {
    case "Setup":
      if (s.time >= s.cutoff) return ["expire"];
      if (!supplier) return [];
      if (!s.shipped.every(Boolean))
        return s.shipped.flatMap((done, i) => (done ? [] : ["recordShipment " + i]));
      return [s.operator ? "fund" : "setOperator"];
    case "Pending":
      return [s.time >= s.start ? "expire" : "confirmFunding"];
    case "Funded":
      return s.time >= s.end
        ? ["close"]
        : s.role === "Distributor" && s.time >= s.start && !s.reported && s.shipped.every(Boolean)
          ? ["submitSales"]
          : [];
    case "Pass1":
    case "Pass2":
      return [0, 1, 2].flatMap((i) => (s.mask & (1 << i) ? [] : [`pay ${s.stage === 6 ? 1 : 2} ${i}`]));
    case "RetryWait":
      return s.time >= s.resume ? ["startRetry"] : [];
    case "Ready":
      return ["seal"];
    case "CancelledFailed":
    case "CancelledExpired":
    case "Sealed":
      return ["attemptReturn 1"];
    case "ReturnWait":
      return s.time >= s.resume ? ["attemptReturn 2"] : [];
    default:
      return [];
  }
}
export const description = [
  "Record all three shipments, then approve the pool and fund once before cutoff.",
  "Confirm the public funding proof before opening. After that deadline anyone can expire funding.",
  "Expired without funding. No statement or recovery.",
  "One report per distributor while the window is open. Anyone can close at the deadline.",
  "Funding failed. Claims never opened. Only validated credit is eligible for return.",
  "Proof expired. Claims never opened. Only validated credit is eligible for return.",
  "Calculate each obligation once and attempt every slot, even if nothing is due.",
  "Wait 60 seconds before opening the second payment pass.",
  "Retry residual obligations once, including zero amounts.",
  "Both payment passes ended. Seal to apply the disclosure and recovery checks.",
  "Statement decision frozen. Recovery can go only to the original supplier.",
  "First return attempted. Wait 60 seconds for the final attempt.",
  "Both return attempts ran. Check private receipts to confirm payments and any funds returned.",
];
export function obligation(v: Values) {
  const { due, paid, unpaid, paidInFull, first, second } = v;
  if (due === undefined) return "Not calculated";
  if (
    paid === undefined ||
    unpaid === undefined ||
    first === undefined ||
    paid + unpaid !== due ||
    paid !== first + (second ?? 0n) ||
    paidInFull !== BigInt(due > 0n && unpaid === 0n)
  )
    return "Inconsistent receipts · verify privately";
  if (!due) return "No rebate due";
  if (!unpaid) return "Paid in full";
  return (paid ? "Partly paid" : "Unpaid") + (second !== undefined ? " · no attempts left" : "");
}
export function recovery(v: Values, stage: number) {
  const { credit, entitlement, statement, returned, unreturned, firstReturn, secondReturn } = v;
  if (entitlement === undefined) return "Not frozen";
  const actual = returned ?? 0n;
  const held = statement === MAX64;
  if (
    credit === undefined ||
    credit !== v.depositReceipt ||
    entitlement + (held ? 0n : (statement ?? 0n)) !== (held ? 0n : credit) ||
    unreturned === undefined ||
    actual + unreturned !== entitlement ||
    actual !== (firstReturn ?? 0n) + (secondReturn ?? 0n) ||
    (stage >= 11 && (firstReturn === undefined || returned === undefined)) ||
    (stage === 12 && secondReturn === undefined)
  )
    return "Inconsistent receipts · verify privately";
  if (held) return "Statement withheld · recovery blocked";
  if (!entitlement) return "No recovery entitlement";
  if (stage < 11) return "Awaiting return";
  if (!unreturned) return "Entitlement returned";
  if (stage === 12) return "Unreturned · no attempts left";
  return actual ? "Partly returned" : "No funds returned yet";
}
