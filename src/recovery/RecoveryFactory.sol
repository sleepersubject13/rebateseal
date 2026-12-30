// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {RecoveryPool} from "./RecoveryPool.sol";

/// @notice Permissionless period registry with no authority over created pools.
contract RecoveryFactory {
    /// @notice Supplier-scoped period names prevent front-running another supplier's period.
    mapping(address => mapping(bytes32 => address)) public pools;
    /// @notice Each supplier may open a period once.
    error DuplicatePeriod();
    /// @notice Public discovery metadata.
    event Created(address indexed supplier, bytes32 indexed period, address pool);

    /// @notice Deploy isolated custody for the caller's period.
    function create(bytes32 period, RecoveryPool.Terms calldata terms) external returns (RecoveryPool pool) {
        if (pools[msg.sender][period] != address(0)) revert DuplicatePeriod();
        pool = new RecoveryPool(msg.sender, terms);
        pools[msg.sender][period] = address(pool);
        emit Created(msg.sender, period, address(pool));
    }
}
