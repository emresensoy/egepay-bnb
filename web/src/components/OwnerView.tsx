'use client';

import { useState, type FormEvent } from 'react';
import { getAddress, isAddress, zeroAddress } from 'viem';
import { useReadContract, useWriteContract } from 'wagmi';

import { machineRegistryAbi } from '@/lib/abi';
import { sameAddress, useChargePoints, useSessions, type ChargePoint } from '@/lib/data';
import { parseTariff, shortAddress } from '@/lib/format';
import { useAction, useEncryptUint64, useStePay } from '@/lib/stepay';

import { ActionStatus } from './ActionStatus';
import { ChargePointFacts } from './ChargePointFacts';
import { Sessions } from './Sessions';

const MAX_TARIFF = 2n ** 32n - 1n; // the registry clamps tariffs to uint32 base units per Wh

export function OwnerView() {
  const { account } = useStePay();
  const points = useChargePoints().filter((point) => sameAddress(point.owner, account));
  const sessions = useSessions().filter((session) => points.some((point) => point.id === session.chargePointId));
  const labels = new Map(points.map((point) => [point.id, point.label]));
  return (
    <>
      <RegisterChargePoint />
      <section className="panel">
        <h2>Your charge points</h2>
        {points.length === 0 && <p className="muted">None yet. Register one above.</p>}
        <div className="cards">
          {points.map((point) => (
            <OwnedChargePoint key={String(point.id)} point={point} />
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>Sessions on your charge points</h2>
        <Sessions sessions={sessions} labels={labels} />
      </section>
    </>
  );
}

function RegisterChargePoint() {
  const { deployment, network } = useStePay();
  const demoGateway = network.demoGateway;
  const registry = deployment.contracts.MachineRegistry;
  const encrypt = useEncryptUint64();
  const { writeContractAsync } = useWriteContract();
  const { state, run, busy } = useAction();
  const [label, setLabel] = useState('');
  const [gateway, setGateway] = useState<string>(demoGateway ?? '');
  const [tariff, setTariff] = useState('0.30');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run('Register charge point', async (send) => {
      if (!isAddress(gateway)) throw new Error('Gateway must be an address.');
      const perWh = parseTariff(tariff);
      if (perWh > MAX_TARIFF) throw new Error('Tariff is too high.');
      const [encryptedTariff, proof] = await encrypt(registry, perWh);
      await send(
        writeContractAsync({
          address: registry,
          abi: machineRegistryAbi,
          functionName: 'registerMachine',
          args: [getAddress(gateway), encryptedTariff, proof, label.trim()],
        }),
      );
    });
  };

  return (
    <section className="panel">
      <h2>Register a charge point</h2>
      <form className="form" onSubmit={submit}>
        <label>
          Label (public)
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Depot A · 50 kW DC" required />
        </label>
        <label>
          Gateway address (public)
          <input value={gateway} onChange={(e) => setGateway(e.target.value)} placeholder="0x…" required />
        </label>
        {demoGateway && (
          <p className="hint">
            {sameAddress(gateway, demoGateway) ? (
              <>
                This is the StePay demo gateway. While a session is open it reports a simulated 11 kW charge, sped up
                30×, every 20 seconds for up to 10 minutes. Each reading is encrypted before it is sent.
              </>
            ) : (
              <>
                Enter your own gateway, or{' '}
                <button type="button" className="link" onClick={() => setGateway(demoGateway)}>
                  use the demo gateway
                </button>{' '}
                that reports simulated charging for you.
              </>
            )}
          </p>
        )}
        <label>
          Tariff in cUSD per kWh (encrypted in your browser)
          <input value={tariff} onChange={(e) => setTariff(e.target.value)} inputMode="decimal" required />
        </label>
        <button disabled={busy}>Encrypt tariff and register</button>
      </form>
      <ActionStatus state={state} />
    </section>
  );
}

function OwnedChargePoint({ point }: { point: ChargePoint }) {
  const { deployment } = useStePay();
  const registry = deployment.contracts.MachineRegistry;
  const encrypt = useEncryptUint64();
  const { writeContractAsync } = useWriteContract();
  const { state, run, busy } = useAction();
  const [driver, setDriver] = useState('');
  const [auditor, setAuditor] = useState('');
  const [tariff, setTariff] = useState('');
  const { data: drivers } = useReadContract({
    address: registry,
    abi: machineRegistryAbi,
    functionName: 'renters',
    args: [point.id],
  });

  const write = (label: string, functionName: 'approveRenter' | 'revokeRenter' | 'setAuditor', target: string) =>
    run(label, async (send) => {
      if (!isAddress(target)) throw new Error('Enter a valid address.');
      await send(
        writeContractAsync({ address: registry, abi: machineRegistryAbi, functionName, args: [point.id, target] }),
      );
    });

  return (
    <article className="card">
      <h3>
        #{String(point.id)} {point.label}
      </h3>
      <ChargePointFacts point={point} show={{ lifetime: true, income: true }} />

      <h4>Approved drivers</h4>
      <ul className="addresses">
        {(drivers ?? []).map((address) => (
          <li key={address}>
            <span className="mono" title={address}>
              {shortAddress(address)}
            </span>
            <button
              className="link"
              disabled={busy}
              onClick={() => void write('Revoke driver', 'revokeRenter', address)}
            >
              revoke
            </button>
          </li>
        ))}
        {drivers?.length === 0 && <li className="muted">none</li>}
      </ul>
      <div className="row">
        <input value={driver} onChange={(e) => setDriver(e.target.value)} placeholder="driver address" />
        <button disabled={busy} onClick={() => void write('Approve driver', 'approveRenter', driver)}>
          Approve
        </button>
      </div>

      <h4>Auditor</h4>
      <p>
        {point.auditor === zeroAddress ? (
          <span className="muted">none</span>
        ) : (
          <>
            <span className="mono" title={point.auditor}>
              {shortAddress(point.auditor)}
            </span>{' '}
            <button
              className="link"
              disabled={busy}
              onClick={() => void write('Remove auditor', 'setAuditor', zeroAddress)}
            >
              remove
            </button>
          </>
        )}
      </p>
      <div className="row">
        <input value={auditor} onChange={(e) => setAuditor(e.target.value)} placeholder="auditor address" />
        <button disabled={busy} onClick={() => void write('Set auditor', 'setAuditor', auditor)}>
          Set auditor
        </button>
      </div>

      <h4>Settings</h4>
      <div className="row">
        <input
          value={tariff}
          onChange={(e) => setTariff(e.target.value)}
          placeholder="new tariff, cUSD/kWh"
          inputMode="decimal"
        />
        <button
          disabled={busy || tariff === ''}
          onClick={() =>
            void run('Change tariff', async (send) => {
              const perWh = parseTariff(tariff);
              if (perWh > MAX_TARIFF) throw new Error('Tariff is too high.');
              const [encryptedTariff, proof] = await encrypt(registry, perWh);
              await send(
                writeContractAsync({
                  address: registry,
                  abi: machineRegistryAbi,
                  functionName: 'setUnitPrice',
                  args: [point.id, encryptedTariff, proof],
                }),
              );
            })
          }
        >
          Encrypt and set tariff
        </button>
      </div>
      <button
        className="secondary"
        disabled={busy}
        onClick={() =>
          void run(point.active ? 'Deactivate' : 'Activate', async (send) => {
            await send(
              writeContractAsync({
                address: registry,
                abi: machineRegistryAbi,
                functionName: 'setActive',
                args: [point.id, !point.active],
              }),
            );
          })
        }
      >
        {point.active ? 'Deactivate' : 'Activate'}
      </button>
      <ActionStatus state={state} />
    </article>
  );
}
