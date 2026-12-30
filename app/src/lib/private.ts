import { zeroHash, type Hex } from "viem";
import {
  MAX32,
  MAX64,
  personal,
  identify,
  requireValid,
  supplierFields,
  type Field,
  type State,
  type Values,
} from "./domain.ts";
export function handles(s: State) {
  requireValid(
    s.account && s.role !== "Public" && s.role === identify(s.supplier, s.distributors, s.account),
    "No private permissions.",
  );
  const policy = s.role === "Supplier" ? supplierFields : personal;
  const entries = policy.flatMap((field) => (s.fields[field] ? [{ field, h: s.fields[field]! }] : []));
  requireValid(
    entries.length > 0 &&
      entries.length === Object.keys(s.fields).length &&
      entries.every((r) => r.h !== zeroHash),
    "Private fields unavailable.",
  );
  return entries;
}
export function decode(s: State, raw: Record<Hex, unknown>): Values {
  const out: Values = {};
  const expected = handles(s);
  requireValid(
    Object.keys(raw).length === new Set(expected.map((e) => e.h)).size,
    "Unexpected private result.",
  );
  for (const { field, h } of expected) {
    requireValid(Object.hasOwn(raw, h), "Missing private result.");
    const value = raw[h];
    requireValid(
      typeof value === "bigint" ||
        (field === "paidInFull" && typeof value === "boolean") ||
        (typeof value === "number" && Number.isSafeInteger(value)),
      "Missing or invalid private result.",
    );
    const n = BigInt(value);
    const max = ["ship1", "ship2", "ship3", "sales", "eligible"].includes(field)
      ? MAX32
      : field === "paidInFull"
        ? 1n
        : MAX64;
    requireValid(
      n >= 0 && n <= max && (field !== "bps" || [0n, 200n, 400n].includes(n)),
      "Invalid result range.",
    );
    out[field as Field] = n;
  }
  return out;
}
export function sameContext(a: State, b: State) {
  requireValid(
    a.number <= b.number &&
      a.time <= b.time &&
      a.creation === b.creation &&
      a.creationTx === b.creationTx &&
      a.supplier === b.supplier &&
      a.distributors.every((d, i) => d === b.distributors[i]) &&
      a.origin === b.origin &&
      a.reported === b.reported &&
      a.account === b.account &&
      a.role === b.role &&
      a.pool === b.pool &&
      a.key === b.key &&
      a.stage === b.stage &&
      a.mask === b.mask &&
      a.operator === b.operator &&
      a.funding === b.funding &&
      Object.keys(a.fields).length === Object.keys(b.fields).length &&
      Object.entries(a.fields).every(([k, h]) => b.fields[k as Field] === h),
    "Period changed. Refresh before continuing.",
  );
}
