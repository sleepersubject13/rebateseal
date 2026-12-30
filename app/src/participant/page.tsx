// SPDX-License-Identifier: BSD-3-Clause-Clear
import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef } from "react";
import { flushSync } from "react-dom";
import { formatEther, keccak256, zeroAddress, type Hex } from "viem";
import {
  amount,
  address,
  description,
  display,
  labels,
  message,
  obligation,
  recovery,
  stageLabel,
  MAX64,
  type Field,
  type Values,
  type State,
} from "../lib/domain.ts";
import {
  buildCall,
  connect,
  loadPeriod,
  setup,
  simulate,
  send,
  type Request,
  type Envelope,
} from "./execute.ts";
import { injected } from "../lib/wallet.ts";
import { privateRead, type Session } from "./crypto.ts";
import { bid, label, options } from "./plan.ts";
import { Receipt } from "../components/Frame";
import "../app/globals.css";
import "./participant.css";

function Replay() {
  const [status, notify] = useState(""),
    [busy, wait] = useState(false),
    [data, set] = useState<Record<string, string>>();
  return (
    <section className="sheet pane workflow" id="replay">
      <h2>Run the Solidity settlement</h2>
      <p>
        Enter synthetic sales for distributor A. The supplier ships 5,500 units
        to A. B and C each receive 1,000 and report that amount when included.
        The supplier funds 3,200 mock tokens.
      </p>
      <form
        onChange={() => {
          set(undefined);
          notify("");
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = new FormData(e.currentTarget);
          wait(true);
          set(undefined);
          notify(
            "Running the pool, both payment passes, disclosure and returns in Foundry…",
          );
          try {
            const r = await fetch(
              "/replay/" +
                Number(f.get("units")) +
                "/" +
                f.get("count") +
                "/" +
                f.get("fill"),
              {
                method: "POST",
                headers: { "X-RebateSeal": "local" },
                signal: AbortSignal.timeout(95000),
              },
            );
            if (!r.ok) throw Error();
            set(await r.json());
            notify("Local contract assertions passed · FHEVM test host");
          } catch {
            notify(
              "No verified result. Check forge build and forge test --match-contract ParticipantReplayTest in the repository root, then retry.",
            );
          } finally {
            wait(false);
          }
        }}
      >
        <fieldset disabled={busy} className="form">
          <label>
            A’s sales in whole units
            <input
              type="number"
              name="units"
              min="0"
              max="10000"
              required
              defaultValue="6000"
            />
          </label>
          <label>
            Reports{" "}
            <select name="count" defaultValue="3">
              {["No reports", "A alone", "A and B", "A, B and C"].map(
                (s, i) => (
                  <option key={i} value={i}>
                    {s}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            A’s first payment{" "}
            <select name="fill" defaultValue="1">
              {[
                "Full",
                "Half, retry the rest",
                "Zero, retry all",
                "Neither pass pays",
              ].map((s, i) => (
                <option key={i} value={i}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn primary">
            Run local settlement
          </button>
        </fieldset>
      </form>
      <div role="status">{status}</div>
      {data && (
        <div className="results">
          <h3>Distributor A</h3>
          <p>
            {Number(data.eligible).toLocaleString("en-US")} eligible units ·{" "}
            {amount(BigInt(data.due))} due
          </p>
          <p>
            {amount(BigInt(data.first))} first receipt +{" "}
            {amount(BigInt(data.second))} second receipt ={" "}
            <strong>{amount(BigInt(data.paid))} paid</strong> ·{" "}
            {amount(BigInt(data.debt))} unpaid
          </p>
          <h3>Supplier</h3>
          <p>
            Statement ·{" "}
            <strong>
              {BigInt(data.statement) === MAX64
                ? "Withheld"
                : amount(BigInt(data.statement))}
            </strong>{" "}
            · {amount(BigInt(data.refund))} returned
          </p>
          <p>
            Test harness only · {amount(BigInt(data.locked))} remains in the
            pool. The supplier had no direct grant to A’s payment.
          </p>
        </div>
      )}
      <p>
        Local execution uses the repository contracts with a simulated FHE host,
        token double and test identities. All samples are visible. No wallet or
        network is used.
      </p>
    </section>
  );
}
function Participant() {
  const ctrl = useRef<AbortController | undefined>(undefined);
  const [session, bind] = useState<Session>(),
    [busy, wait] = useState(false),
    [status, notify] = useState(""),
    [code, key] = useState(""),
    [hash, enter] = useState(""),
    [state, update] = useState<State>(),
    [prep, setupStep] = useState<Awaited<ReturnType<typeof setup>>>(),
    [raw, value] = useState("1000"),
    [op, select] = useState(""),
    [roster, assign] = useState(["", "", ""]),
    [values, show] = useState<Values>(),
    [result, receipt] = useState<Hex>(),
    [proposal, review] = useState<{
      req: Request;
      call: Envelope;
      summary: string;
    }>();
  function clear() {
    update(undefined);
    setupStep(undefined);
    review(undefined);
    show(undefined);
    select("");
    value("1000");
    notify("");
  }
  function close() {
    ctrl.current?.abort();
    ctrl.current = undefined;
    flushSync(() => {
      clear();
      bind(undefined);
      wait(false);
      assign(["", "", ""]);
      key("");
      enter("");
      receipt(undefined);
      notify(
        "Session closed. Inspect your wallet history before repeating any request.",
      );
    });
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) close();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", close);
    return () => {
      ctrl.current?.abort();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", close);
    };
  }, []);
  useEffect(() => {
    if (values) {
      const id = setTimeout(() => show(undefined), 30000);
      return () => clearTimeout(id);
    }
  }, [values]);
  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => {
      if (injected() !== session.provider) close();
    }, 500);
    return () => clearInterval(id);
  }, [session]);
  async function task(
    initial: string,
    run: (c: AbortController) => Promise<void>,
  ) {
    if (busy) return;
    const c = session && ctrl.current ? ctrl.current : new AbortController();
    if (ctrl.current !== c) ctrl.current?.abort();
    ctrl.current = c;
    wait(true);
    show(undefined);
    notify(initial);
    try {
      await run(c);
    } catch (err) {
      if (!c.signal.aborted) {
        review(undefined);
        notify(
          message(err) +
            " If a wallet prompt opened, verify its outcome before doing anything else.",
        );
      }
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }
  async function refresh(s: Session, h = hash) {
    clear();
    notify("Checking public contracts, roster and balances…");
    const period = h ? await loadPeriod(h, s.account, code) : undefined;
    const step = h ? undefined : await setup(s.account, code);
    await s.verify();
    update(period);
    setupStep(step);
    select(period ? (options(period)[0] ?? "") : (step?.op ?? ""));
    notify("Verified on chain 97.");
  }
  const need = op.startsWith("recordShipment ") || op === "submitSales";
  const time = (n: bigint) =>
    new Date(Number(n) * 1000).toISOString().replace("T", " ").slice(0, 19) +
    " UTC";
  return (
    <section className="sheet pane workflow">
      <h2>Independent BSC Testnet trial</h2>
      <p>
        Real wallet prompts and testnet transactions. Use four separate test
        accounts with tBNB. One supplier and three distributors must
        participate. Use mock assets and synthetic quantities only. Failed or
        withheld settlements can lock the full deposit.
      </p>
      <p>
        Requests expose public addresses to BSC RPC and encrypted inputs to
        Zama. The SDK verifies public key metadata using restricted Sepolia
        reads. Only chain 97 is available to the wallet. Hiding this tab ends
        the session.
      </p>
      {!session ? (
        <button
          className="btn primary"
          disabled={busy}
          onClick={() =>
            task("Waiting for the wallet…", async (c) => {
              const s = await connect(c, close);
              c.signal.throwIfAborted();
              bind(s);
              notify("Connected. Check your trial code before continuing.");
            })
          }
        >
          Connect one test account
        </button>
      ) : (
        <>
          <p>
            Chain 97 · <code>{session.account}</code>
          </p>
          <button className="btn" onClick={close}>
            End session
          </button>
          <fieldset disabled={busy} className="form">
            <label>
              Shared trial code · 8–16 letters or digits
              <input
                maxLength={16}
                autoComplete="off"
                value={code}
                onChange={(e) => {
                  clear();
                  key(e.target.value);
                }}
              />
            </label>
            <label>
              Factory creation hash · leave empty for a new supplier
              <input
                autoComplete="off"
                value={hash}
                onChange={(e) => {
                  clear();
                  enter(e.target.value.trim());
                }}
              />
            </label>
            <button
              className="btn"
              onClick={() => task("Checking…", () => refresh(session))}
            >
              {hash ? "Load or refresh period" : "Check supplier setup"}
            </button>
            {prep && (
              <>
                <h3>Supplier setup</h3>
                <p>
                  {prep.gas} tBNB · {amount(prep.bal)} USDCMock ·{" "}
                  {amount(prep.allowance)} allowance. The wrapper receives
                  exactly 1,400 mock tokens.
                </p>
              </>
            )}
            {op === "create" && (
              <>
                <p>
                  Public caps 1,500 / 1,000 / 1,000. Fund within 30 minutes.
                  Reporting opens after 35 minutes and ends after 65 minutes. A
                  wrapped balance handle alone cannot confirm its amount. Check
                  the preceding wrap receipt.
                </p>
                {roster.map((v, i) => (
                  <label key={i}>
                    Distributor {"ABC"[i]}
                    <input
                      value={v}
                      onChange={(e) => {
                        assign(
                          roster.map((r, j) => (i === j ? e.target.value : r)),
                        );
                        review(undefined);
                      }}
                    />
                  </label>
                ))}
              </>
            )}
            {state && (
              <>
                <h3>
                  {state.role} · {stageLabel(state.stage)}
                </h3>
                <p>
                  Pool · <code>{state.pool}</code>
                  <br />
                  Supplier · {state.supplier}
                </p>
                {state.distributors.map((a, i) => (
                  <div key={a}>
                    {"ABC"[i]} · {a} · cap {state.caps[i]}
                  </div>
                ))}
                <p>
                  Funding cutoff {time(state.cutoff)}
                  <br />
                  Report from {time(state.start)} until {time(state.end)}
                </p>
                <p>
                  {description[state.stage]}{" "}
                  {[7, 11].includes(state.stage) &&
                    "Resume from " + time(state.resume) + "."}{" "}
                  Refresh after each wait.
                </p>
                {state.role === "Distributor" && state.reported && (
                  <p>Sales recorded. No second report is allowed.</p>
                )}
                {options(state).length > 1 && (
                  <label>
                    Next action{" "}
                    <select
                      value={op}
                      onChange={(e) => {
                        select(e.target.value);
                        review(undefined);
                      }}
                    >
                      {options(state).map((a) => (
                        <option value={a} key={a}>
                          {label(a)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {state.stage === 12 && (
                  <>
                    <p>
                      One-day permit for this pool only. It covers all your
                      readable handles in the pool. Closing the session cannot
                      revoke the permit. Results clear after 30 seconds.
                    </p>
                    <button
                      className="btn primary"
                      onClick={() =>
                        task(
                          "Checking permission and preparing your permit…",
                          async () => {
                            const v = await privateRead(session, state);
                            session.signal.throwIfAborted();
                            show(v);
                            notify("Private read complete.");
                          },
                        )
                      }
                    >
                      Request my private result
                    </button>
                    {values && (
                      <section className="results">
                        <h3>
                          {state.role === "Supplier"
                            ? recovery(values, state.stage)
                            : obligation(values)}
                        </h3>
                        {(Object.keys(values) as Field[]).map((k) => (
                          <div key={k}>
                            {labels[k]} · {display(k, values[k]!)}
                          </div>
                        ))}
                        <button className="btn" onClick={() => show(undefined)}>
                          Clear results
                        </button>
                      </section>
                    )}
                  </>
                )}
              </>
            )}
            {op && (
              <>
                {need && (
                  <label>
                    Synthetic whole units
                    <input
                      value={raw}
                      inputMode="numeric"
                      autoComplete="off"
                      onChange={(e) => {
                        value(e.target.value);
                        review(undefined);
                      }}
                    />
                  </label>
                )}
                {op === "setOperator" && (
                  <p>
                    The pool may pull from your confidential balance until the
                    funding cutoff. Use a dedicated empty test account for this
                    trial.
                  </p>
                )}
                {!proposal ? (
                  <button
                    className="btn primary"
                    onClick={() =>
                      task(
                        "Preparing and simulating on chain 97…",
                        async () => {
                          const req: Request = {
                            op,
                            s: state,
                            code,
                            raw,
                            roster:
                              op === "create"
                                ? [
                                    address(roster[0]),
                                    address(roster[1]),
                                    address(roster[2]),
                                  ]
                                : [zeroAddress, zeroAddress, zeroAddress],
                          };
                          const draft = await buildCall(session, req);
                          const call = await simulate(session, op, draft);
                          session.signal.throwIfAborted();
                          const summary = draft.terms
                            ? "Funding cutoff " +
                              time(draft.terms.cutoff) +
                              " · open " +
                              time(draft.terms.start) +
                              " · close " +
                              time(draft.terms.end)
                            : "coverage" in draft &&
                                draft.coverage !== undefined
                              ? "Public coverage result · " +
                                String(draft.coverage)
                              : "";
                          review({ req, call, summary });
                          notify(
                            "Check the transaction below. Simulation expires in 30 seconds.",
                          );
                        },
                      )
                    }
                  >
                    Prepare · {label(op)}
                  </button>
                ) : (
                  <div className="results">
                    <h3>{label(op)}</h3>
                    <p>{proposal.summary}</p>
                    <p>
                      Chain 97 · zero native value · legacy · nonce{" "}
                      {proposal.call.nonce}
                      <br />
                      Destination · {proposal.call.target}
                      <br />
                      Data digest · {keccak256(proposal.call.data)}
                      <br />
                      Gas limit {String(proposal.call.gas)} at 0.2 gwei ·
                      maximum {formatEther(proposal.call.gas * bid)} tBNB
                    </p>
                    <details>
                      <summary>Exact calldata</summary>
                      <code>{proposal.call.data}</code>
                    </details>
                    <button
                      className="btn primary"
                      onClick={() =>
                        task("Rechecking state…", async () => {
                          review(undefined);
                          const h = await send(
                            session,
                            proposal.req,
                            proposal.call,
                            (m) => {
                              if (!session.signal.aborted) notify(m);
                            },
                          );
                          session.signal.throwIfAborted();
                          receipt(h);
                          const next = op === "create" ? h : hash;
                          if (op === "create") enter(h);
                          await refresh(session, next);
                          notify(
                            "Confirmed and checked. " +
                              (op === "create"
                                ? "Share the creation hash and trial code with A, B and C."
                                : "Review the next step."),
                          );
                        })
                      }
                    >
                      Review in wallet
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        review(undefined);
                        notify("Preview discarded.");
                      }}
                    >
                      Discard
                    </button>
                  </div>
                )}
              </>
            )}
          </fieldset>
          {result && (
            <p>
              Last confirmed transaction · <Receipt hash={result} />
              <br />
              <code>{result}</code>
            </p>
          )}
        </>
      )}
      <div role="status">{status}</div>
    </section>
  );
}
function App() {
  const [trial, open] = useState(false);
  return (
    <>
      <header>
        <div className="wrap top">
          <strong>RebateSeal</strong>
          <span>Participant workspace</span>
        </div>
      </header>
      <main className="wrap participant">
        <h1>Settle a rebate period</h1>
        <div className="actions">
          <button
            className="btn"
            aria-pressed={!trial}
            onClick={() => open(false)}
          >
            Local contract replay
          </button>
          <button
            className="btn"
            aria-pressed={trial}
            onClick={() => open(true)}
          >
            BSC Testnet trial
          </button>
        </div>
        {trial ? <Participant /> : <Replay />}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
