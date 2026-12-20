// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

import {MachineRegistry} from "./MachineRegistry.sol";

/// @title UsageMeter
/// @notice Receives encrypted usage readings (Wh delivered by a charge point, ...) from each machine's gateway while a
/// rental session is open, and keeps encrypted totals.
/// @dev Who can decrypt:
/// - the open session's usage: the machine owner, the session's renter, the machine's auditor, and the billing
///   contract when it closes the session;
/// - a machine's lifetime usage (for a charge point, its energy throughput): the owner and the auditor.
/// The gateway encrypts readings but is not granted access to any total.
///
/// Public: which machine reported, when, and how many reports. A gateway that reports at a fixed interval during a
/// session, sending an encrypted zero while the machine idles, keeps the report count from tracking actual use.
contract UsageMeter is ZamaBscConfig {
    /// @notice Readings and session totals are clamped to this bound, so that `price * usage` fits in 64 bits.
    uint64 public constant MAX_USAGE = type(uint32).max;

    MachineRegistry public immutable registry;

    /// @notice The billing contract, which opens and closes sessions. Set once after deployment.
    address public billing;

    address private immutable _deployer;

    struct Meter {
        bool open;
        address renter;
        uint64 reports;
        euint64 sessionUsage;
        euint64 lifetimeUsage;
    }

    mapping(uint256 machineId => Meter) private _meters;

    event BillingSet(address billing);
    event MeterOpened(uint256 indexed machineId, address indexed renter);
    event MeterClosed(uint256 indexed machineId);
    /// @notice Carries no amount: only the machine and the running report number.
    event UsageReported(uint256 indexed machineId, uint64 report);

    error NotDeployer();
    error BillingAlreadySet();
    error ZeroAddress();
    error NotBilling(address caller);
    error NotGateway(uint256 machineId, address caller);
    error MeterNotOpen(uint256 machineId);
    error MeterAlreadyOpen(uint256 machineId);

    modifier onlyBilling() {
        if (msg.sender != billing) revert NotBilling(msg.sender);
        _;
    }

    constructor(MachineRegistry registry_) {
        if (address(registry_) == address(0)) revert ZeroAddress();
        registry = registry_;
        _deployer = msg.sender;
    }

    /// @notice Links the billing contract. Callable once, by the deployer, because billing is deployed after this.
    function setBilling(address billing_) external {
        if (msg.sender != _deployer) revert NotDeployer();
        if (billing != address(0)) revert BillingAlreadySet();
        if (billing_ == address(0)) revert ZeroAddress();
        billing = billing_;
        emit BillingSet(billing_);
    }

    /// @notice Adds one encrypted reading to the open session of `machineId`. Only the machine's gateway may call.
    /// @param encryptedUnits Usage since the previous report, encrypted by the gateway for this contract.
    function reportUsage(uint256 machineId, externalEuint64 encryptedUnits, bytes calldata inputProof) external {
        if (msg.sender != registry.gatewayOf(machineId)) revert NotGateway(machineId, msg.sender);
        Meter storage meter = _meters[machineId];
        if (!meter.open) revert MeterNotOpen(machineId);

        euint64 units = FHE.min(FHE.fromExternal(encryptedUnits, inputProof), MAX_USAGE);
        euint64 newSession = FHE.min(FHE.add(meter.sessionUsage, units), MAX_USAGE);
        euint64 newLifetime = FHE.add(meter.lifetimeUsage, units);
        meter.sessionUsage = newSession;
        meter.lifetimeUsage = newLifetime;

        address owner = registry.ownerOf(machineId);
        address auditor = registry.auditorOf(machineId);
        FHE.allowThis(newSession);
        FHE.allow(newSession, owner);
        FHE.allow(newSession, meter.renter);
        FHE.allowThis(newLifetime);
        FHE.allow(newLifetime, owner);
        if (auditor != address(0)) {
            FHE.allow(newSession, auditor);
            FHE.allow(newLifetime, auditor);
        }

        emit UsageReported(machineId, ++meter.reports);
    }

    /// @notice Starts metering a session for `renter`. Called by billing when the session starts.
    function open(uint256 machineId, address renter) external onlyBilling {
        Meter storage meter = _meters[machineId];
        if (meter.open) revert MeterAlreadyOpen(machineId);
        meter.open = true;
        meter.renter = renter;
        // An uninitialized handle reads as zero in every FHE operation, so no encryption is spent here.
        meter.sessionUsage = euint64.wrap(0);
        emit MeterOpened(machineId, renter);
    }

    /// @notice Stops metering and hands the session's usage to billing, which may use it in this transaction.
    function close(uint256 machineId) external onlyBilling returns (euint64 usage) {
        Meter storage meter = _meters[machineId];
        if (!meter.open) revert MeterNotOpen(machineId);
        meter.open = false;
        usage = FHE.isInitialized(meter.sessionUsage) ? meter.sessionUsage : FHE.asEuint64(0);
        FHE.allowTransient(usage, msg.sender);
        emit MeterClosed(machineId);
    }

    function isOpen(uint256 machineId) external view returns (bool) {
        return _meters[machineId].open;
    }

    function reportCount(uint256 machineId) external view returns (uint64) {
        return _meters[machineId].reports;
    }

    /// @notice Encrypted usage of the open (or last closed) session.
    function sessionUsage(uint256 machineId) external view returns (euint64) {
        return _meters[machineId].sessionUsage;
    }

    /// @notice Encrypted usage of every session on the machine: its total throughput.
    function lifetimeUsage(uint256 machineId) external view returns (euint64) {
        return _meters[machineId].lifetimeUsage;
    }
}
