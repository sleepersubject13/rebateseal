# BSC Testnet execution and verification

## December 31, 2026 | Four-wallet trial

One supplier and three distributors used the [participant workspace](PARTICIPANTS.md#independent-bsc-testnet-trial) to settle a new period on BSC Testnet (chain 97). They used separate wallets, synthetic sales and mock tokens. The [recording](https://www.youtube.com/watch?v=z3UxjRAJJEg&t=131s) shows the private receipts after both payment passes and both supplier return attempts.

| Reported sales (units) | Eligible units | Rebate rate | Paid (cUSDCMock) | Outstanding |
|---:|---:|---:|---:|---:|
| 999 | 999 | 0% | 0 | 0 |
| 1,000 | 1,000 | 2% | 200 | 0 |
| 1,200 | 1,200 | 2% | 240 | 0 |

At 1,000 units, the 2% rebate applied to all eligible sales. The [side-by-side receipts](https://www.youtube.com/watch?v=z3UxjRAJJEg&t=146s) show why one more sale changed the rebate by 200 tokens.

The supplier's private statement reconciled the full **1,400 cUSDCMock** deposit. Distributors received 440 in the first pass. The first return sent 960 back to the supplier, leaving zero unreturned. The second payment pass and final return moved zero.

The [pool creation transaction](https://testnet.bscscan.com/tx/0xdc436a03419626cf0c436864fe0bf935ebe7ac3beb8806218422a1d904a82c3a) identifies this period on BSC Testnet. The figures above come from private reads made separately with each participant's wallet. The public explorer does not show those decrypted amounts.

## December 26, 2026 | SDK runs

The **Verify all 54 receipts** check covers only the three cases and shared setup below. The December 31 trial is separate.

On December 26, 2026, an SDK client submitted [54 successful transactions](RECEIPTS.md) on chain 97 using synthetic inputs and mock tokens. Four transactions set up the contracts and assets. The remaining 50 covered three settlement periods. Total gas usage was 41,818,325 at 0.2 gwei per gas, for a fee of 0.008363665 tBNB. The count excludes simulated reverts.

| Case | Transactions | Outcome from authorized reads | Allowed reads | Denied reads |
|---|---:|---|---:|---:|
| Q4 settlement | 21 | The supplier deposited 5,000 tokens. Distributors received 2,840 in total and the supplier recovered 2,160. | 47 | 233 |
| Short funding | 10 | The supplier deposited 1 against a budget of 2. A donation of 2 left the credit unchanged. Claims stayed closed. The supplier recovered 1 and the donation remained locked. | 14 | 71 |
| One report | 19 | The pool withheld the statement and blocked recovery. No individual amount is published. | 45 | 225 |

The client compared authorized decryptions with expected values and checked that unauthorized requests failed. Five wallets made 635 read attempts across 127 scopes, including repeated checks. The table summarizes the results of that run. It excludes raw decryption outputs and authorizations. Public receipts cannot reproduce those decryptions.

## Public checks

The [reader](../app/src/chain.ts) uses the [deployment manifest](../deployments/bsc-testnet.json) and [recorded transactions](../app/src/app/demo/receipts.json). Explore contacts the public RPC only when you request a check. Live Testnet reads on entry and refreshes the current period every 30 seconds while visible.

**Check testnet state** reads the chain ID and block height, then queries the selected pool at that block. It compares the factory entry, stage, return origin, wrapper, budget and distributor A's cap. It also checks the access control list for A's capped shipment. The pool and supplier have access, the three distributors lack access and public decryption is disabled. This check covers one encrypted value per pool.

**Verify all 54 receipts** compares transaction hashes, blocks, execution status, senders, destinations or deployment addresses, gas usage and effective gas prices. For each pool creation, it also checks the emitting factory, supplier, period key and pool address in the event log.

Both checks rely on the RPC provider. If it times out, throttles requests or rejects batches, inspect the individual transactions on BscScan using the receipt index.

## Live Testnet

The [permission inspector](../app/src/lib/permissions.ts) checks one selected record for the pool, supplier, three distributors and public decryption. It samples direct grants. It cannot identify every possible reader, prove actual decryption or rule out inference.

The [tracker](../app/src/lib/monitor.ts) checks a selected pool call against its block hash and transaction list. Confirmations count the inclusion block. The tracker calls three or more confirmations confirmed. The period ledger separately uses a block three behind the current tip. The recorded transaction list remains static. Wrapper operations link to BscScan separately.

## Runtime bytecode

After [building locally](../README.md#local-installation), run `node check-build.mjs` from the repository root. This checks the compiled runtime hashes, compiler offsets for immutable values and the receipt index without contacting the network.

For a live comparison, run `cd app && npm run verify` from the root. The verifier hashes the deployed factory runtime directly. For each pool it first verifies the supplier, budget and three timestamps at every compiler-reported offset. It then replaces those values with the compiler's zero placeholders and compares the SHA-256 hash with the manifest.

## Reading settlement results

A successful transaction establishes that the call completed. The token receipt determines how much moved. The pool waits at least 60 seconds between payment passes and between return attempts. A zero transfer still consumes an attempt. The terminal stage `AttemptsEnded` records that both return attempts ran. Debt or unreturned credit can remain.

When the [disclosure conditions](../README.md#confidentiality-model) fail, the pool uses `type(uint64).max` as the withheld statement marker and sets the return entitlement to zero. A cancellation before claims open follows a separate path based on validated supplier credit. The pool has no general balance withdrawal function.
