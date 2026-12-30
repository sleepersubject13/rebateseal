import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { getAddress, type Address, type Hex } from "viem";
import { Frame, Icon, short } from "../../components/Frame";
import {
  address,
  message,
  periodKey,
  requireValid,
  type Period,
} from "../../lib/domain";
import { periods, snapshot, type Snapshot } from "../../lib/gateway";
import { bounded, injected, type Provider } from "../../lib/wallet";
import Detail from "./Detail";
import { discover } from "../../lib/monitor";

type Wallet = {
  account: Address;
  accounts: Address[];
  chain: number;
  provider: Provider;
};
const names = ["Q4 settlement", "Short funding", "One report"];
export default function Workspace() {
  const [period, select] = useState(periods[0]),
    [custom, showCustom] = useState(false);
  const [wallet, setWallet] = useState<Wallet>(),
    [notice, notify] = useState(""),
    [connecting, setConnecting] = useState(false);
  const [data, setData] = useState<Snapshot>(),
    [error, setError] = useState(""),
    [revision, refresh] = useState(0);
  const [hidden, setHidden] = useState(false);
  const generation = useRef(0),
    pending = useRef(false);
  const active = wallet?.chain === 97 ? wallet : undefined;
  function invalidate() {
    generation.current++;
    pending.current = false;
    setConnecting(false);
    setData(undefined);
    setError("");
    refresh((n) => n + 1);
  }
  function disconnect(reason = "") {
    invalidate();
    setWallet(undefined);
    notify(reason);
  }
  useEffect(() => {
    function hide() {
      // A wallet handoff can freeze the page before React's next scheduled render.
      // Remove private DOM and unmount the session before returning to the browser.
      flushSync(() => {
        setHidden(true);
        setWallet(undefined);
        invalidate();
      });
    }
    function restore() {
      setHidden(document.hidden);
      invalidate();
    }
    function visibility() {
      if (document.hidden) hide();
      else restore();
    }
    function leave() {
      hide();
      setWallet(undefined);
    }
    document.addEventListener("freeze", leave);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      generation.current++;
      document.removeEventListener("freeze", leave);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (!wallet) return;
    const p = wallet.provider;
    const changed = () =>
      flushSync(() =>
        disconnect("Wallet changed. Reconnect to check permissions."),
      );
    p.on("accountsChanged", changed);
    p.on("chainChanged", changed);
    p.on("disconnect", changed);
    const timer = setInterval(() => {
      if (p !== injected()) changed();
    }, 500);
    return () => {
      clearInterval(timer);
      p.removeListener("accountsChanged", changed);
      p.removeListener("chainChanged", changed);
      p.removeListener("disconnect", changed);
    };
  }, [wallet]);
  async function connect() {
    if (pending.current) return;
    const id = generation.current;
    pending.current = true;
    setConnecting(true);
    notify("");
    try {
      const provider = injected();
      requireValid(
        provider?.on && provider.removeListener,
        "No injected wallet detected. Use a browser wallet on BSC Testnet for account checks or continue without one.",
      );
      requireValid(
        window.isSecureContext && window.top === window,
        "Use HTTPS or localhost in a separate tab.",
      );
      requireValid(
        Number(await bounded(provider.request({ method: "eth_chainId" }))) ===
          97,
        "Unsupported network. Switch to BSC Testnet (97) in your wallet and reconnect.",
      );
      if (
        id !== generation.current ||
        document.hidden ||
        provider !== injected()
      )
        return;
      const approved = await bounded(
        provider.request({ method: "eth_requestAccounts" }),
      );
      if (document.hidden || id !== generation.current) return;
      const accounts = await bounded(
        provider.request({ method: "eth_accounts" }),
      );
      const chain = Number(
        await bounded(provider.request({ method: "eth_chainId" })),
      );
      if (document.hidden || id !== generation.current) return;
      requireValid(
        chain === 97 &&
          provider === injected() &&
          Array.isArray(accounts) &&
          accounts.length > 0 &&
          accounts.length === approved.length &&
          accounts.every((a, i) => address(a) === address(approved[i])),
        "Wallet changed during connection. Select an account and reconnect.",
      );
      invalidate();
      setWallet({
        provider,
        account: getAddress(accounts[0]),
        accounts: accounts.map((a) => getAddress(a)),
        chain,
      });
    } catch (e) {
      if (id === generation.current) disconnect(message(e));
    } finally {
      if (id === generation.current) {
        pending.current = false;
        setConnecting(false);
      }
    }
  }
  useEffect(() => {
    if (hidden || custom) return;
    let current = true,
      previous: Snapshot | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function fetchState() {
      try {
        if (active) {
          const p = active.provider;
          const accounts = await bounded(
            p.request({ method: "eth_accounts" }),
            10000,
          );
          if (!current) return;
          if (
            !accounts[0] ||
            accounts.length !== active.accounts.length ||
            accounts.some((a, i) => getAddress(a) !== active.accounts[i]) ||
            p !== injected() ||
            Number(
              await bounded(p.request({ method: "eth_chainId" }), 10000),
            ) !== 97
          ) {
            if (current) disconnect("Reconnect to verify your wallet.");
            return;
          }
        }
        const next = await bounded(snapshot(period, active?.account), 30000);
        if (!current) return;
        requireValid(
          !previous || previous.number <= next.number,
          "Block height moved backwards. Refresh required.",
        );
        previous = next;
        setData(next);
        timer = setTimeout(fetchState, 30000);
      } catch (e) {
        if (current) {
          setData(undefined);
          setError(message(e));
        }
      }
    }
    void fetchState();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [period, revision, active, hidden, custom]);
  function pick(p: Period) {
    invalidate();
    select(p);
    showCustom(false);
  }
  return (
    <Frame live>
      <div className="pageTitle">
        <div>
          <h1>Live Testnet</h1>
          <p className="subtitle">
            Pool verification · BSC Testnet 97 · Read only
          </p>
        </div>
        <div className="actions">
          {wallet && (
            <label className="accountPicker">
              Account{" "}
              <select
                aria-label="Account"
                value={wallet.account}
                onChange={(e) => {
                  const account = wallet.accounts.find(
                    (a) => a === e.target.value,
                  );
                  if (account) {
                    invalidate();
                    setWallet({ ...wallet, account });
                  }
                }}
              >
                {wallet.accounts.map((account) => (
                  <option key={account} value={account}>
                    {short(account)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {wallet && (
            <button className="btn" onClick={() => disconnect()}>
              Disconnect
            </button>
          )}
          {!wallet && (
            <button
              className="btn primary"
              disabled={connecting}
              onClick={connect}
            >
              <Icon name="wallet" />
              {connecting ? "Waiting for wallet…" : "Connect wallet"}
            </button>
          )}
        </div>
      </div>
      <section className="liveHelp">
        <p>
          Inspect a pool, verify a receipt or check your wallet’s role. Reads
          use bsc-testnet.bnbchain.org, which sees your IP and public queries.
          No gas required.
        </p>
        <details>
          <summary>How to participate</summary>
          <p>
            Use an injected wallet on chain 97. Select one of the accounts you
            choose to share. You can also switch in your wallet and reconnect.
            Disconnect clears this tab, leaving wallet site permissions
            unchanged.
          </p>
          <p>
            Settlement requires a supplier, three distinct distributor addresses
            and tBNB for gas. The supplier wraps USDCMock into cUSDCMock. Use
            synthetic data only. For a fresh trial with separate test accounts,
            run npm run participant in the repository’s app directory. Read
            docs/PARTICIPANTS.md before using a wallet. This page cannot submit
            transactions or decrypt values.
          </p>
          <a className="link" href="/#replay">
            Compare local contract runs →
          </a>
        </details>
      </section>
      {notice && (
        <p className="callout" role="alert">
          {notice}
        </p>
      )}
      {wallet && !active && (
        <p className="callout" role="alert">
          Unsupported network. Switch to BSC Testnet and reconnect.
        </p>
      )}
      <div className="tabs chooser" role="group" aria-label="Live period">
        {periods.map((p, i) => (
          <button
            key={p.key}
            aria-pressed={!custom && period === p}
            onClick={() => pick(p)}
          >
            {names[i]}
          </button>
        ))}
        <button
          aria-pressed={custom || !periods.includes(period)}
          onClick={() => {
            invalidate();
            showCustom(true);
          }}
        >
          Find pool
        </button>
      </div>
      {custom ? (
        <Lookup key={revision} pick={pick} />
      ) : (
        <>
          <div className="row block">
            <span role="status" className="muted">
              {data
                ? "Block " +
                  data.number.toLocaleString("en-US") +
                  " · " +
                  new Date(Number(data.time) * 1000)
                    .toISOString()
                    .slice(11, 19) +
                  " UTC"
                : error
                  ? "Live read stopped"
                  : hidden
                    ? "Private view cleared"
                    : "Verifying pool and block…"}
            </span>
            <button className="btn" onClick={() => invalidate()}>
              <Icon name="refresh" size={16} />
              Refresh
            </button>
          </div>
          {error ? (
            <div role="alert" className="sheet pane">
              <h2>Live data unavailable</h2>
              <p>{error}</p>
              <p className="muted">
                No values loaded. Refresh to retry verification.
              </p>
            </div>
          ) : data && !hidden ? (
            <Detail
              key={[
                revision,
                data.pool,
                data.account,
                data.stage,
                data.mask,
                data.reported,
                data.operator,
                ...data.shipped,
                ...Object.values(data.fields).sort(),
              ].join("-")}
              s={data}
              provider={active?.provider}
            />
          ) : (
            <div className="pane sheet" aria-busy="true">
              <h2>Checking public state</h2>
              <p className="muted">
                Confirming the factory, token, observer count and period terms.
              </p>
            </div>
          )}
        </>
      )}
    </Frame>
  );
}
function Lookup({ pick }: { pick: (p: Period) => void }) {
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [lookupError, setLookupError] = useState("");
  const active = useRef(true);
  useEffect(
    () => () => {
      active.current = false;
    },
    [],
  );
  return (
    <>
      <form
        className="sheet pane workflow"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const hash = String(
            new FormData(e.currentTarget).get("creation"),
          ).trim();
          wait(true);
          fail("");
          try {
            const p = await bounded(discover(hash), 30000);
            if (active.current) pick(p);
          } catch (err) {
            if (active.current) fail(message(err));
          } finally {
            if (active.current) wait(false);
          }
        }}
      >
        <h2>Open a pool by creation receipt</h2>
        <p>
          Paste the public transaction hash from RecoveryFactory. The app checks
          its creation event, registry entry, code and terms.
        </p>
        <label>
          Factory transaction
          <input
            autoComplete="off"
            name="creation"
            required
            placeholder="0x…"
            disabled={busy}
          />
        </label>
        <button className="btn primary" disabled={busy}>
          {busy ? "Checking receipt…" : "Load from receipt"}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
      <details className="sheet pane workflow">
        <summary>Look up a supplier and period key</summary>
        <form
          className="form"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              const form = new FormData(e.currentTarget);
              const supplier = address(String(form.get("supplier")));
              const key = periodKey(String(form.get("key")));
              const known = periods.find(
                (p) => p.key === key && p.supplier === supplier,
              );
              if (known) return pick(known);
              const tx = String(form.get("tx"));
              requireValid(
                /^0x[0-9a-fA-F]{64}$/.test(tx) &&
                  /^\d+$/.test(String(form.get("block"))),
                "Provide the creation hash and block for an unlisted pool.",
              );
              pick({
                supplier,
                key,
                creation: BigInt(String(form.get("block"))),
                creationTx: tx.toLowerCase() as Hex,
              });
            } catch (err) {
              setLookupError(message(err));
            }
          }}
        >
          <h2>Look up a period</h2>
          <label>
            Supplier address
            <input name="supplier" required placeholder="0x…" />
          </label>
          <label>
            Period key
            <input name="key" required placeholder="Text or bytes32" />
          </label>
          <p>
            For unlisted periods, include the creation receipt so the factory
            event can be checked.
          </p>
          <label>
            Creation hash
            <input name="tx" placeholder="0x…" />
          </label>
          <label>
            Creation block
            <input name="block" inputMode="numeric" />
          </label>
          {lookupError && <p role="alert">{lookupError}</p>}
          <button disabled={busy} className="btn primary">
            Verify pool
          </button>
        </form>
      </details>
    </>
  );
}
