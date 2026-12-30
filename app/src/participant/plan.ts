// SPDX-License-Identifier: BSD-3-Clause-Clear
import {
  encodeFunctionData,
  getAddress,
  keccak256,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { wrapContract } from "@zama-fhe/sdk";
import { factoryAbi } from "../lib/abi.ts";
import { factory, token, underlying } from "../lib/gateway.ts";
import {
  available,
  periodKey,
  requireValid as check,
  validateTerms,
  type State,
  type Terms,
} from "../lib/domain.ts";
import { reserved } from "./reserved.ts";
export const budget = 1_400_000_000n;
export const caps = [1500, 1000, 1000] as const;
const abi = parseAbi([
  "function mint(address,uint256)",
  "function approve(address,uint256)",
]);
export function trialKey(code: string) {
  check(/^[A-Za-z0-9]{8,16}$/.test(code), "Use 8 to 16 letters or digits.");
  return periodKey("Trial/" + code);
}
export function independent(a: Address) {
  check(
    a !== zeroAddress && !reserved.has(keccak256(a)),
    "Use a separate test account. Project demonstration accounts are excluded.",
  );
  return getAddress(a);
}
export function newTrial(
  account: Address,
  code: string,
  distributors: Terms["distributors"],
  time: bigint,
) {
  const key = trialKey(code),
    terms: Terms = {
      budget,
      caps,
      distributors,
      cutoff: time + 1800n,
      start: time + 2100n,
      end: time + 3900n,
    };
  validateTerms(terms, account, time);
  [account, ...distributors].forEach(independent);
  return {
    terms,
    key,
    target: factory as Address,
    data: encodeFunctionData({
      abi: factoryAbi,
      functionName: "create",
      args: [key, terms],
    }),
  };
}
export function validateTrial(s: State, code: string) {
  check(
    s.account &&
      s.role !== "Public" &&
      s.key === trialKey(code) &&
      s.budget === budget &&
      caps.every((v, i) => s.caps[i] === v) &&
      s.start - s.cutoff === 300n &&
      s.end - s.start === 1800n,
    "Only a participant in this trial can open it.",
  );
  [s.supplier, ...s.distributors, s.account].forEach(independent);
  check(
    s.role === "Supplier"
      ? s.supplier === s.account
      : s.distributors.includes(s.account),
  );
}
export function options(s: State) {
  return available(s).filter((a) =>
    s.role === "Supplier"
      ? a !== "submitSales"
      : s.role === "Distributor" && a === "submitSales",
  );
}
export const names: Record<string, string> = {
  mint: "Mint 1,400 USDCMock",
  approve: "Approve 1,400 for the wrapper",
  wrap: "Wrap 1,400 for this account",
  create: "Create trial pool",
  setOperator: "Allow this pool until cutoff",
  fund: "Deposit 1,400 cUSDCMock",
  confirmFunding: "Verify funding proof",
  expire: "Expire failed setup",
  submitSales: "Encrypt and report my sales",
  close: "Close reporting",
  startRetry: "Open second pass",
  seal: "Apply disclosure rule",
};
export function label(op: string) {
  const [action, i, j] = op.split(" ");
  if (action === "pay")
    return "Pass " + i + " · Pay distributor " + "ABC"[Number(j)];
  if (action === "recordShipment")
    return "Record shipment to " + "ABC"[Number(i)];
  if (action === "attemptReturn") return "Attempt supplier return " + i;
  return names[op];
}
export type Call = { target: Address; data: Hex };
export function assetCall(who: Address, op: string): Call {
  independent(who);
  if (op === "wrap")
    return {
      target: token,
      data: encodeFunctionData(wrapContract(token, who, budget)),
    };
  check(op === "mint" || op === "approve");
  return {
    target: underlying,
    data: encodeFunctionData({
      abi,
      functionName: op,
      args: [op === "mint" ? who : token, budget],
    }),
  };
}
export function assetStep(
  balance: bigint,
  allowance: bigint,
  hasWrapperHandle: boolean,
) {
  check(
    allowance === 0n || allowance === budget,
    "Unexpected allowance. Use a fresh trial account.",
  );
  if (hasWrapperHandle) {
    check(
      balance === 0n && allowance === 0n,
      "Unexpected asset history. Use fresh accounts.",
    );
    return "create";
  }
  if (balance === 0n && allowance === 0n) return "mint";
  check(balance === budget, "Use a fresh supplier or the exact trial balance.");
  return allowance === 0n ? "approve" : "wrap";
}
export const bid = 200_000_000n;
export const maxGas: Record<string, bigint> = {
  mint: 100000n,
  approve: 90000n,
  wrap: 600000n,
  create: 3600000n,
  recordShipment: 570000n,
  setOperator: 100000n,
  fund: 1500000n,
  confirmFunding: 550000n,
  submitSales: 520000n,
  close: 90000n,
  pay: 2000000n,
  startRetry: 100000n,
  seal: 1000000n,
  attemptReturn: 1100000n,
  expire: 550000n,
};
