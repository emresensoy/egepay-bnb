'use client';

import type { ReactNode } from 'react';
import type { Hex } from 'viem';
import { useReadContracts } from 'wagmi';

import { egePayBillingAbi, usageMeterAbi } from '@/lib/abi';
import { REFRESH_MS, type Session } from '@/lib/data';
import { formatCusd, formatEnergy, formatTime, shortAddress } from '@/lib/format';
import { useEgePay } from '@/lib/egepay';

import { Encrypted } from './Encrypted';

/** Sessions with their encrypted energy, cost and unpaid debt. */
export function Sessions({
  sessions,
  labels,
  actions,
}: {
  sessions: Session[];
  labels: Map<bigint, string>;
  /** Extra cell per row; `outstanding` is the unpaid-debt handle once the session is closed. */
  actions?: (session: Session, outstanding: Hex | undefined) => ReactNode;
}) {
  if (sessions.length === 0) return <p className="muted">No sessions yet.</p>;
  return (
    <table className="sessions">
      <thead>
        <tr>
          <th>#</th>
          <th>Charge point</th>
          <th>Driver</th>
          <th>Started</th>
          <th>Energy</th>
          <th>Cost</th>
          <th>Unpaid</th>
          {actions && <th />}
        </tr>
      </thead>
      <tbody>
        {sessions.map((session) => (
          <SessionRow
            key={String(session.id)}
            session={session}
            label={labels.get(session.chargePointId)}
            actions={actions}
          />
        ))}
      </tbody>
    </table>
  );
}

function SessionRow({
  session,
  label,
  actions,
}: {
  session: Session;
  label?: string;
  actions?: (session: Session, outstanding: Hex | undefined) => ReactNode;
}) {
  const { deployment } = useEgePay();
  const { UsageMeter, EgePayBilling } = deployment.contracts;
  const { data } = useReadContracts({
    contracts: [
      { address: EgePayBilling, abi: egePayBillingAbi, functionName: 'sessionAmounts', args: [session.id] },
      { address: UsageMeter, abi: usageMeterAbi, functionName: 'sessionUsage', args: [session.chargePointId] },
    ],
    query: { refetchInterval: session.open ? REFRESH_MS : false },
  });
  const [amounts, live] = data ?? [];
  const [usage, cost, outstanding] = amounts?.result ?? [];
  return (
    <tr>
      <td>{String(session.id)}</td>
      <td>{label ?? `#${String(session.chargePointId)}`}</td>
      <td className="mono" title={session.driver}>
        {shortAddress(session.driver)}
      </td>
      <td>{formatTime(session.startedAt)}</td>
      <td>
        {session.open ? (
          <>
            <Encrypted handle={live?.result} contract={UsageMeter} format={formatEnergy} /> <small>live</small>
          </>
        ) : (
          <Encrypted handle={usage} contract={EgePayBilling} format={formatEnergy} />
        )}
      </td>
      <td>
        {session.open ? (
          <span className="muted">at stop</span>
        ) : (
          <Encrypted handle={cost} contract={EgePayBilling} format={formatCusd} />
        )}
      </td>
      <td>
        {session.open ? (
          <span className="muted">—</span>
        ) : (
          <Encrypted handle={outstanding} contract={EgePayBilling} format={formatCusd} />
        )}
      </td>
      {actions && <td className="actions">{actions(session, outstanding)}</td>}
    </tr>
  );
}
