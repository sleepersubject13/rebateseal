import { useState } from "react";
import { Receipt } from "../../components/Frame";
import { message } from "../../lib/domain";
import { asHash, balances, inspectTransaction } from "../../lib/monitor";
import { checkAcl, type Snapshot } from "../../lib/gateway";
import { handles } from "../../lib/private";
import { periods } from "../../chain";
import rows from "../demo/receipts.json";
import type { Hex } from "viem";

export function Account({ s }: { s: Snapshot }) {
  const [result, set] = useState(""),
    [busy, wait] = useState(false);
  async function read(acl: boolean) {
    if (!s.account || busy) return;
    wait(true);
    set("");
    try {
      if (acl) {
        const entries = [...new Set(handles(s).map((e) => e.h))];
        for (let i = 0; i < entries.length; i += 2)
          await Promise.all(entries.slice(i, i + 2).map((h) => checkAcl(s, h)));
        set(
          entries.length +
            " encrypted records checked at block " +
            s.number +
            ". The pool and your address have access. Public decryption is off. No values opened.",
        );
      } else {
        const a = await balances(s.account, s.number);
        set(
          a.gas +
            " tBNB · " +
            a.balance +
            " USDCMock · Wrapper allowance " +
            a.allowance +
            " USDCMock at block " +
            s.number +
            ". Wrapped balances are encrypted.",
        );
      }
    } catch (e) {
      set(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="account">
      <h3>Connected address</h3>
      <code>{s.account}</code>
      <p>
        Check public gas, mock assets and allowance. The RPC provider sees your
        address when you request these checks.
      </p>
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => read(false)}>
          Check assets
        </button>
        {s.role !== "Public" && Object.keys(s.fields).length > 0 && (
          <button className="btn" disabled={busy} onClick={() => read(true)}>
            Verify my access
          </button>
        )}
      </div>
      <p role="status">{busy ? "Checking public records…" : result}</p>
    </section>
  );
}
export function Monitor({ s }: { s: Snapshot }) {
  const p = periods.find((p) => p.pool === s.pool);
  const [value, edit] = useState<string>(s.tx),
    [result, set] = useState(""),
    [busy, wait] = useState(false),
    [hash, show] = useState<Hex>();
  async function run(input = value) {
    if (busy) return;
    wait(true);
    set("");
    show(undefined);
    try {
      const h = asHash(input.trim());
      show(h);
      set(await inspectTransaction(h, s));
    } catch (e) {
      set(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section className="sheet pane workflow">
      <h2>Transaction tracker</h2>
      <p>
        Check the creation receipt or any direct call to this pool.
        Confirmations show block inclusion. Payment amounts remain encrypted.
      </p>
      <form
        className="trace"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label>
          Transaction hash
          <input
            required
            spellCheck={false}
            autoComplete="off"
            value={value}
            disabled={busy}
            onChange={(e) => {
              edit(e.target.value);
              set("");
              show(undefined);
            }}
          />
        </label>
        <button className="btn primary" disabled={busy}>
          {busy ? "Checking…" : "Check transaction"}
        </button>
      </form>
      <div role="status">
        {result && (
          <p>
            {result} {hash && <Receipt hash={hash} />}
          </p>
        )}
      </div>
      <details>
        <summary>
          {p
            ? "Recorded period history · " +
              (p.last - p.first + 1) +
              " transactions"
            : "Pool activity"}
        </summary>
        {p && (
          <ol aria-label="Transactions" tabIndex={0} className="history">
            {rows.slice(p.first - 1, p.last).map((r) => (
              <li key={r.hash}>
                {["setOperator", "confidentialTransfer"].includes(
                  r.operation,
                ) ? (
                  <b>{r.operation}</b>
                ) : (
                  <button
                    type="button"
                    className="lookup"
                    disabled={busy}
                    onClick={() => {
                      edit(r.hash);
                      void run(r.hash);
                      document
                        .querySelector(".trace")
                        ?.scrollIntoView({ block: "center" });
                    }}
                  >
                    {r.operation}
                  </button>
                )}
                <span>Block {r.block}</span>
                <Receipt hash={r.hash} />
              </li>
            ))}
          </ol>
        )}
        <a
          className="link"
          target="_blank"
          rel="noreferrer"
          href={
            "https://testnet.bscscan.com/address/" + s.pool + "#transactions"
          }
        >
          View all pool transactions on BscScan ↗
        </a>
      </details>
    </section>
  );
}
