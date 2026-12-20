'use client';

// Shared state for the views: the connected account, the network's deployment, the decryption permit and a
// helper that sends a transaction and refreshes every query once it is mined.
import { useQueryClient } from '@tanstack/react-query';
import { useEncrypt, useGrantPermit, useHasPermit } from '@zama-fhe/react-sdk';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Address, Hash, Hex } from 'viem';
import { useConfig, useConnection } from 'wagmi';
import { waitForTransactionReceipt } from 'wagmi/actions';

import { errorMessage } from './format';
import { networkFor, type Deployment, type EgePayNetwork } from './networks';

export interface EgePayContext {
  account: Address;
  network: EgePayNetwork;
  deployment: Deployment;
  /** True once the user signed a decryption permit covering every EgePay contract and the token. */
  unlocked: boolean;
  unlock: () => void;
  unlocking: boolean;
}

const Context = createContext<EgePayContext | null>(null);

export function useEgePay(): EgePayContext {
  const value = useContext(Context);
  if (!value) throw new Error('useEgePay must be used inside <EgePayProvider>');
  return value;
}

/** Renders `fallback` until a wallet is connected to a network with a EgePay deployment. */
export function EgePayProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const { address, chainId } = useConnection();
  const network = networkFor(chainId);
  const deployment = network?.deployment;
  const contracts = useMemo(
    () =>
      deployment
        ? [
            deployment.contracts.MachineRegistry,
            deployment.contracts.UsageMeter,
            deployment.contracts.EgePayBilling,
            deployment.token,
          ]
        : [],
    [deployment],
  );
  const { data: hasPermit } = useHasPermit({ contractAddresses: contracts }, { enabled: Boolean(address) });
  const grant = useGrantPermit();

  if (!address || !network || !deployment) return <>{fallback}</>;
  const value: EgePayContext = {
    account: address,
    network,
    deployment,
    unlocked: hasPermit === true,
    unlock: () => grant.mutate(contracts),
    unlocking: grant.isPending,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export interface TxState {
  busy?: string;
  error?: string;
  done?: string;
}

/** Runs one user action (possibly several transactions) and reports its state. */
export function useAction() {
  const config = useConfig();
  const queryClient = useQueryClient();
  const [state, setState] = useState<TxState>({});

  const run = useCallback(
    async (label: string, action: (send: (hash: Promise<Hash>) => Promise<void>) => Promise<void>) => {
      setState({ busy: label });
      try {
        await action(async (pending) => {
          const receipt = await waitForTransactionReceipt(config, { hash: await pending });
          if (receipt.status !== 'success') throw new Error(`Transaction ${receipt.transactionHash} reverted.`);
        });
        await queryClient.invalidateQueries();
        setState({ done: label });
      } catch (error) {
        setState({ error: errorMessage(error) });
      }
    },
    [config, queryClient],
  );

  return { state, run, busy: state.busy !== undefined };
}

/** Encrypts one uint64 for `contract`, bound to the connected account. */
export function useEncryptUint64() {
  const { account } = useEgePay();
  const encrypt = useEncrypt();
  return useCallback(
    async (contract: Address, value: bigint): Promise<readonly [Hex, Hex]> => {
      const { encryptedValues, inputProof } = await encrypt.mutateAsync({
        values: [{ type: 'euint64', value }],
        contractAddress: contract,
        userAddress: account,
      });
      return [encryptedValues[0], inputProof] as const;
    },
    [account, encrypt],
  );
}
