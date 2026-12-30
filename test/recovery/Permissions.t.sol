// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryLocal} from "./RecoveryLocal.sol";
import {RecoveryPool as Pool} from "../../src/recovery/RecoveryPool.sol";
import {Impl} from "@fhevm/solidity/lib/Impl.sol";
import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ebool, euint32, euint64} from "encrypted-types/EncryptedTypes.sol";

/// @notice Check persistent permissions separately from signed user decryption.
contract PermissionsTest is RecoveryLocal {
    /// @dev An external boundary lets expectRevert catch the SDK failure for one handle.
    function readOne(bytes32 h, address scope, uint256 key) external {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = h;
        decrypt(handles, scope, key);
    }

    /// @dev A zero reader means no user may decrypt this handle.
    function readers(bytes32 h, address scope, address reader) internal {
        assertTrue(h != 0);
        assertTrue(Impl.persistAllowed(h, scope));
        assertFalse(Impl.isPubliclyDecryptable(h));
        assertFalse(Impl.persistAllowed(h, address(factory)));
        Account[5] memory roles = [supplier, users[0], users[1], users[2], outsider];
        for (uint8 i; i < 5; i++) {
            Account memory actor = roles[i];
            bool permitted = actor.addr == reader;
            assertEq(Impl.persistAllowed(h, actor.addr), permitted);
            assertFalse(FHE.isDelegatedForUserDecryption(address(p), actor.addr, scope, h));
            // A denial must occur for this specific value in this contract scope.
            if (!permitted) vm.expectRevert();
            this.readOne(h, scope, actor.key);
        }
    }

    /// @dev Check the distributor's own inputs, calculations and both token receipts.
    function participant(uint8 i) internal {
        address d = users[i].addr;
        Pool.Record memory r = p.record(d);
        readers(euint32.unwrap(r.shipped), address(p), supplier.addr);
        readers(euint32.unwrap(r.sales), address(p), d);
        readers(euint32.unwrap(r.eligible), address(p), d);
        readers(euint64.unwrap(r.bps), address(p), d);
        readers(euint64.unwrap(r.due), address(p), d);
        readers(euint64.unwrap(r.paid), address(p), d);
        readers(euint64.unwrap(r.unpaid), address(p), d);
        readers(ebool.unwrap(r.paidInFull), address(p), d);
        for (uint8 n; n < 2; n++) {
            bytes32 h = euint64.unwrap(r.receipts[n]);
            readers(h, address(p), d);
            readers(h, address(TOKEN), d);
        }
    }

    /// @notice A separate statement must leave earlier and final raw sums private.
    function test_accessThroughout() public {
        shipments();
        pull(B);
        assertTrue(FHE.isPubliclyDecryptable(p.fundedOk()));
        readers(euint64.unwrap(p.depositReceipt()), address(p), supplier.addr);
        readers(euint64.unwrap(p.depositReceipt()), address(TOKEN), supplier.addr);
        readers(euint64.unwrap(p.credit()), address(p), supplier.addr);
        confirm(true);
        sales();
        close();
        bytes32[6] memory sums;
        for (uint8 pass = 1; pass <= 2; pass++) {
            if (pass == 2) retry();
            for (uint8 i; i < 3; i++) {
                pay(pass, i);
                sums[(pass - 1) * 3 + i] = euint64.unwrap(p.paidTotal());
                assertFalse(FHE.isAllowed(p.paidTotal(), supplier.addr));
                assertFalse(FHE.isAllowed(TOKEN.confidentialBalanceOf(address(p)), supplier.addr));
                assertEq(euint64.unwrap(p.statement()), 0);
            }
        }
        seal();
        returnsBoth();
        FHE.cleanTransientStorage();
        for (uint8 i; i < 6; i++) readers(sums[i], address(p), address(0));
        for (uint8 i; i < 3; i++) participant(i);
        readers(ebool.unwrap(p.fault()), address(p), address(0));
        readers(euint64.unwrap(TOKEN.confidentialBalanceOf(address(p))), address(TOKEN), address(0));
        readers(euint64.unwrap(p.statement()), address(p), supplier.addr);
        readers(euint64.unwrap(p.entitlement()), address(p), supplier.addr);
        readers(euint64.unwrap(p.returned()), address(p), supplier.addr);
        readers(euint64.unwrap(p.unreturned()), address(p), supplier.addr);
        for (uint8 i; i < 2; i++) {
            bytes32 h = euint64.unwrap(p.returnReceipts(i));
            readers(h, address(p), supplier.addr);
            readers(h, address(TOKEN), supplier.addr);
        }
    }

    /// @notice Neither the withheld code nor the residual is publicly readable.
    function test_unpaidGrants() public {
        openPayments();
        limitNext(0);
        payAll(1);
        retry();
        limitNext(100);
        payAll(2);
        seal();
        withheld();
        FHE.cleanTransientStorage();
        readers(euint64.unwrap(p.statement()), address(p), supplier.addr);
        participant(0);
        assertEq(decrypt(p.record(users[0].addr).unpaid, address(p), users[0].key), 2160e6 - 100);
    }

    /// @notice Cancellation exposes no statement or donation balance.
    function test_cancelledPermissions() public {
        donate(address(p), B);
        shipments();
        pull(B - 1);
        confirm(false);
        returnsBoth();
        FHE.cleanTransientStorage();
        readers(euint64.unwrap(p.entitlement()), address(p), supplier.addr);
        readers(euint64.unwrap(p.returned()), address(p), supplier.addr);
        readers(euint64.unwrap(TOKEN.confidentialBalanceOf(address(p))), address(TOKEN), address(0));
        assertEq(euint64.unwrap(p.statement()), 0);
    }

    /// @notice No generic transfer, operator, rescue or delegation endpoint exists.
    function test_noUnrestrictedSelectors() public {
        string[8] memory signatures = [
            "withdraw(uint256)",
            "rescue(address)",
            "sweep(address)",
            "transfer(address,uint256)",
            "confidentialTransfer(address,bytes32)",
            "setOperator(address,uint48)",
            "delegateForUserDecryption(address,address,uint64)",
            "attemptReturn(uint8,address)"
        ];
        for (uint8 i; i < signatures.length; i++) {
            bytes memory data = abi.encodeWithSelector(bytes4(keccak256(bytes(signatures[i]))), supplier.addr, 100, 100);
            vm.prank(supplier.addr);
            (bool ok,) = address(p).call(data);
            assertFalse(ok);
            vm.prank(supplier.addr);
            (ok,) = address(factory).call(data);
            assertFalse(ok);
        }
    }
}
