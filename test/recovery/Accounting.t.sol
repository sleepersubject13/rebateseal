// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryLocal} from "./RecoveryLocal.sol";

/// @notice Validate actual movement independently of requested values.
contract AccountingTest is RecoveryLocal {
    /// @notice Full lifecycle and measurements for Q4.
    function test_costsAndActualTransfers() public {
        traceCosts = true;
        p = create("meter");
        fund();
        sales();
        process();
        returnsBoth();
        reconcileDemo();
        assertEq(balanceOf(address(p)), 0);
        assertEq(balanceOf(supplier.addr), B + 2160e6);
        assertEq(token.calls(), 9);
    }

    /// @notice No claims still execute six zero calls and a normal return.
    function test_noReports() public {
        traceCosts = true;
        fund();
        process();
        returnsBoth();
        assertEq(owned(p.statement()), 0);
        assertEq(owned(p.returned()), B);
        assertEq(token.calls(), 9);
        assertFalse(decrypt(p.record(users[0].addr).paidInFull, address(p), users[0].key));
    }

    /// @notice A legitimate zero must not receive the withholding sentinel.
    function test_zeroReports() public {
        fund();
        vm.warp(terms.start);
        for (uint8 i; i < 3; i++) claim(i, 0);
        process();
        returnsBoth();
        assertEq(owned(p.statement()), 0);
        assertEq(owned(p.returned()), B);
    }

    /// @notice A lone claimant gets paid while disclosure is blocked.
    function test_oneReport() public {
        fund();
        vm.warp(terms.start);
        claim(0, 5400);
        process();
        withheld();
        assertEq(balanceOf(users[0].addr), 2160e6);
        assertEq(balanceOf(address(p)), B - 2160e6);
    }

    /// @notice Even two reported zeros cannot release an unsafe cohort.
    function test_twoReports() public {
        fund();
        vm.warp(terms.start);
        claim(0, 0);
        claim(1, 0);
        process();
        withheld();
        assertEq(balanceOf(address(p)), B);
    }

    /// @notice Three claims alone cannot hide an ineligible shipment.
    function test_belowShipmentThreshold() public {
        ship(0, 6000);
        ship(1, 3000);
        ship(2, 999);
        pull(B);
        confirm(true);
        sales();
        process();
        withheld();
        assertEq(balanceOf(users[2].addr), 0);
    }

    /// @notice Exact shipment threshold qualifies even for a below-tier sale.
    function test_thresholds() public {
        ship(0, 5000);
        ship(1, 1000);
        ship(2, 1000);
        pull(B);
        confirm(true);
        vm.warp(terms.start);
        claim(0, 4999);
        claim(1, 1000);
        claim(2, 999);
        process();
        assertEq(owned(p.statement()), 1199800000);
        assertEq(balanceOf(users[0].addr), 999800000);
        assertEq(balanceOf(users[1].addr), 200e6);
        assertEq(balanceOf(users[2].addr), 0);
    }

    /// @notice Maximum values remain safe and cannot collide with the statement sentinel.
    function test_maxInputs() public {
        uint32 m = type(uint32).max;
        terms.budget = type(uint64).max;
        terms.caps = [m, m, m];
        p = create("maximum");
        token.seed(supplier.addr, terms.budget);
        for (uint8 i; i < 3; i++) ship(i, m);
        pull(terms.budget);
        confirm(true);
        vm.warp(terms.start);
        for (uint8 i; i < 3; i++) claim(i, m);
        process();
        returnsBoth();
        uint64 liability = uint64(m) * 1200000;
        assertEq(owned(p.statement()), liability);
        assertEq(owned(p.returned()), terms.budget - liability);
    }

    /// @notice Reports and shipments cannot bypass the cap. Verify the exact 5,000 threshold.
    function test_capAndUpperBoundary() public {
        terms.budget = 4800e6;
        p = create("exact");
        ship(0, type(uint32).max);
        ship(1, type(uint32).max);
        ship(2, type(uint32).max);
        pull(B);
        confirm(true);
        vm.warp(terms.start);
        claim(0, 5000);
        claim(1, type(uint32).max);
        claim(2, type(uint32).max);
        process();
        returnsBoth();
        assertEq(owned(p.credit()), terms.budget);
        assertEq(owned(p.statement()), 3100e6);
        assertEq(owned(p.returned()), 1700e6);
        assertEq(balanceOf(users[0].addr), 2000e6);
        assertEq(balanceOf(users[1].addr), 700e6);
        assertEq(balanceOf(users[2].addr), 400e6);
    }
}
