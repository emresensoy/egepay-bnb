// Deploys MachineRegistry, UsageMeter and EgePayBilling, links them, and writes the addresses to
// deployments/<network>.json at the repository root.
//
//   npx hardhat run scripts/deploy.ts --network bscTestnet
//
// On BSC testnet billing settles in Zama's cUSDCMock; on a local chain a ConfidentialTokenMock is deployed.
import { mkdirSync, writeFileSync } from 'node:fs';

import { network } from 'hardhat';
import { type Address, formatEther, getAddress } from 'viem';

// From the Zama protocol registry (testnet.json, BNB_CONFIDENTIAL_USDC_MOCK), checked on-chain 2026-12-20.
const BSC_TESTNET_CUSDC_MOCK: Address = '0xbD875FBC6048461f703691793049Da082CeF9e78';

// Persistent networks only: the in-process Hardhat network forgets its contracts when the script ends.
const OUTPUT_NAMES: Record<string, string> = { bscTestnet: 'bsc-testnet', localhost: 'localhost' };

const { viem, networkName } = await network.getOrCreate();
const publicClient = await viem.getPublicClient();
const [deployer] = await viem.getWalletClients();
const chainId = await publicClient.getChainId();

const balance = await publicClient.getBalance({ address: deployer.account.address });
console.log(`network ${networkName} (chain ${String(chainId)}), deployer ${deployer.account.address}`);
console.log(`deployer balance ${formatEther(balance)}`);
if (balance === 0n) throw new Error('Deployer has no gas funds.');

let token: Address;
if (chainId === 97) {
  token = BSC_TESTNET_CUSDC_MOCK;
} else {
  token = (await viem.deployContract('ConfidentialTokenMock')).address;
  console.log(`ConfidentialTokenMock ${token}`);
}

const registry = await viem.deployContract('MachineRegistry');
console.log(`MachineRegistry ${registry.address}`);
const meter = await viem.deployContract('UsageMeter', [registry.address]);
console.log(`UsageMeter ${meter.address}`);
const billing = await viem.deployContract('EgePayBilling', [token, registry.address, meter.address]);
console.log(`EgePayBilling ${billing.address}`);

for (const hash of [
  await registry.write.setBilling([billing.address]),
  await meter.write.setBilling([billing.address]),
]) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Linking transaction ${hash} reverted.`);
}

const deployment = {
  chainId,
  deployer: deployer.account.address,
  deployedAt: new Date().toISOString(),
  blockNumber: Number(await publicClient.getBlockNumber()),
  token: getAddress(token),
  contracts: {
    MachineRegistry: registry.address,
    UsageMeter: meter.address,
    EgePayBilling: billing.address,
  },
  constructorArgs: {
    MachineRegistry: [],
    UsageMeter: [registry.address],
    EgePayBilling: [getAddress(token), registry.address, meter.address],
  },
};

const outputName = OUTPUT_NAMES[networkName];
if (outputName === undefined) {
  console.log('In-process network: addresses not saved.');
  console.log(JSON.stringify(deployment, null, 2));
} else {
  const dir = new URL('../../deployments/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  const file = new URL(`${outputName}.json`, dir);
  writeFileSync(file, `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(`saved ${file.pathname}`);
}
