import {
  encodeFunctionData,
  zeroAddress,
  zeroHash,
  type Hex,
  type Address,
} from "viem";
import { factoryAbi, poolAbi } from "./abi.ts";
import { operatorAbi, token, factory, lookup, head } from "./gateway.ts";
import {
  available,
  validateTerms,
  requireValid,
  quantity,
  periodKey,
  type Terms,
  type State,
} from "./domain.ts";

// Keep unsigned calldata out of the rendered page.
function summarize(target: Address, data: Hex) {
  return `Unsigned preview · ${data.slice(0, 10)} · ${(data.length - 2) / 2} bytes · ${target}`;
}
export function encodeCreation(
  supplier: Address,
  period: string,
  t: Terms,
  time: bigint,
  existing: Address,
) {
  validateTerms(t, supplier, time);
  requireValid(existing === zeroAddress, "Period already registered.");
  return summarize(
    factory,
    encodeFunctionData({
      abi: factoryAbi,
      functionName: "create",
      args: [periodKey(period), t],
    }),
  );
}
export async function newPeriod(supplier: Address, period: string, t: Terms) {
  const block = await head();
  return encodeCreation(
    supplier,
    period,
    t,
    block.timestamp,
    await lookup(supplier, periodKey(period), block.number),
  );
}
export type Input = { type: "euint32" | "euint64"; value: bigint };
export function reviewInput(s: State, action: string, raw: string): Input {
  requireValid(
    available(s).includes(action),
    "Step unavailable. Refresh the period.",
  );
  const money = action === "fund";
  requireValid(
    money || action === "submitSales" || action.startsWith("recordShipment "),
  );
  const value = quantity(raw, money);
  return { type: money ? "euint64" : "euint32", value };
}
export type Proof = { handle: Hex; proof: Hex; ok?: boolean };
export function preview(s: State, action: string, result?: Proof) {
  const call = encodeStep(s, action, result);
  return summarize(call.target, call.data);
}
export function encodeStep(
  s: State,
  action: string,
  result?: Proof,
): { target: Address; data: Hex } {
  requireValid(
    available(s).includes(action),
    "This step expired or was already used.",
  );
  const [op, i, j] = action.split(" ");
  const abi = poolAbi;
  let data: Hex;
  switch (op) {
    case "expire":
    case "close":
    case "startRetry":
    case "seal":
      data = encodeFunctionData({ abi, functionName: op });
      break;
    case "pay":
      data = encodeFunctionData({
        abi,
        functionName: op,
        args: [Number(i), Number(j)],
      });
      break;
    case "attemptReturn":
      data = encodeFunctionData({ abi, functionName: op, args: [Number(i)] });
      break;
    case "setOperator":
      requireValid(s.cutoff < 2n ** 48n);
      return {
        target: token,
        data: encodeFunctionData({
          abi: operatorAbi,
          functionName: op,
          args: [s.pool, Number(s.cutoff)],
        }),
      };
    default: {
      requireValid(
        result &&
          /^0x[0-9a-f]{64}$/i.test(result.handle) &&
          result.handle !== zeroHash &&
          /^0x(?:[0-9a-f]{2})+$/i.test(result.proof),
        "Missing or malformed proof.",
      );
      const { handle, proof, ok } = result;
      if (op === "confirmFunding") {
        requireValid(
          handle === s.funding && typeof ok === "boolean",
          "Funding predicate mismatch.",
        );
        data = encodeFunctionData({ abi, functionName: op, args: [ok, proof] });
      } else if (op === "recordShipment")
        data = encodeFunctionData({
          abi,
          functionName: op,
          args: [s.distributors[Number(i)], handle, proof],
        });
      else {
        requireValid(op === "fund" || op === "submitSales");
        data = encodeFunctionData({
          abi,
          functionName: op,
          args: [handle, proof],
        });
      }
    }
  }
  return { target: s.pool, data };
}
