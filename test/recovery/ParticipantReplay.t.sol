// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {RecoveryLocal} from "./RecoveryLocal.sol";
import {RecoveryPool} from "../../src/recovery/RecoveryPool.sol";
import {FHE} from "@fhevm/solidity/lib/FHE.sol";

/// @notice Local FHEVM test host and token double. Logs expose synthetic values for comparison.
contract ParticipantReplayTest is RecoveryLocal {
    function test_localSettlement() public {
        uint256 units = vm.envOr("REBATE_SAMPLE", uint256(6000));
        uint256 count = vm.envOr("REBATE_REPORTS", uint256(3));
        uint256 fill = vm.envOr("REBATE_FILL", uint256(1));
        require(units <= 10000 && count <= 3 && fill <= 3);
        terms.budget = 3200e6;
        terms.caps = [uint32(6000), 1000, 1000];
        p = create("participant replay");
        ship(0, 5500);
        ship(1, 1000);
        ship(2, 1000);
        pull(terms.budget);
        confirm(true);
        vm.warp(terms.start);
        if (count != 0) claim(0, uint32(units));
        if (count > 1) claim(1, 1000);
        if (count > 2) claim(2, 1000);
        close();
        uint64 eligible = count == 0 ? 0 : uint64(units > 5500 ? 5500 : units);
        uint64 due = eligible * (eligible >= 5000 ? uint64(400000) : eligible >= 1000 ? uint64(200000) : 0);
        if (fill != 0) limitNext(fill == 1 ? due / 2 : 0);
        payAll(1);
        retry();
        if (fill == 3) limitNext(0);
        payAll(2);
        seal();
        returnsBoth();
        FHE.cleanTransientStorage();
        RecoveryPool.Record memory a = p.record(users[0].addr);
        assertFalse(FHE.isAllowed(a.paid, supplier.addr));
        assertFalse(FHE.isAllowed(a.paid, users[1].addr));
        assertFalse(FHE.isAllowed(a.paid, outsider.addr));
        assertFalse(FHE.isAllowed(p.statement(), users[0].addr));
        uint64 paid = decrypt(a.paid, address(p), users[0].key);
        uint64 debt = decrypt(a.unpaid, address(p), users[0].key);
        uint64 result = owned(p.statement());
        uint64 refund = owned(p.returned());
        uint64 total = paid + (count > 1 ? uint64(count - 1) * 200e6 : 0);
        bool release = (count == 0 || count == 3) && debt == 0;
        assertEq(decrypt(a.eligible, address(p), users[0].key), eligible);
        assertEq(decrypt(a.due, address(p), users[0].key), due);
        assertEq(paid, fill == 3 ? 0 : due);
        assertEq(paid + debt, due);
        assertEq(result, release ? total : WITHHELD);
        assertEq(refund, release ? terms.budget - total : 0);
        assertEq(total + refund + balanceOf(address(p)), terms.budget);
        emit log_named_uint("eligible", eligible);
        emit log_named_uint("due", due);
        emit log_named_uint("first", decrypt(a.receipts[0], address(p), users[0].key));
        emit log_named_uint("second", decrypt(a.receipts[1], address(p), users[0].key));
        emit log_named_uint("paid", paid);
        emit log_named_uint("debt", debt);
        emit log_named_uint("statement", result);
        emit log_named_uint("refund", refund);
        emit log_named_uint("locked", balanceOf(address(p)));
    }
}
