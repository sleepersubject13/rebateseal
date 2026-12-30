import { useState } from "react";
import type { Snapshot } from "../../lib/gateway";
import { permissions } from "../../lib/permissions";
import { message } from "../../lib/domain";

export default function Access({ s }: { s: Snapshot }) {
  const [subject, select] = useState(0),
    [field, pick] = useState("shipped"),
    [result, show] = useState(""),
    [busy, wait] = useState(false);
  async function check() {
    if (busy) return;
    wait(true);
    show("");
    try {
      show(await permissions(s, subject, field));
    } catch (e) {
      show(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="sheet pane workflow permission">
      <h2>Who can decrypt a record?</h2>
      <p>
        Inspect the public Zama access list for a shipment, sales report or
        payment. This only checks permissions. No wallet or private value is
        involved.
      </p>
      <div className="actions">
        <label>
          Distributor
          <select
            value={subject}
            disabled={busy}
            onChange={(e) => {
              select(+e.target.value);
              show("");
            }}
          >
            {["A", "B", "C"].map((label, i) => (
              <option key={i} value={i}>
                {label} · Slot {i + 1}
              </option>
            ))}
          </select>
        </label>
        <label>
          Record
          <select
            value={field}
            disabled={busy}
            onChange={(e) => {
              pick(e.target.value);
              show("");
            }}
          >
            <option value="shipped">Capped shipment</option>
            <option value="sales">Reported sales</option>
            <option value="paid">Paid total for this distributor</option>
            <option value="unpaid">Unpaid balance</option>
          </select>
        </label>
        <button className="btn primary" disabled={busy} onClick={check}>
          {busy ? "Checking…" : "Inspect permissions"}
        </button>
      </div>
      <div role="status">{result && <p>{result}</p>}</div>
    </section>
  );
}
