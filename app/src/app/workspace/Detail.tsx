import Access from "./Access";
import { useState } from "react";
import { Icon, Receipt, short } from "../../components/Frame";
import {
  amount,
  available,
  description,
  labels,
  liability,
  message,
  personal,
  stages,
  stageLabel,
  supplierFields,
} from "../../lib/domain";
import { type Snapshot } from "../../lib/gateway";
import { Account, Monitor } from "./Monitor";
import { preview, reviewInput } from "../../lib/preview";
import { type Provider } from "../../lib/wallet";
import NewPeriod from "./NewPeriod";
const date = (n: bigint) =>
  n < 8640000000000n
    ? new Date(Number(n) * 1000).toISOString().replace("T", " ").slice(0, 19) +
      " UTC"
    : n + " seconds";
const link = (v: string) => (
  <a
    className="link mono"
    href={"https://testnet.bscscan.com/address/" + v}
    target="_blank"
    rel="noreferrer"
    title={v}
  >
    {short(v)}
    <Icon name="external" size={14} />
  </a>
);

export default function Detail({
  s,
  provider,
}: {
  s: Snapshot;
  provider?: Provider;
}) {
  const [result, set] = useState(""),
    [action, choose] = useState(""),
    [raw, edit] = useState("");
  function reset() {
    set("");
    choose("");
    edit("");
  }
  function run(op: string) {
    try {
      if (needsProof) {
        const input = reviewInput(s, op, raw);
        set(
          "Valid " +
            input.type +
            " input · " +
            input.value +
            " base units. A participant session must encrypt this input for the selected pool and sender.",
        );
      } else set(preview(s, op));
    } catch (e) {
      set(message(e));
    }
  }
  const supplier = s.role === "Supplier",
    distributor = s.role === "Distributor";
  const cancelled = [4, 5].includes(s.origin);
  const pass =
    s.origin === 10 || s.stage === 9 || s.stage === 8
      ? 2
      : s.stage === 6 || s.stage === 7
        ? 1
        : 0;
  const steps = available(s);
  const phases = cancelled
    ? ["Funding", "Cancelled", "Returns"]
    : s.stage === 2
      ? ["Setup", "Expired"]
      : ["Funding", "Reports", "Payments", "Statement", "Returns"];
  const current = cancelled
    ? s.stage >= 11
      ? 2
      : 1
    : s.stage === 2
      ? 1
      : s.stage >= 11
        ? 4
        : s.stage === 10
          ? 3
          : s.stage >= 6
            ? 2
            : s.stage === 3
              ? 1
              : 0;
  const needsProof = /^(fund|recordShipment|submitSales|confirmFunding)/.test(
    action,
  );
  return (
    <>
      <div className="sheet workspace">
        <section className="pane">
          <div className="row">
            <h2>Period ledger</h2>
            {link(s.pool)}
          </div>
          <ol className="steps" aria-label="Period progress">
            {phases.map((label, i) => (
              <li
                key={label}
                className={i <= current ? "reached" : ""}
                aria-current={i === current ? "step" : undefined}
              >
                {label}
              </li>
            ))}
          </ol>
          <p className="stage">{stageLabel(s.stage)}</p>
          <p>{description[s.stage]}</p>
          <dl className="ledger">
            <dt>Supplier</dt>
            <dd>{link(s.supplier)}</dd>
            <dt>Budget · cUSDCMock</dt>
            <dd>{amount(s.budget)}</dd>
            <dt>Maximum liability</dt>
            <dd>{amount(liability(s.caps))}</dd>
            <dt>Payment passes</dt>
            <dd>
              {pass === 2
                ? s.stage === 8
                  ? "Second in progress"
                  : "Both executed"
                : pass === 1
                  ? s.stage === 7
                    ? "First executed"
                    : "First in progress"
                  : cancelled
                    ? "Not applicable"
                    : "Not started"}
            </dd>
            {pass > 0 && (
              <>
                <dt>Pass {pass} slots attempted</dt>
                <dd>
                  {[0, 1, 2]
                    .filter((i) => s.mask & (1 << i))
                    .map((i) => i + 1)
                    .join(", ") || "None"}
                </dd>
              </>
            )}
            <dt>Recovery basis</dt>
            <dd>
              {s.origin
                ? stageLabel(s.origin)
                : s.stage === 2
                  ? "Not applicable"
                  : "Pending"}
            </dd>
            <dt>Return attempts used</dt>
            <dd>{s.stage === 12 ? 2 : s.stage === 11 ? 1 : 0} of 2</dd>
            {[7, 11].includes(s.stage) && (
              <>
                <dt>Next eligible time</dt>
                <dd>{date(s.resume)}</dd>
              </>
            )}
          </dl>
          <details>
            <summary>Roster, limits & deadlines</summary>
            <p className="muted">
              10 cUSDCMock per unit. Rates are 0% below 1,000 eligible units, 2%
              from 1,000 and 4% from 5,000. Sales are self-reported and limited
              by shipments.
            </p>
            <dl className="ledger">
              {s.distributors.map((d, i) => (
                <div key={d}>
                  <dt>{link(d)}</dt>
                  <dd>{s.caps[i].toLocaleString("en-US")} units</dd>
                </div>
              ))}
              <dt>Fund before</dt>
              <dd>{date(s.cutoff)}</dd>
              <dt>Prove before / open</dt>
              <dd>{date(s.start)}</dd>
              <dt>Report before</dt>
              <dd>{date(s.end)}</dd>
            </dl>
          </details>
          <Activity s={s} />
        </section>
        <section className="pane private">
          <div className="row">
            <h2>
              {supplier
                ? "Supplier statement"
                : distributor
                  ? "My claim"
                  : "Private records"}
            </h2>
            <Icon name="lock" />
          </div>
          {!supplier && !distributor ? (
            <>
              <h3>{provider ? "Public access only" : "Wallet disconnected"}</h3>
              <p>
                {provider
                  ? "This account has no role in this pool."
                  : "A wallet is optional. Connect on chain 97 to check your role and public mock assets."}
              </p>
              <div className="roles">
                <b>Supplier</b>
                <p>Shipments, deposit credit, final statement and recovery.</p>
                <b>Distributor</b>
                <p>
                  Own claim, obligation, payment receipts and amount
                  outstanding.
                </p>
              </div>
            </>
          ) : (
            <>
              <p>
                {supplier
                  ? "No direct grant to individual payments or the running total. A withheld statement differs from zero."
                  : "Your role covers your own sales and payment fields. Totals may still reveal information."}
              </p>
              {distributor && (
                <p>
                  <b>
                    {s.reported
                      ? "Report recorded"
                      : cancelled || s.stage === 2
                        ? "Claims never opened"
                        : "No report recorded"}
                  </b>{" "}
                  ·{" "}
                  {s.caps[s.distributors.indexOf(s.account!)].toLocaleString(
                    "en-US",
                  )}{" "}
                  unit cap
                </p>
              )}
              {supplier && s.stage === 0 && (
                <p>
                  {s.shipped.filter(Boolean).length} of 3 shipments recorded ·
                  Pool operator {s.operator ? "approved" : "not approved"}
                </p>
              )}
              <dl className="ledger">
                {(supplier ? supplierFields : personal).map((k) => (
                  <div key={k}>
                    <dt>{labels[k]}</dt>
                    <dd>
                      {s.fields[k]
                        ? "Hidden"
                        : k === "statement"
                          ? cancelled || s.stage === 2
                            ? "Absent"
                            : "Pending"
                          : k === "due" && !cancelled
                            ? "Not calculated"
                            : "Unavailable"}
                    </dd>
                  </div>
                ))}
              </dl>
              <small>
                Money in cUSDCMock. Unavailable fields have no readable handle.
              </small>
            </>
          )}
          {s.account && <Account s={s} />}
          <p className="muted">
            Private results require the participant’s consent in a separate
            authorized session. This site never requests a signature.
          </p>
        </section>
      </div>
      <Access s={s} />
      <Monitor s={s} />
      <div className="sheet pane workflow">
        <div className="row">
          <h2>Next steps</h2>
          <small>Unsigned previews only</small>
        </div>
        <p>
          {steps.length
            ? "Public processing can be advanced by anyone. A competing call can consume the next slot."
            : "No action is available to this account at the displayed block."}{" "}
          Recovery always goes to the original supplier. Unpaid obligations or
          withheld statements can lock funds permanently.
        </p>
        <div className="actions">
          {steps.map((op) => (
            <button
              key={op}
              className="btn"

              onClick={() => {
                reset();
                choose(op);
              }}
            >
              {op}
            </button>
          ))}
        </div>
        {action && (
          <div className="form">
            <h3>Review {action}</h3>
            {action === "setOperator" && (
              <p>
                Approve only {short(s.pool)} until {date(s.cutoff)}. This grants
                temporary transfer authority.
              </p>
            )}
            {action === "fund" && (
              <p>
                One pull only. A short transfer or missed proof deadline
                prevents claims. Proof due before {date(s.start)}.
              </p>
            )}
            {action === "submitSales" && (
              <p>
                One irreversible report. Eligibility is limited by the recorded
                shipment.
              </p>
            )}
            {action === "confirmFunding" && (
              <p>
                Only the coverage predicate is public. A false result
                permanently cancels funding.
              </p>
            )}
            {needsProof && action !== "confirmFunding" && (
              <label>
                {action === "fund" ? "Deposit in cUSDCMock" : "Synthetic units"}
                <input
                  value={raw}
                  onChange={(e) => {
                    edit(e.target.value);
                    set("");
                  }}
                  autoComplete="off"
                  inputMode={action === "fund" ? "decimal" : "numeric"}
                />
              </label>
            )}
            <div className="actions">
              {action !== "confirmFunding" && (
                <button className="btn primary" onClick={() => run(action)}>
                  {needsProof ? "Validate input" : "Prepare preview"}
                </button>
              )}
              <button className="btn" onClick={reset}>
                Cancel
              </button>
            </div>
          </div>
        )}
        <p role="status">{result}</p>
        {s.account && <NewPeriod account={s.account} />}
      </div>
    </>
  );
}
function Activity({ s }: { s: Snapshot }) {
  return (
    <details>
      <summary>Technical details &amp; on-chain activity</summary>
      <dl className="ledger">
        <dt>Contract state</dt>
        <dd>
          <code>{stages[s.stage]}</code>
        </dd>
        <dt>Return origin</dt>
        <dd>
          <code>{stages[s.origin]}</code>
          {s.origin === 0 && " (unset)"}
        </dd>
      </dl>
      <div className="row">
        Factory creation <Receipt hash={s.tx} />
      </div>
    </details>
  );
}
