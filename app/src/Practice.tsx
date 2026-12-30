import { useState, useRef, useEffect } from "react";
import Replay from "./Replay";
import Review from "./app/demo/Review";
import receipts from "./app/demo/receipts.json";
import { settle } from "./model";
const steps = [
  [
    "Create a period",
    "A supplier sets public caps of 6,000 units for A and 1,000 each for B and C. The period has a funding cutoff and a reporting window.",
    "Create practice pool",
  ],
  [
    "Record shipments",
    "The supplier records 5,500 units for A and 1,000 each for B and C. On chain the pool caps encrypted shipment quantities. The supplier can read those capped shipments.",
    "Record shipments",
  ],
  [
    "Fund the pool",
    "The supplier deposits 3,200 mock tokens to cover 8,000 units at the maximum rate. Assume the signed public coverage result passes before reporting starts.",
    "Open reporting",
  ],
  [
    "Report sales",
    "Try either side of a threshold. Count the lesser of reported sales and capped shipments. The rate on 10 tokens per eligible unit is 2% from 1,000 units and 4% from 5,000. Below 1,000 it is zero.",
    "Close reporting",
  ],
  [
    "First payment pass",
    "Choose how much of A’s requested transfer arrives. With three reports, B and C each receive 200 in full. The pool counts actual transfers.",
    "Run first pass",
  ],
  [
    "Retry the balance",
    "Only the unpaid amount is requested again after 60 seconds. This simulation skips the wait. A second failure can block recovery.",
    "Run second pass and seal",
  ],
  [
    "Who can read A’s result?",
    "Choose a role to illustrate contract permissions. Anyone can inspect this local example. On testnet, user decryption requires authorization.",
    "Finish returns",
  ],
  [
    "Reconcile the pool",
    "Assume both return slots run and any permitted refund succeeds. The terminal stage alone cannot prove payment. Change the report count or simulate a failed retry to see when funds remain locked.",
    "",
  ],
];
export default function Practice() {
  const [step, move] = useState(-1),
    [sales, choose] = useState(6000),
    [three, group] = useState(true),
    [transfer, send] = useState("Half"),
    [reader, read] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);
  function reset(next: number) {
    choose(6000);
    group(true);
    send("Half");
    read("");
    move(next);
  }
  if (step < 0)
    return (
      <>
        <section className="intro">
          <div>
            <b>ZAMA FHE　 /　 DISTRIBUTOR REBATES</b>
            <h1 ref={heading} tabIndex={-1}>
              Check rebates without collecting sales reports
            </h1>
            <p>
              Sales reports reveal demand. RebateSeal uses Zama FHE to compare
              encrypted sales and shipments. Each distributor can read its own
              rebate. The supplier gets a filtered statement.
            </p>
          </div>
          <div className="start">
            <button className="practiceStart" onClick={() => reset(0)}>
              Try the local simulation →
            </button>
            <a href="/live/">Inspect a live pool →</a>
            <a href="#replay">Compare Solidity runs →</a>
          </div>
        </section>
        <details className="tour">
          <summary>Start here · A two-minute walkthrough</summary>
          <ol>
            <li>
              <b>Trace a quarter.</b> Compare Q4 with Short funding and One
              report. These are synthetic settlements recorded on BSC Testnet.
              Public receipts show execution. Authorized reads supplied the
              amounts.
            </li>
            <li>
              <b>Try the calculation.</b> Choose 999 and 1,000 units in the
              local simulation. Try a partial payment. Every input here is a
              visible sample.
            </li>
            <li>
              <b>Check live state.</b> Open Live Testnet, inspect the roster and
              verify a transaction. No wallet or funds required. Addresses, caps
              and timing are public. A grant controls direct access. Even a
              filtered total can identify an individual rebate.
            </li>
          </ol>
        </details>
        <Review receipts={receipts} />
        <Replay />
      </>
    );
  const [title, detail, action] = steps[step];
  const m = settle(sales, three, transfer);
  return (
    <section className="practice sheet">
      <strong>LOCAL SIMULATION　 /　 {step + 1} OF 8</strong>
      <progress aria-label="Simulation step" max="8" value={step + 1} />
      <h1 tabIndex={-1} ref={heading}>
        {title}
      </h1>
      <p>{detail}</p>
      {step === 3 && (
        <>
          <label>
            A’s sales in units{" "}
            <select value={sales} onChange={(e) => choose(+e.target.value)}>
              {[0, 999, 1000, 4999, 5000, 6000].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Reports{" "}
            <select
              value={three ? "all" : "one"}
              onChange={(e) => group(e.target.value === "all")}
            >
              <option value="all">All three · B and C report 1,000 each</option>
              <option value="one">A alone</option>
            </select>
          </label>
          <p className="calc">
            {m.eligible} eligible × 10 × {m.rate}% = {m.due} due to A
          </p>
        </>
      )}
      {step === 4 && (
        <label>
          A’s first receipt{" "}
          <select value={transfer} onChange={(e) => send(e.target.value)}>
            {["Full", "Half", "Zero", "Neither pass"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      )}
      {step === 5 && (
        <p className="calc">
          {m.due} due − {m.first} received = {m.due - m.first} to retry ·
          Simulated next receipt {m.second}
        </p>
      )}
      {step === 6 && (
        <>
          {["Distributor A", "Distributor B", "Supplier", "Outsider"].map(
            (r) => (
              <button
                key={r}
                aria-pressed={r === reader}
                onClick={() => read(r)}
              >
                {r}
              </button>
            ),
          )}
          <p role="status" className="calc">
            {!reader
              ? "Select a reader"
              : reader === "Distributor A"
                ? "Allowed · " +
                  m.eligible +
                  " eligible · " +
                  m.due +
                  " due · " +
                  m.paid +
                  " paid · " +
                  m.unpaid +
                  " unpaid"
                : "Denied · No grant to A’s result."}
          </p>
        </>
      )}
      {step === 7 && (
        <div className="calc">
          <b>Simulated supplier view</b>
          <p>
            {m.released
              ? "3,200 deposited = " +
                m.total +
                " paid + " +
                m.refund +
                " returned. Balance 0."
              : "Statement withheld · No refund. A small cohort or unpaid debt can block recovery. Withheld does not mean zero."}
          </p>
        </div>
      )}
      {action && (
        <button disabled={step === 6 && !reader} onClick={() => move(step + 1)}>
          {action} →
        </button>
      )}
      <hr />
      {step > 0 && (
        <button
          className="secondary"
          onClick={() => {
            read("");
            move(step - 1);
          }}
        >
          Back
        </button>
      )}
      <button className="secondary" onClick={() => reset(0)}>
        Restart
      </button>
      <button className="secondary" onClick={() => reset(-1)}>
        View historical evidence
      </button>
      <p>
        Plain sample data · Waits skipped · No encryption, wallet or network
        calls
      </p>
    </section>
  );
}
