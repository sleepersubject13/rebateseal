// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryLocal} from "./RecoveryLocal.sol";
import {RecoveryFactory} from "../../src/recovery/RecoveryFactory.sol";
import {RecoveryPool as Pool} from "../../src/recovery/RecoveryPool.sol";
import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {externalEuint32, externalEuint64, euint64} from "encrypted-types/EncryptedTypes.sol";

/// @notice Public lifecycle, proof binding and immutable period boundaries.
contract LifecycleTest is RecoveryLocal {
    /// @dev Supplied input is deliberately unusable. The stage guard must fire first.
    function rejectClaim() internal {
        vm.prank(users[0].addr);
        vm.expectRevert(Pool.WrongStep.selector);
        p.submitSales(externalEuint32.wrap(0), hex"01");
    }

    /// @dev A second funding event would permit repeated balance probes.
    function rejectPull() internal {
        vm.prank(supplier.addr);
        vm.expectRevert(Pool.WrongStep.selector);
        p.fund(externalEuint64.wrap(0), hex"01");
    }

    /// @dev No ordinary payment or recovery may bypass its public barrier.
    function blocked() internal {
        vm.expectRevert(Pool.WrongStep.selector);
        p.close();
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(1, 0);
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(2, 0);
        vm.expectRevert(Pool.WrongStep.selector);
        p.startRetry();
        vm.expectRevert(Pool.WrongStep.selector);
        p.seal();
        vm.expectRevert(Pool.WrongStep.selector);
        p.attemptReturn(1);
        vm.expectRevert(Pool.WrongStep.selector);
        p.attemptReturn(2);
    }

    /// @dev Rejected terms leave the registry entry unused.
    function invalid() internal {
        vm.prank(supplier.addr);
        vm.expectRevert(Pool.InvalidTerms.selector);
        factory.create("invalid", terms);
        assertEq(factory.pools(supplier.addr, "invalid"), address(0));
    }

    /// @notice Distinct roster and strict deadline ordering are mandatory.
    function test_invalidTerms() public {
        terms.budget = 4800e6 - 1;
        invalid();
        terms.budget = B;
        terms.caps[0] = 0;
        invalid();
        terms.caps[0] = 6500;
        terms.distributors[0] = address(0);
        invalid();
        terms.distributors[0] = supplier.addr;
        invalid();
        terms.distributors[0] = terms.distributors[1];
        invalid();
        terms.distributors[0] = users[0].addr;
        uint64 f = terms.cutoff;
        terms.cutoff = uint64(block.timestamp);
        invalid();
        terms.cutoff = terms.start;
        invalid();
        terms.cutoff = f;
        terms.end = terms.start;
        invalid();
    }

    /// @notice No duplicate periods or cross-role writes.
    function test_wrongRoleOrPeriod() public {
        vm.prank(supplier.addr);
        vm.expectRevert(RecoveryFactory.DuplicatePeriod.selector);
        factory.create("demo", terms);
        vm.expectRevert(Pool.Unauthorized.selector);
        p.recordShipment(users[0].addr, externalEuint32.wrap(0), "");
        vm.prank(supplier.addr);
        vm.expectRevert(Pool.Unauthorized.selector);
        p.recordShipment(outsider.addr, externalEuint32.wrap(0), "");
        shipments();
        vm.prank(users[0].addr);
        vm.expectRevert(Pool.Unauthorized.selector);
        p.fund(externalEuint64.wrap(0), "");
        pull(B);
        confirm(true);
        vm.warp(terms.start);
        vm.prank(outsider.addr);
        vm.expectRevert(Pool.Unauthorized.selector);
        p.submitSales(externalEuint32.wrap(0), "");
    }

    /// @notice Missing and duplicate shipments cannot authorize a pull.
    function test_missingAndDuplicate() public {
        ship(0, 1000);
        ship(1, 2000);
        rejectPull();
        vm.prank(supplier.addr);
        vm.expectRevert(Pool.WrongStep.selector);
        p.recordShipment(users[0].addr, externalEuint32.wrap(0), hex"01");
    }

    /// @notice No-pull expiry never refunds donated tokens.
    function test_emptyExpiry() public {
        donate(address(p), B);
        shipments();
        blocked();
        vm.warp(terms.cutoff - 1);
        vm.expectRevert(Pool.WrongStep.selector);
        p.expire();
        vm.warp(terms.cutoff);
        rejectPull();
        p.expire();
        assertTrue(p.stage() == Pool.Stage.ExpiredEmpty);
        rejectOtherStages();
        vm.warp(terms.end + 1);
        blocked();
        rejectPull();
        rejectClaim();
        vm.expectRevert(Pool.WrongStep.selector);
        p.expire();
        assertEq(balanceOf(address(p)), B);
    }

    /// @notice Last valid pull time, proof deadline and claim bounds are distinct.
    function test_windows() public {
        shipments();
        vm.warp(terms.cutoff - 1);
        pull(B);
        rejectPull();
        vm.warp(terms.start - 1);
        vm.expectRevert(Pool.WrongStep.selector);
        p.expire();
        confirm(true);
        rejectClaim();
        vm.warp(terms.start);
        claim(0, 1000);
        rejectClaim();
        vm.warp(terms.end - 1);
        claim(1, 0);
        vm.expectRevert(Pool.WrongStep.selector);
        p.close();
        vm.warp(terms.end);
        vm.prank(users[2].addr);
        vm.expectRevert(Pool.WrongStep.selector);
        p.submitSales(externalEuint32.wrap(0), hex"01");
        vm.expectRevert(Pool.WrongStep.selector);
        p.expire();
        p.close();
        assertTrue(p.stage() == Pool.Stage.Pass1);
    }

    /// @notice After cutoff, neither late shipment nor late deposit is allowed.
    function test_cutoffPlusOne() public {
        vm.warp(terms.cutoff + 1);
        vm.prank(supplier.addr);
        vm.expectRevert(Pool.WrongStep.selector);
        p.recordShipment(users[0].addr, externalEuint32.wrap(0), hex"01");
        rejectPull();
        p.expire();
    }

    /// @notice A valid but late proof cannot reopen a cancelled period.
    function test_expiredPending() public {
        shipments();
        pull(B);
        (bool ok, bytes memory proof) = decryptPublicWithSignatures(p.fundedOk());
        assertTrue(ok);
        vm.warp(terms.start);
        rejectClaim();
        vm.expectRevert(Pool.WrongStep.selector);
        p.confirmFunding(ok, proof);
        p.expire();
        rejectOtherStages();
        vm.warp(terms.start + 1);
        vm.expectRevert(Pool.WrongStep.selector);
        p.confirmFunding(ok, proof);
        rejectClaim();
        returnsBoth();
        assertTrue(p.returnOrigin() == Pool.Stage.CancelledExpired);
        assertEq(owned(p.returned()), B);
        assertEq(euint64.unwrap(p.statement()), 0);
    }

    /// @notice Signed answers are both value-bound and single-use.
    function test_invalidProofAndReplay() public {
        shipments();
        pull(B);
        blocked();
        (bool ok, bytes memory proof) = decryptPublicWithSignatures(p.fundedOk());
        vm.expectRevert();
        p.confirmFunding(false, proof);
        vm.expectRevert();
        p.confirmFunding(true, hex"01");
        p.confirmFunding(ok, proof);
        vm.expectRevert(Pool.WrongStep.selector);
        p.confirmFunding(ok, proof);
        rejectPull();
    }

    /// @notice Even a full balance cannot validate a partial supplier deposit.
    function test_giftAndPartialPull() public {
        donate(address(p), B);
        shipments();
        limitNext(100);
        pull(B);
        confirm(false);
        assertEq(owned(p.credit()), 100);
        rejectOtherStages();
        rejectPull();
        vm.warp(terms.start);
        rejectClaim();
        returnsBoth();
        blocked();
        assertTrue(p.returnOrigin() == Pool.Stage.CancelledFailed);
        assertEq(owned(p.returned()), 100);
        assertEq(balanceOf(address(p)), B);
    }

    /// @notice A full request from an empty wallet cannot recover a gift.
    function test_noSupplierFunds() public {
        token.seed(supplier.addr, 0);
        shipments();
        pull(B);
        donate(address(p), B);
        confirm(false);
        returnsBoth();
        assertEq(owned(p.returned()), 0);
        assertEq(balanceOf(address(p)), B);
    }

    /// @notice Gifts from before deployment through after termination remain isolated.
    function test_donationsAndOversizedPull() public {
        address predicted = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        donate(predicted, 1);
        p = create("predicted");
        assertEq(address(p), predicted);
        shipments();
        pull(type(uint64).max);
        confirm(true);
        assertEq(owned(p.credit()), B);
        sales();
        close();
        pay(1, 0);
        donate(address(p), 2);
        pay(1, 1);
        pay(1, 2);
        retry();
        payAll(2);
        seal();
        recover(1);
        donate(address(p), 4);
        vm.warp(p.resumeAt());
        recover(2);
        donate(address(p), 8);
        assertEq(owned(p.returned()), 2160e6);
        assertEq(balanceOf(address(p)), 15);
        blocked();
    }

    /// @notice Wait boundaries, duplicate slots, stale calls and terminal replays.
    function test_barriers() public {
        openPayments();
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(1, 3);
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(2, 0);
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(0, 0);
        pay(1, 0);
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(1, 0);
        pay(1, 1);
        vm.expectRevert(Pool.WrongStep.selector);
        p.seal();
        pay(1, 2);
        vm.warp(p.resumeAt() - 1);
        blocked();
        retry();
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(1, 0);
        pay(2, 2);
        vm.expectRevert(Pool.WrongStep.selector);
        p.pay(2, 2);
        vm.expectRevert(Pool.WrongStep.selector);
        p.seal();
        pay(2, 0);
        pay(2, 1);
        vm.expectRevert(Pool.WrongStep.selector);
        p.attemptReturn(1);
        seal();
        vm.expectRevert(Pool.WrongStep.selector);
        p.seal();
        vm.expectRevert(Pool.WrongStep.selector);
        p.attemptReturn(2);
        recover(1);
        vm.warp(p.resumeAt() - 1);
        blocked();
        vm.warp(p.resumeAt() + 1);
        recover(2);
        blocked();
        assertTrue(p.returnOrigin() == Pool.Stage.Sealed);
    }

    /// @notice Another period's proof, grants, balances and membership cannot be reused.
    function test_isolationAndCrossProof() public {
        shipments();
        pull(B);
        (, bytes memory proof) = decryptPublicWithSignatures(p.fundedOk());
        Pool first = p;
        terms.distributors[0] = outsider.addr;
        p = create("other");
        shipments();
        pull(B);
        vm.expectRevert();
        p.confirmFunding(true, proof);
        confirm(true);
        assertFalse(FHE.isAllowed(first.credit(), address(p)));
        assertFalse(FHE.isAllowed(p.credit(), address(first)));
        bytes32 peer = euint64.unwrap(TOKEN.confidentialBalanceOf(address(p)));
        Pool second = p;
        p = first;
        terms.distributors[0] = users[0].addr;
        confirm(true);
        vm.warp(terms.start);
        vm.prank(users[0].addr);
        vm.expectRevert(Pool.Unauthorized.selector);
        second.submitSales(externalEuint32.wrap(0), hex"01");
        sales();
        process();
        returnsBoth();
        assertEq(balanceOf(address(second)), B);
        assertEq(euint64.unwrap(TOKEN.confidentialBalanceOf(address(second))), peer);
        assertTrue(second.stage() == Pool.Stage.Funded);
        assertEq(second.distributors(0), outsider.addr);
    }

    /// @notice Each unavailable transition rejects before processing data or calling the asset.
    function test_stageMatrix() public {
        rejectOtherStages();
        shipments();
        pull(B);
        rejectOtherStages();
        confirm(true);
        rejectOtherStages();
        close();
        rejectOtherStages();
        payAll(1);
        rejectOtherStages();
        retry();
        rejectOtherStages();
        payAll(2);
        rejectOtherStages();
        seal();
        rejectOtherStages();
        recover(1);
        rejectOtherStages();
        vm.warp(p.resumeAt());
        recover(2);
        rejectOtherStages();
    }

    /// @dev Check every mutator whose source stage is absent, leaving time checks to boundary tests.
    function rejectOtherStages() private {
        Pool.Stage s = p.stage();
        if (s != Pool.Stage.Setup) {
            rejectPull();
            vm.prank(supplier.addr);
            vm.expectRevert(Pool.WrongStep.selector);
            p.recordShipment(users[0].addr, externalEuint32.wrap(0), hex"01");
        }
        if (s != Pool.Stage.Pending) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.confirmFunding(true, "");
        }
        if (s != Pool.Stage.Pending && s != Pool.Stage.Setup) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.expire();
        }
        if (s != Pool.Stage.Funded) {
            rejectClaim();
            vm.expectRevert(Pool.WrongStep.selector);
            p.close();
        }
        if (s != Pool.Stage.Pass1) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.pay(1, 0);
        }
        if (s != Pool.Stage.Pass2) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.pay(2, 0);
        }
        if (s != Pool.Stage.RetryWait) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.startRetry();
        }
        if (s != Pool.Stage.Ready) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.seal();
        }
        if (s != Pool.Stage.Sealed && s != Pool.Stage.CancelledFailed && s != Pool.Stage.CancelledExpired) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.attemptReturn(1);
        }
        if (s != Pool.Stage.ReturnWait) {
            vm.expectRevert(Pool.WrongStep.selector);
            p.attemptReturn(2);
        }
    }

    /// @notice A valid input proof for another period or sender must fail.
    function test_boundReports() public {
        fund();
        Pool peer = create("other");
        vm.warp(terms.start + 1);
        (externalEuint32 h, bytes memory proof) = encryptUint32(5, address(peer), users[0].addr);
        vm.prank(users[0].addr);
        vm.expectRevert();
        p.submitSales(h, proof);
        (h, proof) = encryptUint32(5, address(p), users[1].addr);
        vm.prank(users[0].addr);
        vm.expectRevert();
        p.submitSales(h, proof);
        claim(0, 5);
        vm.warp(terms.end + 1);
        p.close();
        payAll(1);
        vm.warp(p.resumeAt() + 1);
        p.startRetry();
    }
}
