// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title MachineRegistry
/// @notice Industrial machines offered for metered rental. Each machine has an owner, a gateway that reports its
/// usage, an encrypted unit price, a list of approved renters and an optional auditor.
/// @dev Who can decrypt the unit price: the owner, every renter the owner approved, the auditor while one is set,
/// and the billing contract (to compute costs). Everyone else sees only a handle.
///
/// FHEVM access grants are per ciphertext handle and cannot be withdrawn. Revoking a renter or an auditor therefore
/// stops all *future* grants (a new price, new bills), while values already shared stay readable by them.
contract MachineRegistry is ZamaBscConfig {
    /// @notice A price above this bound is clamped to it, so that `price * usage` always fits in 64 bits.
    uint64 public constant MAX_UNIT_PRICE = type(uint32).max;

    /// @notice Bound on approved renters per machine, which keeps re-sharing a new price within gas limits.
    uint256 public constant MAX_RENTERS_PER_MACHINE = 32;

    struct Machine {
        address owner;
        address gateway;
        address auditor;
        bool active;
        euint64 unitPrice;
        string metadataURI;
    }

    /// @notice The billing contract, which may compute with every unit price. Set once after deployment.
    address public billing;

    uint256 public machineCount;

    address private immutable _deployer;
    mapping(uint256 machineId => Machine) private _machines;
    mapping(uint256 machineId => address[]) private _renters;
    mapping(uint256 machineId => mapping(address renter => bool)) private _approved;

    event BillingSet(address billing);
    event MachineRegistered(uint256 indexed machineId, address indexed owner, address gateway, string metadataURI);
    event UnitPriceUpdated(uint256 indexed machineId);
    event GatewayUpdated(uint256 indexed machineId, address gateway);
    event MetadataUpdated(uint256 indexed machineId, string metadataURI);
    event ActiveSet(uint256 indexed machineId, bool active);
    event RenterApproved(uint256 indexed machineId, address indexed renter);
    event RenterRevoked(uint256 indexed machineId, address indexed renter);
    event AuditorSet(uint256 indexed machineId, address indexed auditor);

    error NotDeployer();
    error BillingAlreadySet();
    error BillingNotSet();
    error ZeroAddress();
    error UnknownMachine(uint256 machineId);
    error NotMachineOwner(uint256 machineId, address caller);
    error AlreadyApproved(uint256 machineId, address renter);
    error NotApproved(uint256 machineId, address renter);
    error TooManyRenters(uint256 machineId);

    modifier onlyMachineOwner(uint256 machineId) {
        address owner = _machines[machineId].owner;
        if (owner == address(0)) revert UnknownMachine(machineId);
        if (owner != msg.sender) revert NotMachineOwner(machineId, msg.sender);
        _;
    }

    constructor() {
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

    /// @notice Registers a machine. The caller becomes its owner.
    /// @param gateway Account that reports the machine's encrypted usage.
    /// @param encryptedPrice Unit price in token base units, encrypted by the owner for this contract.
    /// @param inputProof Proof for `encryptedPrice`.
    /// @param metadataURI Public description (model, location class, unit definition). Must not hold secrets.
    function registerMachine(
        address gateway,
        externalEuint64 encryptedPrice,
        bytes calldata inputProof,
        string calldata metadataURI
    ) external returns (uint256 machineId) {
        if (billing == address(0)) revert BillingNotSet();
        if (gateway == address(0)) revert ZeroAddress();
        machineId = ++machineCount;
        Machine storage m = _machines[machineId];
        m.owner = msg.sender;
        m.gateway = gateway;
        m.active = true;
        m.metadataURI = metadataURI;
        _storePrice(machineId, FHE.fromExternal(encryptedPrice, inputProof));
        emit MachineRegistered(machineId, msg.sender, gateway, metadataURI);
    }

    /// @notice Replaces the unit price. Sessions already running keep the price they started with.
    function setUnitPrice(
        uint256 machineId,
        externalEuint64 encryptedPrice,
        bytes calldata inputProof
    ) external onlyMachineOwner(machineId) {
        _storePrice(machineId, FHE.fromExternal(encryptedPrice, inputProof));
        emit UnitPriceUpdated(machineId);
    }

    function setGateway(uint256 machineId, address gateway) external onlyMachineOwner(machineId) {
        if (gateway == address(0)) revert ZeroAddress();
        _machines[machineId].gateway = gateway;
        emit GatewayUpdated(machineId, gateway);
    }

    function setMetadataURI(uint256 machineId, string calldata metadataURI) external onlyMachineOwner(machineId) {
        _machines[machineId].metadataURI = metadataURI;
        emit MetadataUpdated(machineId, metadataURI);
    }

    /// @notice An inactive machine accepts no new sessions. A running session can still be stopped and settled.
    function setActive(uint256 machineId, bool active) external onlyMachineOwner(machineId) {
        _machines[machineId].active = active;
        emit ActiveSet(machineId, active);
    }

    /// @notice Lets `renter` start sessions on the machine and decrypt its unit price.
    function approveRenter(uint256 machineId, address renter) external onlyMachineOwner(machineId) {
        if (renter == address(0)) revert ZeroAddress();
        if (_approved[machineId][renter]) revert AlreadyApproved(machineId, renter);
        if (_renters[machineId].length >= MAX_RENTERS_PER_MACHINE) revert TooManyRenters(machineId);
        _approved[machineId][renter] = true;
        _renters[machineId].push(renter);
        FHE.allow(_machines[machineId].unitPrice, renter);
        emit RenterApproved(machineId, renter);
    }

    /// @notice Stops `renter` from starting new sessions and from reading future prices.
    function revokeRenter(uint256 machineId, address renter) external onlyMachineOwner(machineId) {
        if (!_approved[machineId][renter]) revert NotApproved(machineId, renter);
        _approved[machineId][renter] = false;
        address[] storage list = _renters[machineId];
        uint256 last = list.length - 1;
        for (uint256 i = 0; i <= last; ++i) {
            if (list[i] == renter) {
                list[i] = list[last];
                list.pop();
                break;
            }
        }
        emit RenterRevoked(machineId, renter);
    }

    /// @notice Sets the compliance auditor, who can decrypt this machine's price, usage, bills and income from now
    /// on. Pass `address(0)` to revoke: values shared before stay readable by the old auditor.
    function setAuditor(uint256 machineId, address auditor) external onlyMachineOwner(machineId) {
        _machines[machineId].auditor = auditor;
        if (auditor != address(0)) FHE.allow(_machines[machineId].unitPrice, auditor);
        emit AuditorSet(machineId, auditor);
    }

    function machine(
        uint256 machineId
    ) external view returns (address owner, address gateway, address auditor, bool active, string memory metadataURI) {
        Machine storage m = _machines[machineId];
        return (m.owner, m.gateway, m.auditor, m.active, m.metadataURI);
    }

    function ownerOf(uint256 machineId) external view returns (address) {
        return _machines[machineId].owner;
    }

    function gatewayOf(uint256 machineId) external view returns (address) {
        return _machines[machineId].gateway;
    }

    function auditorOf(uint256 machineId) external view returns (address) {
        return _machines[machineId].auditor;
    }

    function isActive(uint256 machineId) external view returns (bool) {
        return _machines[machineId].active;
    }

    /// @notice Encrypted unit price handle. Decryptable only by the accounts listed in the contract notes.
    function unitPrice(uint256 machineId) external view returns (euint64) {
        return _machines[machineId].unitPrice;
    }

    function isApprovedRenter(uint256 machineId, address renter) external view returns (bool) {
        return _approved[machineId][renter];
    }

    function renters(uint256 machineId) external view returns (address[] memory) {
        return _renters[machineId];
    }

    function _storePrice(uint256 machineId, euint64 price) private {
        price = FHE.min(price, MAX_UNIT_PRICE);
        Machine storage m = _machines[machineId];
        m.unitPrice = price;

        FHE.allowThis(price);
        FHE.allow(price, m.owner);
        FHE.allow(price, billing);
        if (m.auditor != address(0)) FHE.allow(price, m.auditor);
        address[] storage approved = _renters[machineId];
        for (uint256 i = 0; i < approved.length; ++i) {
            FHE.allow(price, approved[i]);
        }
    }
}
