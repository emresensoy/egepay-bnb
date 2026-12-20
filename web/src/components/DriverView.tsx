'use client';

import { useDecryptValues, useShield } from '@zama-fhe/react-sdk';
import { isEncryptedValueZero } from '@zama-fhe/sdk';
import { useState } from 'react';
import { parseAbi, type Hex } from 'viem';
import { useReadContract, useReadContracts, useWriteContract } from 'wagmi';

import { confidentialTokenMockAbi, stePayBillingAbi, machineRegistryAbi } from '@/lib/abi';
import { REFRESH_MS, sameAddress, useChargePoints, useSessions, type ChargePoint } from '@/lib/data';
import { formatCusd, parseCusd } from '@/lib/format';
import { useAction, useEncryptUint64, useStePay } from '@/lib/stepay';

import { ActionStatus } from './ActionStatus';
import { ChargePointFacts } from './ChargePointFacts';
import { Encrypted } from './Encrypted';
import { Sessions } from './Sessions';

const FAUCET_AMOUNT = 100_000_000n; // 100 cUSD
const OPERATOR_DAYS = 30;
const usdcMockAbi = parseAbi(['function mint(address to, uint256 amount)']);

export function DriverView() {
  const { account, deployment } = useStePay();
  const points = useChargePoints();
  const { data: approvals } = useReadContracts({
    contracts: points.map(
      (point) =>
        ({
          address: deployment.contracts.MachineRegistry,
          abi: machineRegistryAbi,
          functionName: 'isApprovedRenter',
          args: [point.id, account],
        }) as const,
    ),
    query: { refetchInterval: REFRESH_MS },
  });
  const approved = points.filter((_, i) => approvals?.[i]?.result === true);
  const sessions = useSessions().filter((session) => sameAddress(session.driver, account));
  const labels = new Map(points.map((point) => [point.id, point.label]));
  return (
    <>
      <Wallet />
      <section className="panel">
        <h2>Charge points you may use</h2>
        {approved.length === 0 && (
          <p className="muted">No owner has approved your address yet. Send it to a charge-point owner.</p>
        )}
        <div className="cards">
          {approved.map((point) => (
            <ApprovedChargePoint key={String(point.id)} point={point} />
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>Your sessions</h2>
        <Sessions
          sessions={sessions}
          labels={labels}
          actions={(session, outstanding) => (
            <SessionActions id={session.id} open={session.open} outstanding={outstanding} />
          )}
        />
      </section>
    </>
  );
}

function Wallet() {
  const { account, deployment, network } = useStePay();
  const billing = deployment.contracts.StePayBilling;
  const token = deployment.token;
  const encrypt = useEncryptUint64();
  const { writeContractAsync } = useWriteContract();
  const shield = useShield({ address: token });
  const { state, run, busy } = useAction();
  const [deposit, setDeposit] = useState('10');
  const [withdraw, setWithdraw] = useState('');
  const { data } = useReadContracts({
    contracts: [
      { address: token, abi: confidentialTokenMockAbi, functionName: 'confidentialBalanceOf', args: [account] },
      { address: billing, abi: stePayBillingAbi, functionName: 'escrowOf', args: [account] },
      { address: token, abi: confidentialTokenMockAbi, functionName: 'isOperator', args: [account, billing] },
    ],
    query: { refetchInterval: REFRESH_MS },
  });
  const [balance, escrow, operator] = data ?? [];

  const faucet = () =>
    run('Get 100 test cUSD', async (send) => {
      if (network.faucet.kind === 'mint') {
        await send(
          writeContractAsync({
            address: token,
            abi: confidentialTokenMockAbi,
            functionName: 'mint',
            args: [account, FAUCET_AMOUNT],
          }),
        );
      } else {
        await send(
          writeContractAsync({
            address: network.faucet.underlying,
            abi: usdcMockAbi,
            functionName: 'mint',
            args: [account, FAUCET_AMOUNT],
          }),
        );
        await shield.mutateAsync({ amount: FAUCET_AMOUNT });
      }
    });

  const fund = () =>
    run('Deposit to escrow', async (send) => {
      const amount = parseCusd(deposit);
      if (operator?.result !== true) {
        // Billing pulls the deposit with confidentialTransferFrom, so it must be the driver's operator first.
        const until = Math.floor(Date.now() / 1000) + OPERATOR_DAYS * 86_400;
        await send(
          writeContractAsync({
            address: token,
            abi: confidentialTokenMockAbi,
            functionName: 'setOperator',
            args: [billing, until],
          }),
        );
      }
      const [encryptedAmount, proof] = await encrypt(billing, amount);
      await send(
        writeContractAsync({
          address: billing,
          abi: stePayBillingAbi,
          functionName: 'deposit',
          args: [encryptedAmount, proof],
        }),
      );
    });

  const takeOut = () =>
    run('Withdraw from escrow', async (send) => {
      const [encryptedAmount, proof] = await encrypt(billing, parseCusd(withdraw));
      await send(
        writeContractAsync({
          address: billing,
          abi: stePayBillingAbi,
          functionName: 'withdraw',
          args: [encryptedAmount, proof],
        }),
      );
    });

  return (
    <section className="panel">
      <h2>Wallet and escrow</h2>
      <dl className="facts">
        <dt>cUSD balance</dt>
        <dd>
          <Encrypted handle={balance?.result} contract={token} format={formatCusd} />
        </dd>
        <dt>Escrow</dt>
        <dd>
          <Encrypted handle={escrow?.result} contract={billing} format={formatCusd} />
        </dd>
      </dl>
      <div className="row">
        <button className="secondary" disabled={busy} onClick={() => void faucet()}>
          {network.faucet.kind === 'mint' ? 'Mint 100 test cUSD' : 'Mint and wrap 100 test USDC'}
        </button>
      </div>
      <div className="row">
        <input value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" />
        <button disabled={busy} onClick={() => void fund()}>
          Encrypt and deposit
        </button>
      </div>
      <div className="row">
        <input
          value={withdraw}
          onChange={(e) => setWithdraw(e.target.value)}
          inputMode="decimal"
          placeholder="amount"
        />
        <button className="secondary" disabled={busy || withdraw === ''} onClick={() => void takeOut()}>
          Encrypt and withdraw
        </button>
      </div>
      <p className="hint">
        Amounts are encrypted in your browser. A withdrawal larger than your escrow moves nothing, and nobody can tell
        from the chain which one happened. The test-token faucet amount itself is public.
      </p>
      <ActionStatus state={state} />
    </section>
  );
}

function ApprovedChargePoint({ point }: { point: ChargePoint }) {
  const { deployment } = useStePay();
  const billing = deployment.contracts.StePayBilling;
  const { writeContractAsync } = useWriteContract();
  const { state, run, busy } = useAction();
  const { data: active } = useReadContract({
    address: billing,
    abi: stePayBillingAbi,
    functionName: 'activeSession',
    args: [point.id],
    query: { refetchInterval: REFRESH_MS },
  });
  const free = active === 0n && point.active;
  return (
    <article className="card">
      <h3>
        #{String(point.id)} {point.label}
      </h3>
      <ChargePointFacts point={point} show={{}} />
      <button
        disabled={busy || !free}
        onClick={() =>
          void run('Start charging', async (send) => {
            await send(
              writeContractAsync({
                address: billing,
                abi: stePayBillingAbi,
                functionName: 'startSession',
                args: [point.id],
              }),
            );
          })
        }
      >
        {free ? 'Start charging' : point.active ? 'In use' : 'Inactive'}
      </button>
      <ActionStatus state={state} />
    </article>
  );
}

function SessionActions({ id, open, outstanding }: { id: bigint; open: boolean; outstanding: Hex | undefined }) {
  const { deployment, unlocked } = useStePay();
  const billing = deployment.contracts.StePayBilling;
  const { writeContractAsync } = useWriteContract();
  const { state, run, busy } = useAction();
  // Same query as the "Unpaid" cell, so this reuses its result instead of decrypting twice.
  const owed = Boolean(outstanding) && !open && unlocked && !isEncryptedValueZero(outstanding as Hex);
  const { data } = useDecryptValues(owed ? [{ encryptedValue: outstanding as Hex, contractAddress: billing }] : [], {
    enabled: owed,
  });
  const unpaid = outstanding ? data?.[outstanding] : undefined;
  if (!open && !(typeof unpaid === 'bigint' && unpaid > 0n)) return <ActionStatus state={state} />;
  const functionName = open ? 'stopSession' : 'retrySettlement';
  return (
    <>
      <button
        className={open ? undefined : 'secondary'}
        disabled={busy}
        onClick={() =>
          void run(open ? 'Stop and pay' : 'Retry payment', async (send) => {
            await send(writeContractAsync({ address: billing, abi: stePayBillingAbi, functionName, args: [id] }));
          })
        }
      >
        {open ? 'Stop and pay' : 'Retry payment'}
      </button>
      <ActionStatus state={state} />
    </>
  );
}
