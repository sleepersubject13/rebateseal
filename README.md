# RebateSeal

RebateSeal calculates distributor rebates on encrypted sales and shipment quantities using Zama fully homomorphic encryption (FHE). The contracts run on BNB Smart Chain Testnet with mock tokens. The web app lets you inspect recorded settlements, check public contract state and try the calculation locally.

[Open RebateSeal](https://rebateseal.pages.dev/) · [Live Testnet](https://rebateseal.pages.dev/live/) · [Watch the BSC Testnet demo](https://www.youtube.com/watch?v=z3UxjRAJJEg) · [Run a settlement](docs/PARTICIPANTS.md) · [Judge walkthrough](docs/JUDGES.md) · [Testnet evidence](docs/EVIDENCE.md) · [Hosting](docs/HOSTING.md)

**Explore RebateSeal** presents three recorded settlements and a separate interactive simulation. **Live Testnet** reads the deployed contracts, compares Zama permissions and tracks confirmed transactions. A wallet is optional for role and balance checks. Neither public route requests signatures or submits transactions.

**Participant workspace** runs the Solidity pool on a local FHEVM test host with user-selected sales and payment outcomes. A separate opt-in BSC Testnet trial prepares Zama inputs, wallet calls and scoped private reads for four fresh accounts. The client and test fixtures are included in this repository. On December 31, 2026, one supplier and three distributors completed a settlement using four wallets on BSC Testnet. Private receipts accounted for the full 1,400 mock tokens deposited. Distributors received 440 in rebates, and the supplier recovered the remaining 960.

## The business problem

A supplier needs to limit rebates to the units it shipped. A distributor wants to claim the rebate without disclosing demand for its products. Publishing the payout can expose the same information when the rate schedule is public. RebateSeal computes the rebate on encrypted inputs and restricts access to the resulting amounts.

## How settlement works

1. The supplier opens a period for three distributors, sets public shipment caps and reserves enough to pay the highest rate on every capped unit.
2. The supplier records encrypted shipments and deposits confidential tokens. A signed public funding result confirms whether the credited deposit equals the budget and the pool balance covers it. An unsolicited transfer cannot make up a short deposit.
3. Each distributor can report sales once during the claim window. The pool takes the minimum of reported sales, recorded shipments and the public cap.
4. After reporting closes, the pool calculates each rebate and records the amount actually transferred. A second pass retries only the unpaid balance. The pool then determines what the supplier can learn and recover.

The base price is 10 mock tokens per unit. The rate applies to **all eligible units**. It is zero below 1,000 units, 2% from 1,000 through 4,999, and 4% from 5,000. For example, 6,000 reported sales against 5,500 shipped and a cap of 6,000 yield a rebate of 5,500 × 10 × 4% = 2,200 tokens.

## Architecture

[RecoveryFactory](src/recovery/RecoveryFactory.sol) creates one [RecoveryPool](src/recovery/RecoveryPool.sol) per supplier and period key. The pool enforces deadlines, evaluates encrypted comparisons and transfers [confidential tokens](src/interfaces/IConfidentialUSDC.sol). The [Explore client](app/src/main.tsx) loads recorded results locally. The [live client](app/src/live.tsx) reads a [verified snapshot](app/src/lib/gateway.ts) three blocks behind the tip. It checks the factory event, bytecode, wrapper configuration, observer count, deadlines and stage before displaying the ledger.

![Data flow from encrypted inputs through settlement to each reader](docs/architecture.svg)

The [SDK adapter](app/src/lib/encryption.mts) binds encrypted quantities to the importing pool and sender. It takes an authorized session from its caller and checks cancellation before and after encryption. The [loopback client](app/src/participant/page.tsx) uses it for shipments, funding and sales. Its [transaction checks](app/src/participant/execute.ts) and [SDK integration](app/src/participant/crypto.ts) run in the participant browser. The static pages exclude the signing, proof and decryption transports. See the [execution diagram](docs/execution.svg).

## Confidentiality model

- **Distributors** can decrypt their own sales, eligible units, rate, rebate, transfer receipts and outstanding balance.
- **The supplier** can decrypt capped shipments, deposit and recovery records, and a filtered statement. The pool retains the running payment total.
- **Public observers** can see participants, caps, deadlines, activity, encrypted handles, the funding decision and lifecycle events.

The pool withholds the final total if it detects an accounting fault or any unpaid debt. The pool also requires either zero reports or three reports with at least 1,000 capped shipment units per distributor. Whenever it withholds the total, it also blocks recovery. A refund could reveal the withheld amount by subtraction. A withheld statement is distinct from a zero payout.

### What a total can reveal

A supplier may infer individual payments without a direct grant. Suppose all three shipment caps are 1,000 units. A distributor can receive either zero or 200. A supplier statement of 600 therefore identifies each payment as 200. It establishes at least 1,000 reported units for each distributor, while sales above the cap remain ambiguous. A zero total also identifies all three payments, although reported sales can differ below the threshold. A total of 200 alone leaves three possible recipients.

[Disclosure tests](test/recovery/DisclosureBoundaries.t.sol) exercise these cases without changing the contract. Withholding reduces some inferences. The rule does not guarantee anonymity, hide participation or protect against all auxiliary information. A distributor who reports more than the eligible quantity may also learn its capped shipment from the eligible result.

## Local installation

Tested with Foundry 1.10.1, Solidity 0.8.27, Node.js 26.13.1 and npm 11.20.0. Check `forge --version` first and use 1.10.1 for this reproduction. With Forge 1.7.1 the local FHE test host raised HCUTransactionDepthLimitExceeded during settlement tests. Run these commands from the repository root. The build and local tests require no wallet, RPC credentials or environment file.

```sh
forge soldeer install
forge build
(cd app && npm ci --ignore-scripts && npm run build)
```

Start the preview with `cd app && npm run preview`. Open [the local app](http://127.0.0.1:8080/), [the demo route](http://127.0.0.1:8080/demo/) or [Live Testnet](http://127.0.0.1:8080/live/). Select **Try the local simulation** to explore the rate thresholds and payment retries. The simulation uses visible samples and local arithmetic. It skips waiting periods and makes no network calls.

For static hosting, serve `app/dist` at the HTTPS origin root and apply the generated `_headers` rules. The optional network checks require a browser with `AbortSignal.any` and `AbortSignal.timeout`.

For a local end-to-end contract run, use `cd app && npm run participant` from the root and open [the participant workspace](http://127.0.0.1:4107/). Choose **Run local settlement**. The [participant guide](docs/PARTICIPANTS.md) describes inputs, test doubles and the separate four-account trial. Do not expose the loopback server to the network.

## Running tests

Run the test suites from the repository root after building.

```sh
forge test
node check-build.mjs
(cd app && npx playwright install chromium && npm test && npm run replay && npm run test:participant)
```

The [Solidity tests](test/recovery) use a local token double to exercise settlement, permissions and transfer failures. [The build check](check-build.mjs) compares runtime hashes, immutable offsets and the receipt index with the recorded deployment. The frontend suite checks the SDK boundary, accounting, receipt status, wallet permissions, account switching, mobile layouts and accessibility with axe-core. Local browser tests use intercepted network requests and synthetic providers. No wallet extension is required. The replay command checks all five recorded local cases. The participant browser tests exercise two scenarios with four isolated profiles each. Each run checks rejected prompts, per-account nonces and 24 accepted mock requests using substituted chain and SDK responses. The equal-sales fixture pays 600 and returns 800. The [documented trial](test/recovery/DocumentedTrial.t.sol) pays 440 and returns 960. Foundry checks the arithmetic independently of the browser fixtures. Run the tests serially with loopback port 4107 free.

## Testnet deployments

The [chain 97 manifest](deployments/bsc-testnet.json) lists the factory, three pools, token contracts, access control contract and period parameters. The factory address is `0x59c92a4f736a858ba80b9ba73982f57ef72904af`.

Select **Check testnet state** for a pool and a sample shipment permission, or **Verify all 54 receipts** for the December 26 SDK runs. The [December 31 wallet trial](docs/EVIDENCE.md#december-31-2026--four-wallet-trial) is separate. To include deployed bytecode checks, run `cd app && npm run verify` from the repository root. Opening Live Testnet also starts public reads and refreshes the selected snapshot every 30 seconds while visible. These reads expose your IP address and public queries to `bsc-testnet.bnbchain.org`.

## Historical execution evidence

The [December 31 trial receipts](docs/EVIDENCE.md#december-31-2026--four-wallet-trial) show the rebate threshold in action. One distributor reported 999 eligible units and earned no rebate. Another reported 1,000 and received 200 mock tokens. [Compare the two receipts in the video](https://www.youtube.com/watch?v=z3UxjRAJJEg&t=146s).

On December 26, 2026, an SDK client executed three synthetic cases on BSC Testnet. In the Q4 case, authorized reads confirmed that 2,840 of 5,000 mock tokens went to distributors and 2,160 returned to the supplier. The other cases demonstrate short funding and statement withholding.

The [receipt index](docs/RECEIPTS.md) documents public execution. The [verification notes](docs/EVIDENCE.md) distinguish those records from the amounts and permissions checked through user decryption.

## Limitations

Shipment caps cannot establish whether goods were shipped or sold. Timing, public caps and aggregate totals can support inferences about individual payments. Unpaid debt, withholding or exhausted return attempts can lock funds. Settlement depends on the token contract, Zama services, timely proof delivery and callers advancing the pool. This unaudited prototype uses synthetic data and mock assets only. It has no dispute resolution mechanism. The loopback client requires a compatible SDK, active public key material, relayer service, current permit format and a wallet that honors the reviewed transaction fields. See the [protocol changelog](https://docs.zama.org/protocol/changelog) before changing SDK versions. Testnet and stable SDK releases may differ.

## Before any production use

This build supports chain 97 only. Real assets would require independent review of the contracts and wallet integration, verified sales and shipment inputs, dispute handling, a recovery policy for locked funds, and a disclosure model tested against inference. Operational monitoring would need to cover proof availability, wrapper changes and settlement deadlines.

## Dependencies and acknowledgements

The [Soldeer lockfile](soldeer.lock) pins Zama fhevm-solidity 0.14.9 and fhevm-forge 0.14.1 (BSD-3-Clause-Clear), encrypted-types 0.0.4 (MIT) and forge-std 1.11.0 (MIT or Apache-2.0).

The [frontend lockfile](app/package-lock.json) pins Zama SDK 3.10.0 (BSD-3-Clause-Clear), viem 2.58.15 (MIT) and axe-core 4.10.3 (MPL-2.0). It also records React, React DOM and Scheduler (MIT), IBM Plex fonts (OFL 1.1), esbuild (MIT), TypeScript and Playwright (Apache-2.0). The site includes runtime license notices in `notices.txt`.

### Provenance

RebateSeal builds on Zama's [fhevm-foundry-template](https://github.com/zama-ai/fhevm-foundry-template/tree/da6b0f7bb6b05136b67ec28792888b4cd6984729) and used Zama Skills guidance (revision `4d94cc0`). The contracts and receipt data trace to revision `bb980ad9103f77feb5a60678bb580cba91830ae7`. The Explore client derives from revision `194a46337c39c6c04b0a23ac3156ee6448a32ebb`.

## License

[BSD 3-Clause Clear License](LICENSE). Dependencies retain their respective licenses.
