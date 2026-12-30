import { useState } from "react";
import type { Address } from "viem";
import {
  address,
  amount,
  liability,
  message,
  quantity,
  requireValid,
} from "../../lib/domain";
import { newPeriod } from "../../lib/preview";
export default function NewPeriod({ account }: { account: Address }) {
  const [result, set] = useState(""),
    [pending, wait] = useState(false);
  return (
    <details>
      <summary>Prepare a new supplier period</summary>
      <p>
        Any wallet can propose a new period as supplier. Terms become public.
        Creation would deploy a separate pool and is disabled.
      </p>
      <form
        className="form"
        autoComplete="off"
        onChange={() => set("")}
        onSubmit={async (e) => {
          e.preventDefault();
          if (pending) return;
          const form = new FormData(e.currentTarget);
          const get = (k: string) => String(form.get(k));
          const date = (k: string) =>
            BigInt(new Date(get(k) + "Z").getTime() / 1000);
          const cap = (i: number) => Number(quantity(get("cap" + i)));
          wait(true);
          set("");
          try {
            const caps = [cap(1), cap(2), cap(3)] as const;
            requireValid(
              date("cutoff") < 2n ** 48n,
              "Invalid operator deadline.",
            );
            const summary = await newPeriod(account, get("period"), {
              caps,
              distributors: [
                address(get("1")),
                address(get("2")),
                address(get("3")),
              ],
              cutoff: date("cutoff"),
              start: date("start"),
              end: date("end"),
              budget: quantity(get("budget"), true),
            });
            set(
              "Maximum liability " +
                amount(liability(caps)) +
                " cUSDCMock · " +
                summary,
            );
          } catch (err) {
            set(message(err));
          } finally {
            wait(false);
          }
        }}
      >
        <fieldset disabled={pending}>
          <label>
            Period key
            <input required name="period" />
          </label>
          {[1, 2, 3].map((i) => (
            <div className="row" key={i}>
              <label>
                Distributor {i}
                <input required name={String(i)} placeholder="0x…" />
              </label>
              <label>
                Shipment cap
                <input required inputMode="numeric" name={"cap" + i} />
              </label>
            </div>
          ))}
          <label>
            Budget in cUSDCMock
            <input required inputMode="decimal" name="budget" />
          </label>
          {["cutoff", "start", "end"].map((k, i) => (
            <label key={k}>
              {["Funding cutoff", "Claims open", "Claims close"][i]} (UTC)
              <input type="datetime-local" name={k} required />
            </label>
          ))}
          <button className="btn primary">
            {pending ? "Checking registry…" : "Check terms and preview"}
          </button>
        </fieldset>
        <p role="status">{result}</p>
      </form>
    </details>
  );
}
