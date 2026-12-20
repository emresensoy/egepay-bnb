'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { createConfig as createZamaConfig } from '@zama-fhe/react-sdk/wagmi';
import { cleartext, type RelayerConfig } from '@zama-fhe/sdk';
import { web } from '@zama-fhe/sdk/web';
import type { ReactNode } from 'react';
import { createConfig, http, WagmiProvider } from 'wagmi';
import { injected } from 'wagmi/connectors';

import { NETWORKS } from '@/lib/networks';

// Module-level: recreating either config on re-render would reset wallet and SDK state.
const [first, ...rest] = NETWORKS;
const wagmiConfig = createConfig({
  chains: [first.chain, ...rest.map((network) => network.chain)],
  connectors: [injected()],
  transports: Object.fromEntries(NETWORKS.map((network) => [network.chain.id, http(network.rpcUrl)])),
});

const zamaConfig = createZamaConfig({
  wagmiConfig,
  chains: [first.fheChain, ...rest.map((network) => network.fheChain)],
  relayers: Object.fromEntries(
    NETWORKS.map((network) => [network.chain.id, network.transport === 'relayer' ? web() : cleartext()]),
  ) as Record<number, RelayerConfig>,
});

const queryClient = new QueryClient();

export function Providers({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ZamaProvider config={zamaConfig}>{children}</ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
