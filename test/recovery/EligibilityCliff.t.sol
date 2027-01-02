// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {RecoveryLocal} from "./RecoveryLocal.sol";
import {RecoveryPool as Pool} from "../../src/recovery/RecoveryPool.sol";

contract EligibilityCliffTest is RecoveryLocal {
    /// @notice The same sales report can land in different tiers after both limits apply.
    function test_upperTierUsesEligibleUnits() public {
        terms.caps = [uint32(5000), 5000, 4999];
        terms.budget = 6000e6;
        p = create("upper tier eligibility");
        ship(0, 5000);
        ship(1, 4999); // B falls short on shipments.
        ship(2, 5000); // C falls short on the public cap.
        pull(terms.budget);
        confirm(true);
        vm.warp(terms.start);
        for (uint8 i; i < 3; i++) claim(i, 5000);
        process();
        returnsBoth();

        for (uint8 i; i < 3; i++) {
            Pool.Record memory r = p.record(users[i].addr);
            uint64 expected = i == 0 ? 2000e6 : 999_800_000;
            assertEq(decrypt(r.eligible, address(p), users[i].key), i == 0 ? 5000 : 4999);
            assertEq(decrypt(r.bps, address(p), users[i].key), i == 0 ? 400 : 200);
            assertEq(decrypt(r.paid, address(p), users[i].key), expected);
            assertEq(balanceOf(users[i].addr), expected);
        }
        assertEq(owned(p.statement()), 3_999_600_000);
        assertEq(owned(p.returned()), 2_000_400_000);
        assertEq(balanceOf(address(p)), 0);
    }
}
