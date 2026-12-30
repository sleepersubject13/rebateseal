// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryLocal} from "./RecoveryLocal.sol";

/// @notice Document what the supplier sees when only one report qualifies.
contract StatementDisclosureTest is RecoveryLocal {
    function test_threeReportsOnePositiveRebateReleasesAggregate() public {
        ship(0, 5000);
        ship(1, 1000);
        ship(2, 1000);
        pull(B);
        confirm(true);
        vm.warp(terms.start);
        claim(0, 1000);
        claim(1, 999);
        claim(2, 0);
        process();
        returnsBoth();
        assertEq(owned(p.statement()), 200e6);
        assertEq(balanceOf(users[0].addr), 200e6);
        assertEq(balanceOf(users[1].addr), 0);
        assertEq(balanceOf(users[2].addr), 0);
        assertEq(owned(p.returned()), B - 200e6);
    }
}
