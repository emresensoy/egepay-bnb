'use client';

import { useReadContracts } from 'wagmi';

import { machineRegistryAbi, stePayBillingAbi, usageMeterAbi } from '@/lib/abi';
import { REFRESH_MS, type ChargePoint } from '@/lib/data';
import { formatCusd, formatEnergy, formatTariff, shortAddress } from '@/lib/format';
import { useStePay } from '@/lib/stepay';

import { Encrypted } from './Encrypted';

/** Public and encrypted facts about one charge point. `show` picks the encrypted values worth asking for. */
export function ChargePointFacts({
  point,
  show,
}: {
  point: ChargePoint;
  show: { lifetime?: boolean; income?: boolean };
}) {
  const { deployment } = useStePay();
  const { MachineRegistry, UsageMeter, StePayBilling } = deployment.contracts;
  const { data } = useReadContracts({
    contracts: [
      { address: MachineRegistry, abi: machineRegistryAbi, functionName: 'unitPrice', args: [point.id] },
      { address: UsageMeter, abi: usageMeterAbi, functionName: 'lifetimeUsage', args: [point.id] },
      { address: StePayBilling, abi: stePayBillingAbi, functionName: 'incomeOf', args: [point.id] },
      { address: UsageMeter, abi: usageMeterAbi, functionName: 'isOpen', args: [point.id] },
      { address: UsageMeter, abi: usageMeterAbi, functionName: 'reportCount', args: [point.id] },
    ],
    query: { refetchInterval: REFRESH_MS },
  });
  const [tariff, lifetime, income, open, reports] = data ?? [];
  return (
    <dl className="facts">
      <dt>Tariff</dt>
      <dd>
        <Encrypted handle={tariff?.result} contract={MachineRegistry} format={formatTariff} />
      </dd>
      {show.lifetime && (
        <>
          <dt>Lifetime energy</dt>
          <dd>
            <Encrypted handle={lifetime?.result} contract={UsageMeter} format={formatEnergy} />
          </dd>
        </>
      )}
      {show.income && (
        <>
          <dt>Income</dt>
          <dd>
            <Encrypted handle={income?.result} contract={StePayBilling} format={formatCusd} />
          </dd>
        </>
      )}
      <dt>Status</dt>
      <dd>
        {point.active ? (open?.result ? 'charging' : 'available') : 'inactive'} · {String(reports?.result ?? 0n)}{' '}
        readings
      </dd>
      <dt>Gateway</dt>
      <dd className="mono" title={point.gateway}>
        {shortAddress(point.gateway)}
      </dd>
    </dl>
  );
}
