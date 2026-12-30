// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {RecoveryLocal} from "./RecoveryLocal.sol";

/// @notice Reproduce the example in docs/PARTICIPANTS.md with the local test host.
contract DocumentedTrialTest is RecoveryLocal {
    function test_documentedTrialReconciles() public {
        terms.caps = [uint32(1500), 1000, 1000];
        terms.budget = 1400e6;
        p = create("documented trial");
        ship(0, 1500);
        ship(1, 1000);
        ship(2, 1000);
        pull(terms.budget);
        confirm(true);
        vm.warp(terms.start);
        claim(0, 1200);
        claim(1, 1000);
        claim(2, 999);
        process();
        returnsBoth();
        assertEq(balanceOf(users[0].addr), 240e6);
        assertEq(balanceOf(users[1].addr), 200e6);
        assertEq(balanceOf(users[2].addr), 0);
        assertEq(owned(p.statement()), 440e6);
        assertEq(owned(p.returned()), 960e6);
        assertEq(balanceOf(address(p)), 0);
    }
}
