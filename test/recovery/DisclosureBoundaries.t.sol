// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {RecoveryLocal} from "./RecoveryLocal.sol";
import {RecoveryPool} from "../../src/recovery/RecoveryPool.sol";
import {FHE} from "@fhevm/solidity/lib/FHE.sol";

/// @notice A grant controls decryption. A released sum can still determine individual amounts.
contract DisclosureBoundariesTest is RecoveryLocal {
    function settleThree(uint32 a, uint32 b, uint32 c) private {
        terms.caps = [uint32(1000), 1000, 1000];
        terms.budget = 1200e6;
        p = create("three equal ceilings");
        for (uint8 i; i < 3; ++i) ship(i, 1000);
        pull(terms.budget);
        confirm(true);
        vm.warp(terms.start);
        claim(0, a);
        claim(1, b);
        claim(2, c);
        process();
        returnsBoth();
        FHE.cleanTransientStorage();
        assertFalse(FHE.isAllowed(p.paidTotal(), supplier.addr));
        assertFalse(FHE.isPubliclyDecryptable(p.statement()));
        for (uint8 i; i < 3; ++i) {
            RecoveryPool.Record memory r = p.record(users[i].addr);
            assertFalse(FHE.isAllowed(r.sales, supplier.addr));
            assertFalse(FHE.isAllowed(r.eligible, supplier.addr));
            assertFalse(FHE.isAllowed(r.paid, supplier.addr));
            assertEq(decrypt(r.unpaid, address(p), users[i].key), 0);
        }
    }

    function test_maximumIdentifiesPaymentsButNotUncappedSales() public {
        settleThree(1000, 1250, 4000);
        assertEq(owned(p.statement()), 600e6);
        assertEq(owned(p.returned()), 600e6);
        for (uint8 i; i < 3; ++i) {
            RecoveryPool.Record memory r = p.record(users[i].addr);
            assertEq(decrypt(r.paid, address(p), users[i].key), 200e6);
            assertEq(decrypt(r.eligible, address(p), users[i].key), 1000);
        }
        assertEq(decrypt(p.record(users[2].addr).sales, address(p), users[2].key), 4000);
    }

    function test_zeroStatementIdentifiesZeroPaymentsButNotZeroSales() public {
        settleThree(0, 998, 999);
        assertEq(owned(p.statement()), 0);
        assertEq(owned(p.returned()), 1200e6);
        for (uint8 i; i < 3; ++i) {
            assertEq(decrypt(p.record(users[i].addr).paid, address(p), users[i].key), 0);
        }
    }

    function test_intermediateTotalInDifferentSlots() public {
        settleThree(1000, 0, 0);
        assertEq(owned(p.statement()), 200e6);
        assertEq(decrypt(p.record(users[0].addr).paid, address(p), users[0].key), 200e6);
        assertEq(decrypt(p.record(users[1].addr).paid, address(p), users[1].key), 0);
    }

    function test_sameTotalWithDifferentRecipient() public {
        settleThree(0, 1000, 0);
        assertEq(owned(p.statement()), 200e6);
        assertEq(decrypt(p.record(users[0].addr).paid, address(p), users[0].key), 0);
        assertEq(decrypt(p.record(users[1].addr).paid, address(p), users[1].key), 200e6);
    }
}
