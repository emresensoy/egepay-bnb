// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import {MachineRegistry} from "./MachineRegistry.sol";
import {UsageMeter} from "./UsageMeter.sol";

/// @title StePayBilling
/// @notice Rental sessions, renter escrow and settlement in an ERC-7984 confidential token.
///
/// Flow: the renter makes this contract an operator on the token and deposits an encrypted amount into escrow. An
/// approved renter starts a session on a machine; its gateway reports encrypted usage to the meter. Stopping the
/// session computes `cost = unitPrice * usage` on ciphertexts and pays the machine owner from escrow.
///
/// @dev Settlement is all-or-nothing and never reveals whether the escrow sufficed: with
/// `enough = escrow >= amountDue`, the contract pays `select(enough, amountDue, 0)`, so a short escrow moves an
/// encrypted zero, and the unpaid part stays as the session's encrypted `outstanding` debt. The renter can top up
/// and call {retrySettlement}. Events carry no amounts.
///
/// Who can decrypt:
/// - a renter's escrow balance: that renter;
/// - a session's usage, cost and outstanding debt: its renter, the machine owner and the machine's auditor;
/// - a machine's income: its owner and its auditor.
/// Grants are made when a value is written, so an auditor added later sees only later values, and a removed auditor
/// keeps what was already shared.
contract StePayBilling is ZamaBscConfig, ReentrancyGuardTransient {
    IERC7984 public immutable token;
    MachineRegistry public immutable registry;
    UsageMeter public immutable meter;

    struct Session {
        uint256 machineId;
        address renter;
        uint64 startedAt;
        uint64 endedAt;
        bool open;
        euint64 unitPrice;
        euint64 usage;
        euint64 cost;
        euint64 outstanding;
    }

    uint256 public sessionCount;

    mapping(uint256 sessionId => Session) private _sessions;
    mapping(uint256 machineId => uint256 sessionId) private _activeSession;
    mapping(address renter => euint64) private _escrow;
    mapping(uint256 machineId => euint64) private _income;

    event Deposited(address indexed renter);
    event Withdrawn(address indexed renter);
    event SessionStarted(uint256 indexed sessionId, uint256 indexed machineId, address indexed renter);
    event SessionStopped(uint256 indexed sessionId);
    /// @notice Emitted on every settlement attempt, paid or not: the outcome is encrypted.
    event SettlementAttempted(uint256 indexed sessionId);

    error ZeroAddress();
    error MachineInactive(uint256 machineId);
    error RenterNotApproved(uint256 machineId, address renter);
    error MachineBusy(uint256 machineId, uint256 sessionId);
    error UnknownSession(uint256 sessionId);
    error SessionNotOpen(uint256 sessionId);
    error SessionStillOpen(uint256 sessionId);
    error NotSessionParty(uint256 sessionId, address caller);
    error NotSessionRenter(uint256 sessionId, address caller);

    constructor(IERC7984 token_, MachineRegistry registry_, UsageMeter meter_) {
        if (address(token_) == address(0) || address(registry_) == address(0) || address(meter_) == address(0)) {
            revert ZeroAddress();
        }
        token = token_;
        registry = registry_;
        meter = meter_;
    }

    // ---------------------------------------------------------------- escrow

    /// @notice Moves an encrypted amount of the token from the caller into escrow. The caller must first make this
    /// contract an operator with `token.setOperator(billing, until)`. A short balance moves zero, without reverting.
    /// @param encryptedAmount Amount in token base units, encrypted by the caller for this contract.
    function deposit(externalEuint64 encryptedAmount, bytes calldata inputProof) external nonReentrant {
        euint64 requested = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(requested, address(token));
        // Credit what actually moved, never what was requested.
        euint64 received = token.confidentialTransferFrom(msg.sender, address(this), requested);
        _setEscrow(msg.sender, FHE.add(_escrow[msg.sender], received));
        emit Deposited(msg.sender);
    }

    /// @notice Returns an encrypted amount from escrow to the caller. Asking for more than the escrow holds
    /// returns nothing, without revealing that.
    function withdraw(externalEuint64 encryptedAmount, bytes calldata inputProof) external nonReentrant {
        euint64 requested = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 balance = _escrow[msg.sender];
        euint64 amount = FHE.select(FHE.le(requested, balance), requested, FHE.asEuint64(0));
        _setEscrow(msg.sender, FHE.sub(balance, amount));
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender);
    }

    // ---------------------------------------------------------------- sessions

    /// @notice Starts a rental session on `machineId` for the caller, at the machine's current unit price.
    function startSession(uint256 machineId) external returns (uint256 sessionId) {
        if (!registry.isActive(machineId)) revert MachineInactive(machineId);
        if (!registry.isApprovedRenter(machineId, msg.sender)) revert RenterNotApproved(machineId, msg.sender);
        uint256 running = _activeSession[machineId];
        if (running != 0) revert MachineBusy(machineId, running);

        sessionId = ++sessionCount;
        Session storage session = _sessions[sessionId];
        session.machineId = machineId;
        session.renter = msg.sender;
        session.startedAt = uint64(block.timestamp);
        session.open = true;
        // The registry granted this contract access to every price handle it stores.
        session.unitPrice = registry.unitPrice(machineId);
        _activeSession[machineId] = sessionId;

        meter.open(machineId, msg.sender);
        emit SessionStarted(sessionId, machineId, msg.sender);
    }

    /// @notice Stops a session and settles it from the renter's escrow. Callable by the renter or the machine owner.
    function stopSession(uint256 sessionId) external nonReentrant {
        Session storage session = _requireSession(sessionId);
        if (!session.open) revert SessionNotOpen(sessionId);
        address owner = registry.ownerOf(session.machineId);
        if (msg.sender != session.renter && msg.sender != owner) revert NotSessionParty(sessionId, msg.sender);

        session.open = false;
        session.endedAt = uint64(block.timestamp);
        delete _activeSession[session.machineId];

        euint64 usage = meter.close(session.machineId);
        // Both factors are bounded by 2^32 - 1 (registry and meter clamp them), so the product cannot wrap.
        euint64 cost = FHE.mul(usage, session.unitPrice);
        session.usage = usage;
        session.cost = cost;
        _shareSessionValue(session, owner, usage);
        _shareSessionValue(session, owner, cost);

        emit SessionStopped(sessionId);
        _settle(sessionId, session, owner, cost);
    }

    /// @notice Tries again to pay a session's outstanding debt from escrow, after the renter topped it up.
    function retrySettlement(uint256 sessionId) external nonReentrant {
        Session storage session = _requireSession(sessionId);
        if (session.open) revert SessionStillOpen(sessionId);
        if (msg.sender != session.renter) revert NotSessionRenter(sessionId, msg.sender);
        _settle(sessionId, session, registry.ownerOf(session.machineId), session.outstanding);
    }

    // ---------------------------------------------------------------- views

    function sessionInfo(
        uint256 sessionId
    ) external view returns (uint256 machineId, address renter, uint64 startedAt, uint64 endedAt, bool open) {
        Session storage s = _sessions[sessionId];
        return (s.machineId, s.renter, s.startedAt, s.endedAt, s.open);
    }

    /// @notice Encrypted usage, cost and unpaid remainder of a closed session.
    function sessionAmounts(
        uint256 sessionId
    ) external view returns (euint64 usage, euint64 cost, euint64 outstanding) {
        Session storage s = _sessions[sessionId];
        return (s.usage, s.cost, s.outstanding);
    }

    function activeSession(uint256 machineId) external view returns (uint256) {
        return _activeSession[machineId];
    }

    function escrowOf(address renter) external view returns (euint64) {
        return _escrow[renter];
    }

    /// @notice Encrypted total paid to the owner for `machineId`.
    function incomeOf(uint256 machineId) external view returns (euint64) {
        return _income[machineId];
    }

    // ---------------------------------------------------------------- internals

    function _settle(uint256 sessionId, Session storage session, address owner, euint64 amountDue) private {
        euint64 balance = _escrow[session.renter];
        ebool enough = FHE.ge(balance, amountDue);
        euint64 payment = FHE.select(enough, amountDue, FHE.asEuint64(0));
        _setEscrow(session.renter, FHE.sub(balance, payment));

        euint64 outstanding = FHE.sub(amountDue, payment);
        session.outstanding = outstanding;
        _shareSessionValue(session, owner, outstanding);

        // Escrow balances never exceed what this contract holds, so the transfer moves the full payment.
        FHE.allowTransient(payment, address(token));
        euint64 paid = token.confidentialTransfer(owner, payment);

        uint256 machineId = session.machineId;
        euint64 income = FHE.add(_income[machineId], paid);
        _income[machineId] = income;
        FHE.allowThis(income);
        FHE.allow(income, owner);
        address auditor = registry.auditorOf(machineId);
        if (auditor != address(0)) FHE.allow(income, auditor);

        emit SettlementAttempted(sessionId);
    }

    function _setEscrow(address renter, euint64 balance) private {
        _escrow[renter] = balance;
        FHE.allowThis(balance);
        FHE.allow(balance, renter);
    }

    function _shareSessionValue(Session storage session, address owner, euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, session.renter);
        FHE.allow(value, owner);
        address auditor = registry.auditorOf(session.machineId);
        if (auditor != address(0)) FHE.allow(value, auditor);
    }

    function _requireSession(uint256 sessionId) private view returns (Session storage session) {
        session = _sessions[sessionId];
        if (session.renter == address(0)) revert UnknownSession(sessionId);
    }
}
