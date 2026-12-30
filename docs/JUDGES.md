# Judge walkthrough

Allow about three minutes. No wallet, gas, faucet or operator access is required. The public routes are also available in the [local preview](../README.md#local-installation).

1. Open **Explore RebateSeal**. In Q4, the recorded deposit equals aggregate rebates plus returns. Open **Transaction receipts** for the 21 calls in this period and **Shared setup** for the four initial transactions. The [evidence notes](EVIDENCE.md) explain where the amounts came from.
2. Select **Short funding**. The donation increased the balance without increasing supplier credit. Switch to **One report**. Releasing a refund could disclose a payment by subtraction. The statement was withheld and supplier recovery blocked.
3. Choose **Try the local simulation**. Compare 999 with 1,000 units. At 6,000 reported units the shipment ceiling limits eligibility to 5,500. Choose **Half** to retry the residual. Compare **Distributor A** and **Supplier**, then finish returns. Repeat with **Neither pass** and a positive rebate to leave an unpaid balance. These are visible browser calculations with simulated access rules.
4. Open **Live Testnet**. A confirmed block and the verified pool ledger should appear. Select distributor A and inspect **Capped shipment**, then **Reported sales**. Among the five checked addresses the shipment grants include the supplier and pool. For the sale, expect distributor A and the pool. No values are decrypted.
5. Select **Check transaction** to inspect creation. Expand the period history and select a payment call for block inclusion, gas and event details. Try **Find pool** with a creation hash from the [manifest](../deployments/bsc-testnet.json). After both return attempts, inspect the recovery basis. The terminal state alone cannot prove a payout.

## Reproduce the result

Open **Compare Solidity runs**. Choose **Partial payment** and **A alone**. The same 2,200 paid to A leads to a different supplier result when only A reports. Select **No reports** to distinguish a released zero from withholding. Run `npm run replay` in the installed app to reproduce the five outputs. The [participant workspace](PARTICIPANTS.md) also accepts your own local samples.

The [disclosure tests](../test/recovery/DisclosureBoundaries.t.sol) check a second limit. With three caps of 1,000 and a total of 600, the supplier can deduce that all three earned 200. No grant to the underlying payment records is needed for that conclusion.

## Optional wallet checks

Use an injected EIP-1193 browser wallet on BSC Testnet, chain ID 97. Share only a test account. The site checks the chain before requesting addresses. Select among the addresses returned by the wallet. Changing the wallet account or network, or hiding the tab, clears the session. Disconnecting the tab leaves wallet site permissions unchanged.

A new address has public access. **Check assets** reads public tBNB, USDCMock and the wrapper allowance. Registered participants can verify grants to their own encrypted records. **Prepare a new supplier period** validates terms and checks the registry. Previews cannot publish a transaction. The RPC operator sees requests and visitor IP addresses.

## Execution boundary

A new settlement needs one supplier, three distinct distributors, gas and mock assets. The supplier wraps USDCMock, authorizes the pool temporarily and deposits cUSDCMock. Each participant must use their own address. Run the separate loopback client from the public source for a trial with fresh test accounts. It never runs on the hosted origin. The recorded on-chain settlements ran through an SDK client. The new participant workflow has been tested with intercepted transactions and simulated SDK replies only.

If an RPC check fails, verify the network and clock, refresh once, then use the [explorer links](RECEIPTS.md). Recorded cases and local practice remain available during RPC outages.
