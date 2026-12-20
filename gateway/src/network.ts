// Network selection, deployed addresses and the clients the gateway signs with.
//
// localhost runs the Hardhat node's cleartext FHEVM stack (values are not really encrypted there);
// bscTestnet runs real FHE through Zama's relayer and coprocessors.
import { readFileSync } from 'node:fs';

import { cleartext, MemoryStorage, ZamaSDK, type RelayerConfig } from '@zama-fhe/sdk';
import { bscTestnet, hardhat, type FheChain } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
  type Transport,
  type Account,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet as viemBscTestnet, hardhat as viemHardhat } from 'viem/chains';

interface NetworkDefinition {
  /** File name under deployments/ written by contracts/scripts/deploy.ts. */
  deployment: string;
  chain: Chain;
  fheChain: FheChain;
  rpcEnv: string;
  relayer: () => RelayerConfig;
}

// The SDK's `hardhat` preset still carries the gateway values of the older local stack. The v0.14 stack that
// `hardhat node` deploys (@fhevm/host-contracts-cleartext 0.14.2, ts/cleartext-config.ts) signs inputs and
// decryptions for this gateway chain and these verifying contracts; with the preset's values every input proof
// fails verification.
const localFheChain = {
  ...hardhat,
  gatewayChainId: 100733346448153,
  verifyingContractAddressInputVerification: '0x6189F6c0c3E40B4a3c72ec86262295D78d845297',
  verifyingContractAddressDecryption: '0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721',
} as const satisfies FheChain;

const NETWORKS = {
  localhost: {
    deployment: 'localhost',
    chain: viemHardhat,
    fheChain: localFheChain,
    rpcEnv: 'LOCALHOST_RPC_URL',
    relayer: () => cleartext(),
  },
  bscTestnet: {
    deployment: 'bsc-testnet',
    chain: viemBscTestnet,
    fheChain: bscTestnet,
    rpcEnv: 'BSC_TESTNET_RPC_URL',
    relayer: () => node(),
  },
} as const satisfies Record<string, NetworkDefinition>;

export type NetworkName = keyof typeof NETWORKS;

export function isNetworkName(name: string): name is NetworkName {
  return Object.hasOwn(NETWORKS, name);
}

export const NETWORK_NAMES = Object.keys(NETWORKS) as NetworkName[];

export interface Deployment {
  chainId: number;
  token: Address;
  contracts: { MachineRegistry: Address; UsageMeter: Address; EgePayBilling: Address };
}

export interface GatewayContext {
  network: NetworkName;
  deployment: Deployment;
  account: Account;
  publicClient: PublicClient<Transport, Chain>;
  walletClient: WalletClient<Transport, Chain, Account>;
  sdk: ZamaSDK;
}

const REPO_ROOT = new URL('../../', import.meta.url);

/** Loads the repository's .env (never committed) without overriding variables already set. */
export function loadEnv(): void {
  try {
    process.loadEnvFile(new URL('.env', REPO_ROOT));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export function readDeployment(network: NetworkName): Deployment {
  const file = new URL(`deployments/${NETWORKS[network].deployment}.json`, REPO_ROOT);
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error(`No deployment for ${network}: run the contracts deploy script first (${file.pathname}).`);
  }
  const deployment = JSON.parse(raw) as Deployment;
  if (deployment.chainId !== NETWORKS[network].chain.id) {
    throw new Error(`${file.pathname} is for chain ${String(deployment.chainId)}, not ${network}.`);
  }
  return deployment;
}

export function readGatewayKey(): Hex {
  const key = process.env.GATEWAY_PRIVATE_KEY;
  if (!key) throw new Error('GATEWAY_PRIVATE_KEY is not set (see .env.example).');
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('GATEWAY_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key.');
  return key as Hex;
}

/**
 * Builds the clients for one signing account (the gateway's, unless another key is given).
 * Call `sdk.terminate()` when done so the FHE worker exits.
 */
export function connect(network: NetworkName, privateKey: Hex = readGatewayKey()): GatewayContext {
  const definition = NETWORKS[network];
  const rpcUrl = process.env[definition.rpcEnv] || definition.fheChain.network;
  const deployment = readDeployment(network);
  const account = privateKeyToAccount(privateKey);
  const transport = http(rpcUrl);
  const publicClient = createPublicClient({ chain: definition.chain, transport });
  const walletClient = createWalletClient({ account, chain: definition.chain, transport });
  const fheChain: FheChain = { ...definition.fheChain, network: rpcUrl };
  const sdk = new ZamaSDK(
    createConfig({
      chains: [fheChain],
      publicClient,
      walletClient,
      // Permits and transport keys live only as long as this process.
      storage: new MemoryStorage(),
      relayers: { [fheChain.id]: definition.relayer() },
    }),
  );
  return {
    network,
    deployment: { ...deployment, token: getAddress(deployment.token) },
    account,
    publicClient,
    walletClient,
    sdk,
  };
}
