import { useEffect, useState } from "react";
import { checkReceipts, periods, snapshot } from "../../chain";
import receipts from "./receipts.json";
import { Icon } from "../../components/Frame";

export default function Check({
  period,
}: {
  period: (typeof periods)[number];
}) {
  const [busy, setBusy] = useState(""),
    [info, setInfo] = useState(""),
    [count, setCount] = useState("");
  const [controller] = useState(() => new AbortController());
  useEffect(() => () => controller.abort(), [controller]);
  async function run(kind: "state" | "receipts") {
    if (busy) return;
    const say = kind === "state" ? setInfo : setCount;
    setBusy(kind);
    say("Checking…");
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(kind === "state" ? 18000 : 65000),
      ]);
      if (kind === "state") {
        const { block } = await snapshot(period, signal);
        say(
          "Block " +
            block +
            " · Registry, wrapper and budget match. " +
            (period.returnOrigin === "Sealed" ? "Sealed" : "Funding failed") +
            " → both return attempts used. Zama ACL for A’s shipment matches. The supplier and pool have access. A, B, C and the public do not.",
        );
      } else {
        const n = await checkReceipts(receipts, signal, (i) =>
          say("Checked " + i + " of 54…"),
        );
        say(
          n +
            " of 54 matched across all three cases and setup. Hash, block, sender, destination, success, gas and price checked.",
        );
      }
    } catch (e) {
      say(
        e instanceof Error && e.message === "Mismatch"
          ? "Public data differs from the recording. Inspect the explorer links."
          : "Cannot verify chain 97. Retry or use the explorer links. Recorded data remains available.",
      );
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="live sheet">
      <div>
        <h2>Check BSC Testnet</h2>
        <p>
          Read the selected pool and a Zama permission, or verify the full
          transaction history. Neither check decrypts amounts.
        </p>
        <small>
          On request, bsc-testnet.bnbchain.org sees your IP and public queries.
        </small>
      </div>
      <div className="checks">
        <button disabled={!!busy} onClick={() => run("state")}>
          <Icon name="refresh" size={16} />
          Check testnet state
        </button>
        <button disabled={!!busy} onClick={() => run("receipts")}>
          <Icon name="file" size={16} />
          Verify all 54 receipts
        </button>
      </div>
      <div role="status">
        {info && <p>{info}</p>}
        {count && <p>{count}</p>}
      </div>
    </section>
  );
}
