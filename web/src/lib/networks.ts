// The networks the app can run on, with the FHE chain settings and StePay deployment for each.
import { bscTestnet as bscTestnetFhe, hardhat as hardhatFhe, type FheChain } from '@zama-fhe/sdk/chains';
import type { Address, Chain } from 'viem';
import { bscTestnet, hardhat } from 'wagmi/chains';

export interface Deployment {
  chainId: number;
  token: Address;
  contracts: { MachineRegistry: Address; UsageMeter: Address; StePayBilling: Address };
}

export interface StePayNetwork {
  chain: Chain;
  fheChain: FheChain;
  rpcUrl: string;
  /** relayer: real FHE through Zama's relayer. cleartext: the local Hardhat stack, values not encrypted. */
  transport: 'relayer' | 'cleartext';
  explorer?: string;
  /** How the driver gets test tokens: mint the mock directly, or mint USDCMock and wrap it into cUSDCMock. */
  faucet: { kind: 'mint' } | { kind: 'wrap'; underlying: Address };
  /** Gateway service run for the public demo (gateway/src/serve.ts): it meters every open session on charge points that name it. */
  demoGateway?: Address;
  deployment?: Deployment;
}

const deployments = JSON.parse(process.env.NEXT_PUBLIC_STEPAY_DEPLOYMENTS ?? '{}') as Record<string, Deployment>;

// The SDK's `hardhat` preset carries the gateway values of the older local stack. These are the values of the
// v0.14 stack that `hardhat node` deploys (@fhevm/host-contracts-cleartext 0.14.2); see gateway/src/network.ts.
const localFheChain = {
  ...hardhatFhe,
  gatewayChainId: 100733346448153,
  verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297',
  verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721',
} as const satisfies FheChain;

const bscTestnetRpc = process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL || bscTestnetFhe.network;

const ALL_NETWORKS: readonly StePayNetwork[] = [
  {
    chain: bscTestnet,
    fheChain: { ...bscTestnetFhe, network: bscTestnetRpc },
    rpcUrl: bscTestnetRpc,
    transport: 'relayer',
    explorer: 'https://testnet.bscscan.com',
    // Zama's USDCMock on BSC testnet, from the protocol registry (testnet.json); anyone may mint it.
    faucet: { kind: 'wrap', underlying: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' },
    demoGateway: '0xF65a05BBb670c25b5f9bb36F899E63Aa4c4b2b0a',
    deployment: deployments[bscTestnet.id],
  },
  {
    chain: hardhat,
    fheChain: localFheChain,
    rpcUrl: 'http://127.0.0.1:8545',
    transport: 'cleartext',
    faucet: { kind: 'mint' },
    deployment: deployments[hardhat.id],
  },
];

/** The public build offers BSC testnet only; the local Hardhat chain is for development. */
export const NETWORKS = ALL_NETWORKS.filter(
  (network) => network.transport === 'relayer' || process.env.NEXT_PUBLIC_STEPAY_LOCAL_CHAIN === '1',
);

export function networkFor(chainId: number | undefined): StePayNetwork | undefined {
  return NETWORKS.find((network) => network.chain.id === chainId);
}
