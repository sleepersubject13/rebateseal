import { useState } from "react";
import traces from "./replay.json";
const money = (raw: string) =>
  (Number(raw) / 1e6).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
export default function Replay() {
  const [index, pick] = useState(0),
    r = traces[index];
  return (
    <section id="replay" className="sheet pane workflow traces">
      <h2>Compare local contract runs</h2>
      <p>
        These five results came from the Solidity pool on a local FHEVM test
        host. All figures are synthetic and visible. Choose a run to see what
        changed.
      </p>
      <div className="actions">
        {traces.map((t, i) => (
          <button
            key={t.title}
            className="btn"
            aria-pressed={i === index}
            onClick={() => pick(i)}
          >
            {t.title}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="traceGrid">
        <div>
          <h3>Distributor A</h3>
          <p>
            {r.count === 0
              ? "No report"
              : r.sales.toLocaleString("en-US") + " reported"}{" "}
            · {Number(r.eligible).toLocaleString("en-US")} eligible
          </p>
          <p>
            {money(r.first)} + {money(r.second)} = <b>{money(r.paid)} paid</b>
            <br />
            {money(r.debt)} outstanding
          </p>
        </div>
        <div>
          <h3>Supplier</h3>
          <p>{r.count} reports · 3,200.00 deposited</p>
          <p>
            Statement ·{" "}
            <b>
              {r.statement === "18446744073709551615"
                ? "Withheld"
                : money(r.statement)}
            </b>
            <br />
            {money(r.refund)} returned
          </p>
        </div>
        <div>
          <h3>Test harness</h3>
          <p>{money(r.locked)} remains in the pool</p>
          <p>
            {
              [
                "The first transfer paid half. The second covered the balance.",
                "A refund could reveal A’s payment. The contract blocks recovery.",
                "With debt outstanding, the supplier cannot reclaim the balance.",
                "No sales reports arrived. Zero is a valid statement.",
                "The first transfer paid in full. The second attempt moved zero.",
              ][index]
            }
          </p>
        </div>
      </div>
      <details>
        <summary>Run the contracts or join a fresh testnet trial</summary>
        <p>
          In the source repository run <code>forge soldeer install</code> and{" "}
          <code>forge build</code>. In <code>app/</code> run{" "}
          <code>npm ci --ignore-scripts</code>, then{" "}
          <code>npm run participant</code>. Open the loopback address printed in
          the terminal.
        </p>
        <p>
          Local replay runs the Solidity contracts with test doubles and your
          own sample inputs. The optional BSC Testnet trial needs four separate
          test accounts, test gas, mock tokens and explicit wallet approval. See{" "}
          <code>docs/PARTICIPANTS.md</code>. The hosted site cannot sign.
        </p>
      </details>
    </section>
  );
}
