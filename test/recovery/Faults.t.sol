// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryLocal} from "./RecoveryLocal.sol";
import {AdversarialToken as Double} from "./AdversarialToken.sol";
import {RecoveryPool as Pool} from "../../src/recovery/RecoveryPool.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";

/// @notice Adversarial wrapper behavior, recovery bounds and debt retention.
contract FaultsTest is RecoveryLocal {
    /// @dev A and C succeed, B gets a limited first fill.
    function interrupted(uint64 first) internal {
        openPayments();
        pay(1, 0);
        limitNext(first);
        pay(1, 1);
        pay(1, 2);
        retry();
    }

    /// @notice Retrying 440 after a 100 fill must request only 340.
    function test_partialThenComplete() public {
        interrupted(100e6);
        Pool.Record memory first = p.record(users[1].addr);
        assertEq(plaintextOf(first.unpaid), 340e6);
        assertFalse(plaintextOf(first.paidInFull));
        payAll(2);
        seal();
        returnsBoth();
        Pool.Record memory last = p.record(users[1].addr);
        assertEq(euint64.unwrap(first.due), euint64.unwrap(last.due));
        assertEq(plaintextOf(last.receipts[1]), 340e6);
        assertEq(plaintextOf(last.paid), 440e6);
        assertTrue(plaintextOf(last.paidInFull));
        assertEq(owned(p.returned()), 2160e6);
    }

    /// @notice A zero retry consumes the slot but preserves the unpaid debt and reserve.
    function test_partialThenZero() public {
        interrupted(100e6);
        limitNext(0);
        pay(2, 1);
        pay(2, 0);
        pay(2, 2);
        seal();
        withheld();
        Pool.Record memory r = p.record(users[1].addr);
        assertEq(decrypt(r.paid, address(p), users[1].key), 100e6);
        assertEq(decrypt(r.unpaid, address(p), users[1].key), 340e6);
        assertFalse(decrypt(r.paidInFull, address(p), users[1].key));
        assertEq(plaintextOf(p.paidTotal()), 2500e6);
        assertEq(balanceOf(address(p)), 2500e6);
    }

    /// @notice Two zero fills against a positive rebate cannot enable recovery.
    function test_zeroTwice() public {
        interrupted(0);
        limitNext(0);
        pay(2, 1);
        pay(2, 2);
        pay(2, 0);
        seal();
        withheld();
        Pool.Record memory r = p.record(users[1].addr);
        assertEq(plaintextOf(r.unpaid), 440e6);
        assertFalse(plaintextOf(r.paidInFull));
    }

    /// @notice Vary both fills and both return caps. Balance always covers unpaid debt plus gifts.
    function testFuzz_conservation(uint32 a, uint32 b, uint32 x, uint32 y, uint16 gift, uint8 order) public {
        uint64 first = uint64(a) % 440000001;
        uint64 second = uint64(b) % 440000001;
        interrupted(first);
        donate(address(p), gift);
        for (uint8 j; j < 3; j++) {
            uint8 i = uint8((uint256(order) + j) % 3);
            if (i == 1) limitNext(second);
            pay(2, i);
        }
        seal();
        uint64 moved = first + second > 440e6 ? 440e6 : first + second;
        uint64 total = 2400e6 + moved;
        uint64 dueBack = moved == 440e6 ? 2160e6 : 0;
        assertEq(plaintextOf(p.paidTotal()), total);
        assertEq(owned(p.statement()), moved == 440e6 ? total : WITHHELD);
        assertEq(owned(p.entitlement()), dueBack);
        limitNext(x);
        recover(1);
        vm.warp(p.resumeAt());
        limitNext(y);
        recover(2);
        uint64 expected = uint64(x) + y > dueBack ? dueBack : uint64(x) + y;
        assertEq(owned(p.returned()), expected);
        assertEq(owned(p.unreturned()), dueBack - expected);
        assertEq(balanceOf(address(p)), B + gift - total - expected);
        assertGe(balanceOf(address(p)), uint64(gift) + 440e6 - moved);
    }

    /// @notice A partial return and failed retry leave a supplier receivable, never a third slot.
    function test_partialReturnsCannotRepeat() public {
        fund();
        sales();
        process();
        limitNext(1000e6);
        recover(1);
        assertEq(owned(p.unreturned()), 1160e6);
        vm.warp(p.resumeAt());
        limitNext(1060e6);
        recover(2);
        assertEq(owned(p.unreturned()), 100e6);
        assertEq(balanceOf(address(p)), 100e6);
        vm.expectRevert(Pool.WrongStep.selector);
        p.attemptReturn(3);
    }

    /// @notice Second attempt cannot pay the original entitlement again even with excess donations.
    function test_returnOnlyResidual() public {
        fund();
        sales();
        process();
        limitNext(1000e6);
        recover(1);
        donate(address(p), B);
        vm.warp(p.resumeAt());
        recover(2);
        assertEq(owned(p.returnReceipts(1)), 1160e6);
        assertEq(owned(p.returned()), 2160e6);
        assertEq(balanceOf(address(p)), B);
    }

    /// @notice An impossible deposit receipt latches the fault even with a full balance.
    function test_badDeposit() public {
        shipments();
        token.next(Double.Mode.Impossible, 0, "");
        pull(B);
        confirm(false);
        returnsBoth();
        assertTrue(plaintextOf(p.fault()));
        assertEq(owned(p.depositReceipt()), type(uint64).max);
        assertEq(owned(p.credit()), 0);
        assertEq(owned(p.returned()), 0);
    }

    /// @notice An out-of-range zero retry must suppress release even after full first payments.
    function test_badRetryBlocksOtherwiseClearPeriod() public {
        openPayments();
        payAll(1);
        retry();
        token.next(Double.Mode.Impossible, 0, "");
        payAll(2);
        seal();
        withheld();
        assertEq(plaintextOf(p.paidTotal()), 2840e6);
        assertTrue(plaintextOf(p.fault()));
    }

    /// @notice An impossible payment cannot wrap the sum or allow subsequent positive movements.
    function test_badPayment() public {
        openPayments();
        pay(1, 0);
        token.next(Double.Mode.Impossible, 0, "");
        pay(1, 1);
        pay(1, 2);
        retry();
        payAll(2);
        seal();
        withheld();
        assertEq(plaintextOf(p.paidTotal()), 2160e6);
        assertEq(balanceOf(users[2].addr), 0);
        assertEq(plaintextOf(p.record(users[1].addr).receipts[0]), type(uint64).max);
    }

    /// @notice A dishonest return cannot revoke a statement or authorize another positive call.
    function test_badReturn() public {
        fund();
        sales();
        process();
        donate(address(p), B);
        token.next(Double.Mode.Impossible, 0, "");
        returnsBoth();
        assertTrue(plaintextOf(p.fault()));
        assertEq(owned(p.returnReceipts(0)), type(uint64).max);
        assertEq(owned(p.returnReceipts(1)), 0);
        assertEq(owned(p.returned()), 0);
        assertEq(owned(p.statement()), 2840e6);
        assertEq(balanceOf(address(p)), B);
    }

    /// @notice Wrapper reverts leave a slot available and cannot skip the pass barrier.
    function test_revertedSlotCanResume() public {
        openPayments();
        token.next(Double.Mode.Fail, 0, "");
        vm.expectRevert(Double.Refused.selector);
        p.pay(1, 1);
        assertEq(p.mask(), 0);
        token.next(Double.Mode.Normal, 0, "");
        pay(1, 2);
        pay(1, 0);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(Pool.WrongStep.selector);
        p.startRetry();
        pay(1, 1);
        retry();
        payAll(2);
        seal();
        returnsBoth();
        reconcileDemo();
    }

    /// @notice Missing pull receipt restores setup and the supplier's funds.
    function test_missingPullReceipt() public {
        shipments();
        token.next(Double.Mode.Missing, 0, "");
        (externalEuint64 h, bytes memory proof) = encryptUint64(B, address(p), supplier.addr);
        vm.prank(supplier.addr);
        vm.expectRevert(Pool.MissingReceipt.selector);
        p.fund(h, proof);
        assertTrue(p.stage() == Pool.Stage.Setup);
        assertEq(balanceOf(supplier.addr), 2 * B);
    }

    /// @notice A reverted return rolls back its stage and token changes.
    function test_returnRevertRollsBack() public {
        fund();
        sales();
        process();
        token.next(Double.Mode.Fail, 0, "");
        vm.expectRevert(Double.Refused.selector);
        p.attemptReturn(1);
        assertTrue(p.stage() == Pool.Stage.Sealed);
        token.next(Double.Mode.Normal, 0, "");
        returnsBoth();
        assertEq(owned(p.returned()), 2160e6);
    }

    /// @notice Without a shared guard a malicious token could enter a different open slot.
    function test_reentrantPayment() public {
        openPayments();
        token.next(Double.Mode.Reenter, 0, abi.encodeCall(p.pay, (1, 1)));
        pay(1, 0);
        assertTrue(token.reentryBlocked());
        assertEq(p.mask(), 1);
    }
}
