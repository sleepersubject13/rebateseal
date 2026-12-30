import { checkReceipts, periods, snapshot, runtime } from "./src/chain.ts";
import receipts from "./src/app/demo/receipts.json" with { type: "json" };
const signal = AbortSignal.timeout(120000);
for (const p of periods) {
  const { block, tag } = await snapshot(p, signal);
  await runtime(p, tag, signal);
  console.log(
    p.title,
    block,
    "runtime, registry, wrapper, budget, stage, origin and shipment ACL matched",
  );
}
console.log(
  await checkReceipts(receipts, signal, () => {}),
  "historical receipts matched on chain 97. No decryption.",
);
