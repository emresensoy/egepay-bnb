'use client';

import { useState } from 'react';
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from 'wagmi';

import { shortAddress } from '@/lib/format';
import { NETWORKS, networkFor } from '@/lib/networks';
import { StePayProvider, useStePay } from '@/lib/stepay';

import { AuditorView } from './AuditorView';
import { ConfidentialityPanel } from './ConfidentialityPanel';
import { DriverView } from './DriverView';
import { OwnerView } from './OwnerView';

export type Role = 'owner' | 'driver' | 'auditor';

const ROLES: { key: Role; title: string; blurb: string }[] = [
  {
    key: 'owner',
    title: 'Charge-point owner',
    blurb: 'Register charge points, set encrypted tariffs, approve drivers.',
  },
  { key: 'driver', title: 'Driver / fleet', blurb: 'Fund escrow, charge, see your own energy and costs.' },
  { key: 'auditor', title: 'Auditor', blurb: 'Read the values an owner disclosed to you.' },
];

export function App() {
  const [role, setRole] = useState<Role>('owner');
  return (
    <div className="page">
      <Header />
      <StePayProvider fallback={<Gate />}>
        <nav className="tabs">
          {ROLES.map((r) => (
            <button key={r.key} className={r.key === role ? 'active' : undefined} onClick={() => setRole(r.key)}>
              {r.title}
            </button>
          ))}
        </nav>
        <p className="blurb">{ROLES.find((r) => r.key === role)?.blurb}</p>
        <Workspace role={role} />
      </StePayProvider>
    </div>
  );
}

function Workspace({ role }: { role: Role }) {
  const { network, unlocked, unlock, unlocking } = useStePay();
  return (
    <div className="workspace">
      <main>
        {!unlocked && (
          <div className="panel unlock">
            <p>
              Encrypted values stay hidden until you sign a decryption permit. It costs no gas and lets this browser
              decrypt only the values the contracts shared with your address.
            </p>
            <button onClick={unlock} disabled={unlocking}>
              {unlocking ? 'Waiting for signature…' : 'Unlock my encrypted values'}
            </button>
          </div>
        )}
        {role === 'owner' && <OwnerView />}
        {role === 'driver' && <DriverView />}
        {role === 'auditor' && <AuditorView />}
      </main>
      <ConfidentialityPanel role={role} cleartext={network.transport === 'cleartext'} />
    </div>
  );
}

function Header() {
  const { address, chainId, isConnected } = useConnection();
  const { mutate: connect, isPending } = useConnect();
  const connectors = useConnectors();
  const { mutate: disconnect } = useDisconnect();
  const network = networkFor(chainId);
  return (
    <header className="header">
      <div>
        <h1>StePay</h1>
        <p className="tagline">Confidential EV charging payments on BNB Chain, powered by Zama FHE</p>
      </div>
      <div className="account">
        {isConnected && address ? (
          <>
            <span className="badge">{network ? network.chain.name : `chain ${String(chainId)}`}</span>
            <span className="badge mono">{shortAddress(address)}</span>
            <button className="secondary" onClick={() => disconnect()}>
              Disconnect
            </button>
          </>
        ) : (
          <button onClick={() => connectors[0] && connect({ connector: connectors[0] })} disabled={isPending}>
            {isPending ? 'Connecting…' : 'Connect wallet'}
          </button>
        )}
      </div>
    </header>
  );
}

/** Shown until a wallet is connected to a network with a StePay deployment. */
function Gate() {
  const { isConnected, chainId } = useConnection();
  const { mutate: switchChain } = useSwitchChain();
  if (!isConnected) {
    return (
      <div className="panel">
        <h2>Pay for charging without publishing what you charge</h2>
        <p>
          Charge-point owners set encrypted tariffs. The charger&apos;s gateway reports encrypted energy readings. The
          contract computes <code>cost = tariff × energy</code> on encrypted values and pays the owner from the
          driver&apos;s encrypted escrow. Only the parties involved can decrypt their own numbers.
        </p>
        <p>Connect a wallet to continue.</p>
      </div>
    );
  }
  const current = networkFor(chainId);
  return (
    <div className="panel">
      <h2>{current ? `StePay is not deployed on ${current.chain.name} yet` : 'Unsupported network'}</h2>
      <p>Switch to a network with a StePay deployment:</p>
      <div className="row">
        {NETWORKS.filter((network) => network.deployment).map((network) => (
          <button key={network.chain.id} onClick={() => switchChain({ chainId: network.chain.id })}>
            {network.chain.name}
          </button>
        ))}
      </div>
    </div>
  );
}
