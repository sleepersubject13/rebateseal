# Reproduce a settlement

The hosted website works without a wallet. **Compare Solidity runs** shows five precomputed local runs. To choose your own inputs and execute the contract, use the participant workspace below. The same workspace has a separate, opt-in BSC Testnet trial for four independent accounts.

## Local contract replay

Use Foundry 1.10.1, Solidity 0.8.27, Node 26.13.1 and npm 11.20.0. Start from the public repository root.

```sh
forge soldeer install
forge build
forge test --match-contract 'DisclosureBoundariesTest|ParticipantReplayTest' -vv
cd app
npm ci --ignore-scripts
npm run replay
npm run participant
```

Open [the local participant workspace](http://127.0.0.1:4107/). The server binds only to IPv4 loopback. Do not expose or proxy it. The first screen uses no wallet or RPC. **Run local settlement** executes the actual Solidity pool in Foundry with Zama's test host, local identities and a mock token. The test host simulates confidential operations and advances time. All sample values are visible. This is a functional contract test without real ciphertext confidentiality or blockchain receipts.

Try these variations. A has a shipment of 5,500. Each additional distributor reports 1,000. The local supplier deposits 3,200.

| Sales for A | Reports | Payment behavior | A paid | A unpaid | Supplier statement | Returned | Left in pool |
|---|---|---|---:|---:|---|---:|---:|
| 6,000 | Three | Half then remainder | 2,200 | 0 | 2,600 | 600 | 0 |
| 6,000 | A alone | Half then remainder | 2,200 | 0 | Withheld | 0 | 1,000 |
| 6,000 | Three | Neither attempt pays A | 0 | 2,200 | Withheld | 0 | 2,800 |
| 0 | None | Full | 0 | 0 | 0 | 3,200 | 0 |

The last column is test instrumentation. A supplier has no general permission to see the pool balance. The contract checks the actual transfer receipts even when the transaction succeeds. To reproduce all five website records, run `npm run replay` in `app/`. A mismatch exits with an error. For a direct test run, set the following optional synthetic inputs at the repository root.

```sh
REBATE_SAMPLE=6000 REBATE_REPORTS=1 REBATE_FILL=1 forge test --offline --match-contract ParticipantReplayTest -vv
```

The report count runs from zero to three in A, B, C order. Fill modes 0, 1, 2 and 3 mean full, half then the rest, zero then the rest, and zero on both attempts. Amounts in the test log use six decimals. The value 18446744073709551615 marks a withheld statement.

## Independent BSC Testnet trial

**This option can send real testnet transactions.** The [December 31, 2026 trial](https://www.youtube.com/watch?v=z3UxjRAJJEg) used four wallets to complete a settlement on BSC Testnet, from funding verification through private receipt checks. Your trial creates a new period on the existing chain 97 factory. The demo accounts and historical periods are excluded. Use dedicated, empty test addresses, no real assets and only synthetic data.

1. Use four separate browser profiles or devices with their own loopback server and an injected EIP-1193 wallet. Each participant controls one account. Select BSC Testnet, chain 97. Each must have tBNB for fees. The 0.2 gwei legacy bid, gas caps and 10% simulation headroom are enforced by the client. A gas price above the bid blocks preparation. The client never distributes gas. Use a recent desktop Chromium browser with Web Locks and WASM.
2. Choose **BSC Testnet trial**. Read the data notice. Select **Connect one test account**. Share exactly one address per profile. Never supply keys to the app. A hidden tab, account change, network change or disconnect ends the session. Keep each page in its own visible window during requests.
3. Agree on a new public code of 8–16 ASCII letters or digits. The key is the text `Trial/` followed by the code, right-padded to 32 bytes. The supplier enters the code, leaves the creation hash empty and chooses **Check supplier setup**. For each step select **Prepare**, inspect the simulated call and then choose **Review in wallet**. Check the active address, chain, destination, method, data, nonce, gas and zero native value. Reject any discrepancy. No batch approvals are requested.
4. The supplier mints 1,400 USDCMock, approves exactly that amount to the registered wrapper and wraps it for the same account. Each action is separate. Confirm the wrap receipt. A balance handle alone cannot establish the amount wrapped. Use only a new supplier account. The trial funds the 3,500 capped units at the highest rate.
5. Enter the three distributor addresses in order. Check caps of 1,500, 1,000 and 1,000 units and the three UTC deadlines. Create the pool and share its confirmed factory transaction hash and the trial code with the other participants. The deadlines use the preparation block time. Any participant can check the hash in **Live Testnet → Find pool**.
6. The supplier records each encrypted shipment, authorizes only this pool until the funding cutoff and funds 1,400 cUSDCMock. Fund before minute 30. Confirm the signed public coverage result before minute 35. A false result cancels reporting. If time expires, refresh to check the expiry path. A short deposit or failed proof cannot be repaired by a second deposit.
7. From minute 35 until minute 65, each distributor loads the trial code and creation hash, checks the roster and reports sales once. Example synthetic inputs are shipments of 1,500, 1,000, 1,000 and reports of 1,200, 1,000, 999. With full payment, the expected rebates are 240, 200 and 0. The total is 440 and the expected return is 960. These are example calculations only.
8. The supplier reloads the period after the closing deadline, closes reporting and processes all three slots. Wait until the displayed resume time, refresh and start the second pass. Process all three again, seal and attempt the first return. Wait for the second 60-second interval, refresh and attempt the second return. The client uses four confirmations including inclusion. A normal fresh run comprises 21 supplier requests and three distributor requests before decryption.
9. Each participant reloads the completed period and requests their own result. Verify the wallet shows a direct, single-pool, one-day Zama permit on chain 97. A permit covers all readable handles for that pool during its lifetime. Local display clears after 30 seconds or on session loss. Closing the page does not revoke the permit. Check due, paid and unpaid separately. A missing statement on cancellation differs from a withheld statement after sealing.

**Stop on an uncertain wallet outcome.** A wallet can broadcast before returning a hash. Do not submit a duplicate. Check wallet activity and BscScan. The client keeps only a public request marker in local storage until receipt reconciliation. An unresolved marker blocks further sends in that profile. Preserve it for reconciliation. A rejected prompt is distinct from a lost response. Use the public ledger to inspect confirmed state. A browser lock covers that browser profile only. Never operate one account from competing profiles.

## Dependencies and limits

The browser SDK encrypts quantities for the importing pool and sender. Zama services must accept the input proofs, provide the public funding proof and answer authorized result requests. The pinned SDK also needs narrowly filtered public key metadata reads on Sepolia. The filter allows a network check and five registry reads. It passes no wallet or settlement requests to that network. Do not proceed if those metadata reads are outside your permitted scope. Only BSC Testnet can host the trial or receive a wallet request.

The public RPC and relayer see network metadata. Deadlines, addresses, caps and calls are public. All or part of the mock deposit can remain locked. A released extreme total can determine individual rebates. See the repository README for the disclosure examples. No real funding, dispute resolution, mainnet support or production assurance is provided.
