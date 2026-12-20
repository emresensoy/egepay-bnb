'use client';

// Public (unencrypted) EgePay state: which charge points and sessions exist and who is involved.
import type { Address } from 'viem';
import { useReadContract, useReadContracts } from 'wagmi';

import { machineRegistryAbi, egePayBillingAbi } from './abi';
import { useEgePay } from './egepay';

/** Public data refreshes this often so sessions started from another wallet show up. */
export const REFRESH_MS = 5_000;

export interface ChargePoint {
  id: bigint;
  owner: Address;
  gateway: Address;
  auditor: Address;
  active: boolean;
  label: string;
}

export interface Session {
  id: bigint;
  chargePointId: bigint;
  driver: Address;
  startedAt: bigint;
  endedAt: bigint;
  open: boolean;
}

function ids(count: bigint | undefined): bigint[] {
  return Array.from({ length: Number(count ?? 0n) }, (_, i) => BigInt(i + 1));
}

export function useChargePoints(): ChargePoint[] {
  const { deployment } = useEgePay();
  const address = deployment.contracts.MachineRegistry;
  const { data: count } = useReadContract({
    address,
    abi: machineRegistryAbi,
    functionName: 'machineCount',
    query: { refetchInterval: REFRESH_MS },
  });
  const list = ids(count);
  const { data } = useReadContracts({
    contracts: list.map((id) => ({ address, abi: machineRegistryAbi, functionName: 'machine', args: [id] }) as const),
    query: { refetchInterval: REFRESH_MS },
  });
  return list.flatMap((id, i) => {
    const result = data?.[i]?.result;
    if (!result) return [];
    const [owner, gateway, auditor, active, label] = result;
    return [{ id, owner, gateway, auditor, active, label }];
  });
}

export function useSessions(): Session[] {
  const { deployment } = useEgePay();
  const address = deployment.contracts.EgePayBilling;
  const { data: count } = useReadContract({
    address,
    abi: egePayBillingAbi,
    functionName: 'sessionCount',
    query: { refetchInterval: REFRESH_MS },
  });
  const list = ids(count);
  const { data } = useReadContracts({
    contracts: list.map((id) => ({ address, abi: egePayBillingAbi, functionName: 'sessionInfo', args: [id] }) as const),
    query: { refetchInterval: REFRESH_MS },
  });
  return list
    .flatMap((id, i) => {
      const result = data?.[i]?.result;
      if (!result) return [];
      const [chargePointId, driver, startedAt, endedAt, open] = result;
      return [{ id, chargePointId, driver, startedAt, endedAt, open }];
    })
    .reverse();
}

export function sameAddress(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();
}
