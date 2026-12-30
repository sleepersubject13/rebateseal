// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity 0.8.27;
import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {euint64} from "encrypted-types/EncryptedTypes.sol";
import {IConfidentialUSDC} from "../../src/interfaces/IConfidentialUSDC.sol";

/// @notice Test-only fixture for outcomes the deployed wrapper cannot be forced to produce.
contract AdversarialToken is IConfidentialUSDC {
    /// @notice One-shot behavior for the next pull or transfer.
    enum Mode {
        Normal,
        Limit,
        Fail,
        Missing,
        Impossible,
        Reenter
    }
    /// @notice Forced wrapper revert.
    error Refused();
    mapping(address => euint64) public confidentialBalanceOf;
    Mode private mode;
    uint64 private limit;
    bytes private callback;
    uint256 public calls;
    bool public reentryBlocked;

    /// @dev Initialize the local host after etching.
    function init() external {
        FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig());
    }

    /// @dev Fixture setup only.
    function seed(address holder, uint64 amount) external {
        store(holder, FHE.asEuint64(amount));
    }

    /// @dev Configure exactly one interaction. Reverted calls roll this configuration back too.
    function next(Mode behavior, uint64 maximum, bytes calldata payload) external {
        mode = behavior;
        limit = maximum;
        callback = payload;
    }

    /// @dev Preserve the holder and token grants.
    function store(address holder, euint64 balance) private {
        confidentialBalanceOf[holder] = balance;
        FHE.allowThis(balance);
        FHE.allow(balance, holder);
    }

    /// @dev This token double omits operator authorization.
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64) {
        return move(from, to, amount);
    }

    /// @dev Includes direct third-party gifts to a pool.
    function confidentialTransfer(address to, euint64 amount) external returns (euint64) {
        return move(msg.sender, to, amount);
    }

    /// @dev Record real movement separately from any deliberately dishonest return value.
    function move(address from, address to, euint64 request) private returns (euint64 actual) {
        Mode behavior = mode;
        mode = Mode.Normal;
        calls++;
        if (behavior == Mode.Fail) revert Refused();
        if (behavior == Mode.Reenter) {
            (bool ok,) = msg.sender.call(callback);
            reentryBlocked = !ok;
        }
        euint64 amount = behavior == Mode.Limit ? FHE.min(request, limit) : request;
        euint64 balance = confidentialBalanceOf[from];
        actual = FHE.select(FHE.ge(balance, amount), amount, FHE.asEuint64(0));
        store(from, FHE.sub(balance, actual));
        store(to, FHE.add(confidentialBalanceOf[to], actual));
        FHE.allowThis(actual);
        FHE.allow(actual, from);
        FHE.allow(actual, to);
        emit ConfidentialTransfer(from, to, actual);
        if (behavior == Mode.Missing) return euint64.wrap(0);
        if (behavior == Mode.Impossible) {
            actual = FHE.asEuint64(type(uint64).max);
            FHE.allow(actual, msg.sender);
        }
    }
}
