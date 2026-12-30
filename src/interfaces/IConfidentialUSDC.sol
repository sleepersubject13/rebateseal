// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {euint64} from "encrypted-types/EncryptedTypes.sol";

/// @notice Only the ERC-7984 operations needed by a pool.
interface IConfidentialUSDC {
    /// @notice Token-level movement, encrypted for the parties.
    event ConfidentialTransfer(address indexed from, address indexed to, euint64 indexed amount);
    /// @notice Holder's encrypted balance.
    function confidentialBalanceOf(address holder) external view returns (euint64);
    /// @notice Pay from caller and return actual encrypted movement.
    function confidentialTransfer(address to, euint64 amount) external returns (euint64);
    /// @notice Pull as authorized operator and return actual movement.
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);
}
