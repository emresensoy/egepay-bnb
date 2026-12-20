// Reading machine state and sending encrypted usage reports.
import { parseEventLogs, zeroAddress, type Address, type Hash } from 'viem';

import { machineRegistryAbi, usageMeterAbi } from './abi.ts';
import type { GatewayContext } from './network.ts';

/** UsageMeter clamps each report and the session total to this (uint32 max). */
export const MAX_UNITS = 2n ** 32n - 1n;

export interface MachineStatus {
  machineId: bigint;
  exists: boolean;
  owner: Address;
  gateway: Address;
  active: boolean;
  metadataURI: string;
  meterOpen: boolean;
  reports: bigint;
  /** True when this gateway's key is the one the registry accepts reports from. */
  isOurGateway: boolean;
}

export async function machineStatus(ctx: GatewayContext, machineId: bigint): Promise<MachineStatus> {
  const { MachineRegistry, UsageMeter } = ctx.deployment.contracts;
  const [[owner, gateway, , active, metadataURI], meterOpen, reports] = await Promise.all([
    ctx.publicClient.readContract({
      address: MachineRegistry,
      abi: machineRegistryAbi,
      functionName: 'machine',
      args: [machineId],
    }),
    ctx.publicClient.readContract({
      address: UsageMeter,
      abi: usageMeterAbi,
      functionName: 'isOpen',
      args: [machineId],
    }),
    ctx.publicClient.readContract({
      address: UsageMeter,
      abi: usageMeterAbi,
      functionName: 'reportCount',
      args: [machineId],
    }),
  ]);
  return {
    machineId,
    exists: owner !== zeroAddress,
    owner,
    gateway,
    active,
    metadataURI,
    meterOpen,
    reports,
    isOurGateway: gateway === ctx.account.address,
  };
}

/** The report was broadcast but its outcome is unknown: it may still be mined, so its units must not be resent. */
export class ReportOutcomeUnknownError extends Error {
  readonly hash: Hash;
  constructor(hash: Hash, cause: unknown) {
    super(`Report ${hash} was sent but its receipt could not be read.`, { cause });
    this.hash = hash;
  }
}

export interface ReportResult {
  hash: Hash;
  /** Sequence number the meter assigned, from the UsageReported event. */
  report: bigint;
  encryptMs: number;
  confirmMs: number;
}

/**
 * Encrypts `units` for the UsageMeter, bound to this gateway's address, and reports it.
 * Only the encrypted handle and its proof leave this process.
 */
export async function reportUsage(ctx: GatewayContext, machineId: bigint, units: bigint): Promise<ReportResult> {
  if (units < 0n || units > MAX_UNITS) throw new RangeError(`units must be within 0..${String(MAX_UNITS)}`);
  const meter = ctx.deployment.contracts.UsageMeter;

  const encryptStart = performance.now();
  const { encryptedValues, inputProof } = await ctx.sdk.encrypt({
    values: [{ type: 'euint64', value: units }],
    contractAddress: meter,
    userAddress: ctx.account.address,
  });
  const encryptMs = performance.now() - encryptStart;

  const sendStart = performance.now();
  // simulateContract surfaces NotGateway / MeterNotOpen as decoded errors before any gas is spent.
  const { request } = await ctx.publicClient.simulateContract({
    account: ctx.account,
    address: meter,
    abi: usageMeterAbi,
    functionName: 'reportUsage',
    args: [machineId, encryptedValues[0], inputProof],
  });
  const hash = await ctx.walletClient.writeContract(request);
  let receipt;
  try {
    receipt = await ctx.publicClient.waitForTransactionReceipt({ hash });
  } catch (error) {
    throw new ReportOutcomeUnknownError(hash, error);
  }
  if (receipt.status !== 'success') throw new Error(`reportUsage transaction ${hash} reverted.`);
  const confirmMs = performance.now() - sendStart;

  const [event] = parseEventLogs({ abi: usageMeterAbi, eventName: 'UsageReported', logs: receipt.logs }).filter(
    (log) => log.address.toLowerCase() === meter.toLowerCase(),
  );
  if (event === undefined) throw new Error(`No UsageReported event in ${hash}.`);
  return { hash, report: event.args.report, encryptMs, confirmMs };
}
