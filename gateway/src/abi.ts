// The slice of the StePay contracts the gateway touches. Kept in step with contracts/contracts/*.sol;
// the local end-to-end run (gateway/e2e/local.ts) fails if a signature drifts.
import { parseAbi } from 'viem';

export const usageMeterAbi = parseAbi([
  'function reportUsage(uint256 machineId, bytes32 encryptedUnits, bytes inputProof)',
  'function isOpen(uint256 machineId) view returns (bool)',
  'function reportCount(uint256 machineId) view returns (uint64)',
  'event UsageReported(uint256 indexed machineId, uint64 report)',
  'error NotGateway(uint256 machineId, address caller)',
  'error MeterNotOpen(uint256 machineId)',
]);

export const machineRegistryAbi = parseAbi([
  'function machine(uint256 machineId) view returns (address owner, address gateway, address auditor, bool active, string metadataURI)',
]);

export const stePayBillingAbi = parseAbi([
  'function sessionCount() view returns (uint256)',
  'function sessionInfo(uint256 sessionId) view returns (uint256 machineId, address renter, uint64 startedAt, uint64 endedAt, bool open)',
]);
