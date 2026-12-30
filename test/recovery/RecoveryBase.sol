// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {Impl} from "@fhevm/solidity/lib/Impl.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ebool, euint32, euint64, externalEuint32, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {RecoveryPool as Pool} from "../../src/recovery/RecoveryPool.sol";
import {RecoveryFactory} from "../../src/recovery/RecoveryFactory.sol";
import {IConfidentialUSDC} from "../../src/interfaces/IConfidentialUSDC.sol";

/// @notice Shared settlement steps, deadline checks and cost measurements.
abstract contract RecoveryBase is TestFhevm {
    IConfidentialUSDC internal constant TOKEN = IConfidentialUSDC(0xbD875FBC6048461f703691793049Da082CeF9e78);
    uint64 internal constant B = 5000e6;
    uint64 internal constant WITHHELD = type(uint64).max;
    Pool internal p;
    RecoveryFactory internal factory;
    Pool.Terms internal terms;
    Account internal supplier;
    Account[3] internal users;
    Account internal outsider;
    bool internal traceCosts;

    /// @dev Use deterministic accounts for the supplier, distributors and keeper.
    function setupRoles() internal {
        FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig());
        supplier = makeAccount("fork supplier");
        users[0] = makeAccount("fork A");
        users[1] = makeAccount("fork B");
        users[2] = makeAccount("fork C");
        outsider = makeAccount("keeper");
        uint64 nowTime = uint64(block.timestamp);
        terms = Pool.Terms(
            B,
            nowTime + 100,
            nowTime + 400,
            nowTime + 700,
            [users[0].addr, users[1].addr, users[2].addr],
            [uint32(6500), 3500, 2000]
        );
        factory = new RecoveryFactory();
        p = create("demo");
    }

    /// @dev Clear transient grants between measured calls. No HCU cap overrides.
    function begin() internal {
        FHE.cleanTransientStorage();
        resetHCU();
    }

    /// @dev Gas around the call, HCU totals and maximum handle depth.
    function measure(string memory label, uint256 gasBefore) internal {
        uint256 used = gasBefore - gasleft();
        FhevmHCUMeter memory h = lastHCU();
        if (traceCosts) {
            emit log(label);
            emit log_named_uint("gas", used);
            emit log_named_uint("tx", h.transaction);
            emit log_named_uint("depth", h.maxHandle);
        }
        assertLt(h.transaction, 20_000_000);
        assertLt(h.maxHandle, 5_000_000);
    }

    /// @dev Each period is created by the supplier.
    function create(bytes32 id) internal returns (Pool pool) {
        begin();
        vm.prank(supplier.addr);
        uint256 g = gasleft();
        pool = factory.create(id, terms);
        measure("create", g);
    }

    /// @dev Clamp the supplier's encrypted input inside the actual pool.
    function ship(uint8 i, uint32 units) internal {
        (externalEuint32 h, bytes memory proof) = encryptUint32(units, address(p), supplier.addr);
        address d = terms.distributors[i];
        begin();
        vm.prank(supplier.addr);
        uint256 g = gasleft();
        p.recordShipment(d, h, proof);
        measure("shipment", g);
    }

    /// @dev Populate all demo shipment records.
    function shipments() internal {
        ship(0, 6000);
        ship(1, 3000);
        ship(2, 1200);
    }

    /// @dev Check persistent grants independently of same-transaction transient access.
    function pull(uint64 amount) internal {
        (externalEuint64 h, bytes memory proof) = encryptUint64(amount, address(p), supplier.addr);
        begin();
        vm.prank(supplier.addr);
        uint256 g = gasleft();
        p.fund(h, proof);
        measure("fund", g);
        FHE.cleanTransientStorage();
        assertTrue(Impl.persistAllowed(euint64.unwrap(p.depositReceipt()), address(p)));
        assertTrue(Impl.persistAllowed(euint64.unwrap(p.credit()), address(p)));
        assertFalse(FHE.isPubliclyDecryptable(p.depositReceipt()));
        assertFalse(FHE.isPubliclyDecryptable(p.credit()));
    }

    /// @dev An unrelated keeper relays the signed predicate.
    function confirm(bool expected) internal {
        (bool ok, bytes memory sig) = decryptPublicWithSignatures(p.fundedOk());
        assertEq(ok, expected);
        begin();
        vm.prank(outsider.addr);
        uint256 g = gasleft();
        p.confirmFunding(ok, sig);
        measure("confirm", g);
    }

    /// @dev Successful funding with standard demo shipments.
    function fund() internal {
        shipments();
        pull(B);
        confirm(true);
    }

    /// @dev Submit one user-bound input.
    function claim(uint8 i, uint32 n) internal {
        address d = terms.distributors[i];
        (externalEuint32 h, bytes memory proof) = encryptUint32(n, address(p), d);
        begin();
        vm.prank(d);
        uint256 g = gasleft();
        p.submitSales(h, proof);
        measure("sale", g);
    }

    /// @dev Demo reports include one overclaim.
    function sales() internal {
        vm.warp(terms.start);
        claim(0, 5400);
        claim(1, 2200);
        claim(2, 1800);
    }

    /// @dev Close at the exact deadline.
    function close() internal {
        vm.warp(terms.end);
        begin();
        uint256 g = gasleft();
        p.close();
        measure("close", g);
    }

    /// @dev One payment step by an outsider.
    function pay(uint8 pass, uint8 i) internal {
        begin();
        vm.prank(outsider.addr);
        uint256 g = gasleft();
        p.pay(pass, i);
        measure(pass == 1 ? "payment" : "retry", g);
        assertTrue(Impl.persistAllowed(euint64.unwrap(p.record(terms.distributors[i]).receipts[pass - 1]), address(p)));
    }

    /// @dev Every address gets the same two public slots.
    function payAll(uint8 pass) internal {
        for (uint8 i; i < 3; i++) pay(pass, i);
    }

    /// @dev Start exactly at the retry boundary.
    function retry() internal {
        vm.warp(p.resumeAt());
        begin();
        uint256 g = gasleft();
        p.startRetry();
        measure("startRetry", g);
    }

    /// @dev Release only a separate statement handle.
    function seal() internal {
        begin();
        uint256 g = gasleft();
        p.seal();
        measure("seal", g);
        assertFalse(FHE.isAllowed(p.paidTotal(), supplier.addr));
    }

    /// @dev Process all slots before sealing.
    function process() internal {
        close();
        payAll(1);
        retry();
        payAll(2);
        seal();
    }

    /// @dev Numbered returns use the same wrapper even when the amount is zero.
    function recover(uint8 index) internal {
        begin();
        vm.prank(outsider.addr);
        uint256 g = gasleft();
        p.attemptReturn(index);
        measure(index == 1 ? "return1" : "return2", g);
        assertTrue(Impl.persistAllowed(euint64.unwrap(p.returnReceipts(index - 1)), address(p)));
    }

    /// @dev Finish both attempts, without assuming debt clearance.
    function returnsBoth() internal {
        recover(1);
        vm.warp(p.resumeAt());
        recover(2);
        assertTrue(p.stage() == Pool.Stage.AttemptsEnded);
    }

    /// @dev Use signed decryption for the supplier's own receipts.
    function owned(euint64 handle) internal returns (uint64) {
        return decrypt(handle, address(p), supplier.key);
    }

    /// @dev Check the normal Q4 path through both passes and both returns.
    function reconcileDemo() internal {
        uint64[3] memory expected = [uint64(2160e6), 440e6, 240e6];
        for (uint8 i; i < 3; i++) {
            Pool.Record memory r = p.record(users[i].addr);
            assertEq(decrypt(r.due, address(p), users[i].key), expected[i]);
            assertEq(decrypt(r.paid, address(p), users[i].key), expected[i]);
            assertEq(decrypt(r.unpaid, address(p), users[i].key), 0);
            assertEq(decrypt(r.receipts[0], address(p), users[i].key), expected[i]);
            assertEq(decrypt(r.receipts[1], address(p), users[i].key), 0);
            assertTrue(decrypt(r.paidInFull, address(p), users[i].key));
            assertFalse(FHE.isAllowed(r.paid, supplier.addr));
            assertFalse(FHE.isAllowed(r.receipts[1], supplier.addr));
        }
        assertEq(owned(p.depositReceipt()), B);
        assertEq(owned(p.credit()), B);
        assertEq(owned(p.statement()), 2840e6);
        assertEq(owned(p.entitlement()), 2160e6);
        assertEq(owned(p.returnReceipts(0)), 2160e6);
        assertEq(owned(p.returnReceipts(1)), 0);
        assertEq(owned(p.returned()), 2160e6);
        assertEq(owned(p.unreturned()), 0);
        assertFalse(FHE.isAllowed(TOKEN.confidentialBalanceOf(address(p)), supplier.addr));
    }
}
