// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ebool, euint32, euint64, externalEuint32, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {IConfidentialUSDC} from "../interfaces/IConfidentialUSDC.sol";

/// @notice Testnet custody for one period. Progress never certifies payment.
contract RecoveryPool is ZamaBscConfig {
    /// @notice AttemptsEnded only records consumption of both return slots.
    enum Stage {
        Setup,
        Pending,
        ExpiredEmpty,
        Funded,
        CancelledFailed,
        CancelledExpired,
        Pass1,
        RetryWait,
        Pass2,
        Ready,
        Sealed,
        ReturnWait,
        AttemptsEnded
    }

    /// @notice Public limits in token base units, Unix seconds and shipped units.
    struct Terms {
        uint64 budget;
        uint64 cutoff;
        uint64 start;
        uint64 end;
        address[3] distributors;
        uint32[3] caps;
    }

    /// @notice Supplier reads shipment only. Distributor reads the remaining encrypted fields.
    struct Record {
        uint32 cap;
        euint32 shipped;
        euint32 sales;
        euint32 eligible;
        euint64 bps;
        euint64 due;
        euint64[2] receipts;
        euint64 paid;
        euint64 unpaid;
        ebool paidInFull;
    }
    /// @notice Public lifecycle metadata only.
    event Advanced(Stage stage);
    /// @notice A payment attempt finished. Its outcome is confidential.
    event Attempted(uint8 indexed pass, uint8 indexed slot);
    /// @notice Uninitialized wrapper receipt.
    error MissingReceipt();
    /// @notice Reserved supplier statement outside the range of any payment sum.
    uint64 public constant WITHHELD = type(uint64).max;
    /// @notice Minimum spacing between passes and between return attempts.
    uint256 public constant DELAY = 60;
    /// @notice Invalid participant, time range or insufficient liability coverage.
    error InvalidTerms();
    /// @notice Unauthorized caller or unregistered payee.
    error Unauthorized();
    /// @notice Wrong stage, missing shipment, duplicate action or invalid window.
    error WrongStep();
    /// @notice Fixed BSC testnet wrapper.
    IConfidentialUSDC public constant TOKEN = IConfidentialUSDC(0xbD875FBC6048461f703691793049Da082CeF9e78);
    /// @notice Sole shipper and only permitted return destination.
    address public immutable supplier;
    /// @notice Minimum balance in micro-cUSDC.
    uint64 public immutable budget;
    /// @notice Exclusive funding deadline.
    uint64 public immutable cutoff;
    /// @notice Exclusive proof deadline and inclusive claim opening.
    uint64 public immutable start;
    /// @notice Exclusive claim cutoff.
    uint64 public immutable end;
    /// @notice Current public lifecycle.
    Stage public stage;
    /// @notice Only public reveal, bound to a single balance snapshot.
    ebool public fundedOk;
    /// @notice Original token handle retained independently of validated credit.
    euint64 public depositReceipt;
    /// @notice Accepted supplier deposit excluding gifts.
    euint64 public credit;
    /// @notice Pool-only aggregate of validated transfers, never granted to the supplier.
    euint64 public paidTotal;
    /// @notice Pool-only sticky fault on impossible receipts.
    ebool public fault;
    /// @notice Supplier-only sum or WITHHELD, absent on cancellation.
    euint64 public statement;
    /// @notice Frozen supplier return limit.
    euint64 public entitlement;
    /// @notice Encrypted receipts in attempt order.
    euint64[2] public returnReceipts;
    /// @notice Actual validated returns.
    euint64 public returned;
    /// @notice Remaining supplier entitlement, even after both attempts.
    euint64 public unreturned;
    /// @notice Original Sealed or cancellation stage preserved through returns.
    Stage public returnOrigin;
    /// @notice Public fixed roster.
    address[3] public distributors;
    /// @notice Three bits for attempted slots in this pass.
    uint8 public mask;
    /// @notice Next eligible time in either wait state.
    uint256 public resumeAt;
    mapping(address => Record) private records;
    uint8 private shipments;
    uint8 private claims;
    bool private busy;

    /// @notice Reserve the top rate on every capped unit, using wide public arithmetic.
    constructor(address shipper, Terms memory t) {
        if (
            (block.chainid != 97 && block.chainid != 31337) || shipper == address(0) || shipper == address(this)
                || t.cutoff <= block.timestamp || t.start <= t.cutoff || t.end <= t.start
        ) revert InvalidTerms();
        supplier = shipper;
        cutoff = t.cutoff;
        budget = t.budget;
        start = t.start;
        end = t.end;
        uint256 liability = 0;
        for (uint256 i; i < 3; i++) {
            address d = t.distributors[i];
            uint32 cap = t.caps[i];
            if (d == address(0) || d == shipper || d == address(this) || records[d].cap != 0 || cap == 0) {
                revert InvalidTerms();
            }
            distributors[i] = d;
            records[d].cap = cap;
            liability += uint256(cap) * 400_000;
        }
        if (liability > t.budget) revert InvalidTerms();
        fault = FHE.asEbool(false);
        FHE.allowThis(fault);
        paidTotal = FHE.asEuint64(0);
        FHE.allowThis(paidTotal);
        returned = FHE.asEuint64(0);
        FHE.allowThis(returned);
    }

    /// @dev Retain each handle and grant exactly one participant a read.
    function share(euint64 value, address reader) private returns (euint64) {
        FHE.allowThis(value);
        FHE.allow(value, reader);
        return value;
    }

    /// @dev Preserve raw receipts but mask impossible amounts before any addition.
    function validate(euint64 actual, euint64 requested, address party) private returns (euint64) {
        if (!FHE.isInitialized(actual)) revert MissingReceipt();
        share(actual, party);
        fault = FHE.or(fault, FHE.gt(actual, requested));
        FHE.allowThis(fault);
        return FHE.select(fault, FHE.asEuint64(0), actual);
    }

    /// @dev Avoid wrapping even on an invalid accounting path.
    function residual(euint64 limit, euint64 moved) private returns (euint64) {
        return FHE.sub(limit, FHE.min(limit, moved));
    }

    /// @notice Return identifiers, never plaintext.
    function record(address d) external view returns (Record memory) {
        return records[d];
    }
    /// @dev Serialize token interactions.
    modifier guarded() {
        if (busy) revert WrongStep();
        busy = true;
        _;
        busy = false;
    }

    /// @dev Record each public transition once.
    function advance(Stage next) private {
        stage = next;
        emit Advanced(next);
    }

    /// @notice Bind a supplier shipment to its public ceiling before funding.
    function recordShipment(address d, externalEuint32 input, bytes calldata proof) external guarded {
        Record storage r = records[d];
        if (msg.sender != supplier || r.cap == 0) revert Unauthorized();
        if (stage != Stage.Setup || block.timestamp >= cutoff || FHE.isInitialized(r.shipped) || proof.length == 0) {
            revert WrongStep();
        }
        r.shipped = FHE.min(FHE.fromExternal(input, proof), r.cap);
        FHE.allowThis(r.shipped);
        FHE.allow(r.shipped, supplier);
        shipments++;
    }

    /// @notice Pull once from supplier and request public verification of actual coverage.
    function fund(externalEuint64 input, bytes calldata proof) external guarded {
        if (msg.sender != supplier) revert Unauthorized();
        if (stage != Stage.Setup || shipments != 3 || block.timestamp >= cutoff || proof.length == 0) {
            revert WrongStep();
        }
        advance(Stage.Pending);
        euint64 request = FHE.min(FHE.fromExternal(input, proof), budget);
        FHE.allowTransient(request, address(TOKEN));
        depositReceipt = TOKEN.confidentialTransferFrom(supplier, address(this), request);
        credit = share(validate(depositReceipt, request, supplier), supplier);
        // Preexisting gifts can never make a short pull qualify.
        fundedOk = FHE.and(FHE.eq(credit, budget), FHE.ge(TOKEN.confidentialBalanceOf(address(this)), budget));
        FHE.allowThis(fundedOk);
        FHE.makePubliclyDecryptable(fundedOk);
    }

    /// @notice Anyone can relay the signed result for the stored funding predicate.
    function confirmFunding(bool ok, bytes calldata proof) external guarded {
        if (stage != Stage.Pending || block.timestamp >= start) revert WrongStep();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(fundedOk);
        FHE.checkSignatures(handles, abi.encode(ok), proof);
        if (ok) advance(Stage.Funded);
        else freeze(Stage.CancelledFailed, credit);
    }

    /// @notice Only periods that never enabled sales can expire.
    function expire() external guarded {
        if (stage == Stage.Setup && block.timestamp >= cutoff) advance(Stage.ExpiredEmpty);
        else if (stage == Stage.Pending && block.timestamp >= start) freeze(Stage.CancelledExpired, credit);
        else revert WrongStep();
    }

    /// @notice Claim once with encrypted sales bound to the sender and pool.
    function submitSales(externalEuint32 input, bytes calldata proof) external guarded {
        Record storage r = records[msg.sender];
        if (r.cap == 0) revert Unauthorized();
        if (
            stage != Stage.Funded || block.timestamp < start || block.timestamp >= end || !FHE.isInitialized(r.shipped)
                || FHE.isInitialized(r.sales) || proof.length == 0
        ) revert WrongStep();
        claims++;
        r.sales = FHE.fromExternal(input, proof);
        FHE.allowThis(r.sales);
        FHE.allow(r.sales, msg.sender);
    }

    /// @notice Anyone can close after the deadline.
    function close() external guarded {
        if (stage != Stage.Funded || block.timestamp < end) revert WrongStep();
        advance(Stage.Pass1);
    }

    /// @notice Open all three retry slots together after the waiting interval.
    function startRetry() external guarded {
        if (stage != Stage.RetryWait || block.timestamp < resumeAt) revert WrongStep();
        mask = 0;
        advance(Stage.Pass2);
    }

    /// @dev Calculate once. An absent report uses encrypted zero.
    function calculate(Record storage r, address d) private {
        euint32 sales = FHE.isInitialized(r.sales) ? r.sales : FHE.asEuint32(0);
        r.eligible = FHE.min(sales, r.shipped);
        FHE.allowThis(r.eligible);
        FHE.allow(r.eligible, d);
        euint64 lower = FHE.select(FHE.ge(r.eligible, 1000), FHE.asEuint64(200), FHE.asEuint64(0));
        r.bps = share(FHE.select(FHE.ge(r.eligible, 5000), FHE.asEuint64(400), lower), d);
        // 10,000,000 base units divided by 10,000 bps is exact.
        r.due = share(FHE.mul(FHE.mul(FHE.asEuint64(r.eligible), uint64(1000)), r.bps), d);
        r.paid = FHE.asEuint64(0);
        FHE.allowThis(r.paid);
    }

    /// @dev Authorize only the fresh fault-masked request for this transaction.
    function transferResidual(address to, euint64 remaining) private returns (euint64 actual, euint64 accepted) {
        euint64 request = FHE.select(fault, FHE.asEuint64(0), remaining);
        FHE.allowTransient(request, address(TOKEN));
        actual = TOKEN.confidentialTransfer(to, request);
        accepted = validate(actual, request, to);
    }

    /// @notice Attempt a roster slot once in the specified pass, even when nothing is due.
    function pay(uint8 pass, uint8 slot) external guarded {
        bool current = (pass == 1 && stage == Stage.Pass1) || (pass == 2 && stage == Stage.Pass2);
        if (!current || slot >= 3) revert WrongStep();
        uint8 bit = uint8(1) << slot;
        if (mask & bit != 0) revert WrongStep();
        mask |= bit;
        address d = distributors[slot];
        Record storage r = records[d];
        if (pass == 1) calculate(r, d);
        (euint64 actual, euint64 accepted) = transferResidual(d, pass == 1 ? r.due : r.unpaid);
        r.receipts[pass - 1] = actual;
        r.paid = share(FHE.add(r.paid, accepted), d);
        r.unpaid = share(residual(r.due, r.paid), d);
        r.paidInFull = FHE.and(FHE.gt(r.due, uint64(0)), FHE.eq(r.unpaid, uint64(0)));
        FHE.allowThis(r.paidInFull);
        FHE.allow(r.paidInFull, d);
        paidTotal = FHE.add(paidTotal, accepted);
        FHE.allowThis(paidTotal);
        emit Attempted(pass, slot);
        if (mask == 7) {
            if (pass == 1) resumeAt = block.timestamp + DELAY;
            advance(pass == 1 ? Stage.RetryWait : Stage.Ready);
        }
    }

    /// @notice Release a separate privacy-filtered statement without sharing the running sum.
    function seal() external guarded {
        if (stage != Stage.Ready) revert WrongStep();
        ebool clear = FHE.not(fault);
        ebool eligibleCohort = FHE.asEbool(claims == 3);
        for (uint256 i; i < 3; i++) {
            Record storage r = records[distributors[i]];
            clear = FHE.and(clear, FHE.eq(r.unpaid, uint64(0)));
            eligibleCohort = FHE.and(eligibleCohort, FHE.ge(r.shipped, uint32(1000)));
        }
        ebool release = FHE.and(clear, FHE.or(eligibleCohort, claims == 0));
        statement = share(FHE.select(release, paidTotal, FHE.asEuint64(WITHHELD)), supplier);
        freeze(Stage.Sealed, FHE.select(release, residual(credit, paidTotal), FHE.asEuint64(0)));
    }

    /// @dev Cancellation uses validated credit. No balance sweep exists.
    function freeze(Stage origin, euint64 limit) private {
        returnOrigin = origin;
        entitlement = share(limit, supplier);
        unreturned = entitlement;
        advance(origin);
    }

    /// @notice Consume a numbered return attempt exclusively to the original supplier.
    function attemptReturn(uint8 index) external guarded {
        bool first = stage == Stage.Sealed || stage == Stage.CancelledFailed || stage == Stage.CancelledExpired;
        if (index == 1 && first) {
            resumeAt = block.timestamp + DELAY;
            advance(Stage.ReturnWait);
        } else if (index == 2 && stage == Stage.ReturnWait && block.timestamp >= resumeAt) {
            advance(Stage.AttemptsEnded);
        } else {
            revert WrongStep();
        }
        (euint64 actual, euint64 accepted) = transferResidual(supplier, unreturned);
        returnReceipts[index - 1] = actual;
        returned = share(FHE.add(returned, accepted), supplier);
        unreturned = share(residual(entitlement, returned), supplier);
    }
}
