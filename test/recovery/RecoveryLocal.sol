// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryBase} from "./RecoveryBase.sol";
import {AdversarialToken as Double} from "./AdversarialToken.sol";
import {RecoveryPool as Pool} from "../../src/recovery/RecoveryPool.sol";
import {euint64} from "encrypted-types/EncryptedTypes.sol";

/// @notice Local tests substitute only the asset. Both gates and proofs use the pinned host.
abstract contract RecoveryLocal is RecoveryBase {
    Double internal constant token = Double(address(TOKEN));

    /// @dev Start each test from new custody and a funded supplier.
    function setUp() public override {
        super.setUp();
        vm.etch(address(TOKEN), address(new Double()).code);
        token.init();
        setupRoles();
        token.seed(supplier.addr, 2 * B);
    }

    /// @dev An unrelated wallet transfers its entire seeded balance, bypassing the pool API.
    function donate(address destination, uint64 amount) internal {
        token.seed(outsider.addr, amount);
        euint64 gift = token.confidentialBalanceOf(outsider.addr);
        vm.prank(outsider.addr);
        token.confidentialTransfer(destination, gift);
    }

    /// @dev Configure a partial or zero fill for the next interaction only.
    function limitNext(uint64 maximum) internal {
        token.next(Double.Mode.Limit, maximum, "");
    }

    /// @dev Inspect computation only. Signed reads are tested separately.
    function balanceOf(address holder) internal returns (uint64) {
        return plaintextOf(TOKEN.confidentialBalanceOf(holder));
    }

    /// @dev Both encrypted zero return attempts must still consume their slots.
    function withheld() internal {
        assertEq(owned(p.statement()), WITHHELD);
        assertEq(owned(p.entitlement()), 0);
        uint256 beforeCalls = token.calls();
        returnsBoth();
        assertEq(token.calls(), beforeCalls + 2);
        assertEq(owned(p.returned()), 0);
    }

    /// @dev Positive obligations for every participant.
    function openPayments() internal {
        fund();
        sales();
        close();
    }
}
