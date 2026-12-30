import Check from "./Check";
import { periods } from "../../chain";
import { useRef, useState } from "react";
import { Icon, Receipt, short } from "../../components/Frame";

const cases = [
  {
    outcome: "All obligations paid",
    label: "Supplier deposit",
    total: "5,000.00",
    parts: [
      ["Rebates paid", "2,840.00", "56.8%"],
      ["Returned to supplier", "2,160.00", "43.2%"],
    ],
    summary:
      "Historical authorized reads confirmed all three obligations were paid in full. The supplier recovered the full unused deposit.",
    steps: [
      ["Funding confirmed", "Full deposit credited"],
      ["Payment attempts complete", "Three distributors · Two passes"],
      ["Statement released", "Final paid total verified"],
      ["Recovery complete", "Both return attempts used"],
    ],
  },
  {
    outcome: "Funding failed",
    label: "Pool inflows",
    total: "3.00",
    parts: [
      ["Supplier credit returned", "1.00", "33.3%"],
      ["Donation locked", "2.00", "66.7%"],
    ],
    summary:
      "The supplier deposited 1 against a budget of 2. A donation could neither cover the shortfall nor increase the refund. The gift stays locked permanently.",
    steps: [
      ["Funding failed", "Only the supplier deposit counted"],
      ["Claims never opened", "No obligations incurred"],
      ["No statement", "Period cancelled before claims"],
      ["Credit returned", "Both return attempts used"],
    ],
  },
  {
    outcome: "Statement withheld",
    label: "Supplier statement",
    total: "Withheld",
    parts: [
      ["Rebates paid", "Withheld", ""],
      ["Returned to supplier", "0.00", ""],
    ],
    summary:
      "A single report fails the cohort rule. A refund could reveal a payout by subtraction, so recovery is blocked. Any unused credit stays locked. Public caps and timing still permit inference.",
    steps: [
      ["Funding confirmed", "Full deposit credited"],
      ["Payment attempts complete", "One report · Two passes"],
      ["Statement withheld", "Cohort requirement unmet"],
      ["No recovery", "Both return attempts used"],
    ],
  },
].map((details, i) => ({ ...periods[i], ...details }));
type Entry = { seq: number; operation: string; block: number; hash: string };
export default function Review({ receipts }: { receipts: Entry[] }) {
  const [index, select] = useState(0),
    [detail, setDetail] = useState("receipts");
  const drawer = useRef<HTMLDialogElement>(null);
  const c = cases[index];
  function show(name: string) {
    setDetail(name);
    drawer.current?.showModal();
    drawer.current?.scrollTo(0, 0);
  }
  const rows = receipts.filter((r) =>
    detail === "setup" ? r.seq <= 4 : r.seq >= c.first && r.seq <= c.last,
  );
  return (
    <>
      <div className="pageTitle">
        <div>
          <h2 className="reviewTitle">Settlement review</h2>
          <p className="subtitle">
            Savanna Home Appliances Ltd <span className="sep">/</span> Q4 2026
          </p>
        </div>
        <div className="source">
          <span>
            <Icon name="lock" size={15} /> Recorded · Read only
          </span>
          <span>Synthetic BSC testnet data · 26 Dec 2026</span>
        </div>
      </div>
      <div className="tabs" role="group" aria-label="Recorded case">
        {cases.map((s, i) => (
          <button
            key={s.title}
            onClick={() => select(i)}
            aria-pressed={index === i}
          >
            <span className="n">0{i + 1}</span>
            {s.title}
          </button>
        ))}
      </div>
      <div className="sheet statement" aria-live="polite">
        <section className="allocation">
          <div className="row">
            <h2>{index === 2 ? "Payment summary" : "Fund allocation"}</h2>
            <span className={index ? "status warn" : "status"}>
              <Icon
                name={index === 0 ? "check" : index === 1 ? "info" : "lock"}
                size={16}
              />
              {c.outcome}
            </span>
          </div>
          <div className="amount">
            <span>{c.label}</span>
            <strong>{c.total}</strong>
            {index !== 2 && <small>cUSDCMock</small>}
          </div>
          <div className={"band band" + index} aria-hidden="true">
            <i />
          </div>
          <div className="parts">
            {c.parts.map(([label, num, pct], i) => (
              <div key={label}>
                <p>
                  <span className={"key key" + index + i} />
                  {label}
                </p>
                <strong>{num}</strong>
                {pct && <span className="percentage">{pct}</span>}
                {index === 2 && i === 1 && <small> cUSDCMock</small>}
              </div>
            ))}
          </div>
          <p className="summary">{c.summary}</p>
        </section>
        <section className="trail">
          <h2>Settlement timeline</h2>
          <ol>
            {c.steps.map(([name, note], i) => {
              const state =
                (index === 1 && i === 0) || (index === 2 && i >= 2)
                  ? "warn"
                  : index === 1 && i < 3
                    ? "muted"
                    : "";
              return (
                <li key={name}>
                  <span className={state}>
                    <Icon
                      name={
                        state === "muted"
                          ? "minus"
                          : state === "warn"
                            ? i === 2
                              ? "lock"
                              : "info"
                            : "check"
                      }
                      size={15}
                    />
                  </span>
                  <div>
                    <b>{name}</b>
                    <p>{note}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
      <div className="sectionHead">
        <h2>Verification records</h2>
        <a
          className="link"
          href={"https://testnet.bscscan.com/address/" + c.pool}
          target="_blank"
          rel="noreferrer"
        >
          Pool <span className="mono">{short(c.pool)}</span>
          <Icon name="external" size={15} />
        </a>
      </div>
      <div className="sheet evidence">
        <button onClick={() => show("receipts")}>
          <Icon name="file" size={23} />
          <span>
            <b>Transaction receipts</b>
            <small>{c.last - c.first + 1} confirmed on BSC Testnet</small>
          </span>
          <Icon name="arrow" />
        </button>
        <button onClick={() => show("privacy")}>
          <Icon name="shield" size={24} />
          <span>
            <b>Privacy checks</b>
            <small>
              {c.allowed} allowed · {c.denied} denied as expected
            </small>
          </span>
          <Icon name="arrow" />
        </button>
      </div>
      <p className="note">
        <Icon name="info" size={16} />
        Public receipts confirm execution. Payment outcomes come from the
        recorded private verification.
      </p>
      <Check key={c.pool} period={c} />
      <dialog ref={drawer} aria-labelledby="detail-title">
        <div className="row">
          <h2 id="detail-title">
            {detail === "privacy" ? "Privacy checks" : "Transaction receipts"}
          </h2>
          <button
            className="plain"
            onClick={() => drawer.current?.close()}
            aria-label="Close details"
          >
            <Icon name="close" />
          </button>
        </div>
        <p className="muted">
          {c.title} · Recorded synthetic testnet data · Read only
        </p>
        {detail === "privacy" ? (
          <div className="prose">
            <h3>{c.allowed + c.denied} user permission checks</h3>
            <p>
              Five wallets were tested with Zama user decryption. {c.allowed}{" "}
              reads succeeded and {c.denied} were denied as expected.
            </p>
            <h3>Supplier</h3>
            <p>
              Can read its shipments, validated deposit and recovery fields. No
              direct grant to individual rebates or the running total. With a
              cap of 1,000 on each of three distributors, the highest possible
              rebate is 200 each. A total of 600 reveals all three payments,
              even without individual grants.
            </p>
            <h3>Distributor</h3>
            <p>
              Can read only its own claim and payment results. Eligibility uses
              the smaller of reported and shipped units.
            </p>
            <h3>Outside wallet</h3>
            <p>
              No direct grant to private pool records. Participation and timing
              are public. The supplier statement is encrypted. A shared total
              could reveal individual amounts.
            </p>
            <h3>Disclosure rule</h3>
            <p>
              A paid total requires clear accounting with no unpaid debt, plus
              either no reports or three reports with each shipment at least
              1,000 units. A sentinel marks withholding. Never treat it as zero.
            </p>
          </div>
        ) : (
          <>
            <div className="tabs">
              <button
                aria-pressed={detail === "receipts"}
                onClick={() => setDetail("receipts")}
              >
                Period ({c.last - c.first + 1})
              </button>
              <button
                aria-pressed={detail === "setup"}
                onClick={() => setDetail("setup")}
              >
                Shared setup (4)
              </button>
            </div>
            {detail === "receipts" && (
              <details>
                <summary>Technical details</summary>
                <p>
                  Recorded contract state <code>AttemptsEnded</code> · Return
                  origin <code>{c.returnOrigin}</code>
                </p>
                <p>
                  Both return attempts ran. This alone does not confirm payment.
                </p>
              </details>
            )}
            <p>Open a hash on testnet BscScan to verify execution.</p>
            <table>
              <thead>
                <tr>
                  <th>Operation</th>
                  <th>Block</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.seq}>
                    <td>{r.operation}</td>
                    <td>{r.block}</td>
                    <td>
                      <Receipt hash={r.hash} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </dialog>
    </>
  );
}
