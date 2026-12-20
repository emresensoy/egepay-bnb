// End-to-end run on BNB Smart Chain testnet against the deployed contracts and Zama's relayer:
// the deployer registers a charge point with an encrypted tariff and appoints an auditor, a driver wraps test USDC
// into cUSDCMock and funds escrow, the gateway CLI reports encrypted energy, the session settles, and each party
// decrypts only what it was granted.
//
//   npm run deploy:bscTestnet -w contracts   # writes deployments/bsc-testnet.json
//   npm run e2e:testnet -w gateway
//
// Uses DEPLOYER_PRIVATE_KEY (owner), GATEWAY_PRIVATE_KEY and DRIVER_PRIVATE_KEY from .env; the driver gets gas
// from the deployer when it runs low. The auditor is a fresh key each run: decrypting needs a signature, not gas.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { NotEntitledError } from '@zama-fhe/sdk';
import { formatEther, parseAbi, parseEther, parseEventLogs, type Abi, type Hex } from 'viem';
import { generatePrivateKey } from 'viem/accounts';

import { connect, loadEnv, type GatewayContext } from '../src/network.ts';

const PRICE = 300n; // token base units (6 decimals) per Wh: 0.30 cUSD per kWh
const WRAP = 5_000_000n; // 5 USDC
const DEPOSIT = 2_000_000n; // 2 cUSD
const ENERGY_WH = 1_500n;
const DRIVER_MIN_GAS = parseEther('0.005');
const DRIVER_TOP_UP = parseEther('0.02');
// Zama's public USDCMock on BSC testnet: the underlying of cUSDCMock, with an open mint.
const usdcMockAbi = parseAbi(['function mint(address to, uint256 amount)']);
const operatorAbi = parseAbi([
  'function setOperator(address operator, uint48 until)',
  'function isOperator(address holder, address spender) view returns (bool)',
]);

function requireKey(name: string): Hex {
  const key = process.env[name];
  if (!key?.startsWith('0x')) throw new Error(`${name} is not set in .env.`);
  return key as Hex;
}

function abiOf(path: string): Abi {
  const url = new URL(`../../contracts/artifacts/contracts/${path}`, import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { abi: Abi }).abi;
}

const registryAbi = abiOf('MachineRegistry.sol/MachineRegistry.json');
const meterAbi = abiOf('UsageMeter.sol/UsageMeter.json');
const billingAbi = abiOf('StePayBilling.sol/StePayBilling.json');

function step(label: string): () => void {
  const started = performance.now();
  console.log(`${label}…`);
  return () => console.log(`  done in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

async function send(ctx: GatewayContext, address: Hex, abi: Abi, functionName: string, args: unknown[]) {
  const { request } = await ctx.publicClient.simulateContract({
    account: ctx.account,
    address,
    abi,
    functionName,
    args,
  });
  const hash = await ctx.walletClient.writeContract(request);
  const receipt = await ctx.publicClient.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, 'success', `${functionName} reverted`);
  console.log(`  ${functionName}: ${hash}`);
  return receipt;
}

async function encrypt(ctx: GatewayContext, contractAddress: Hex, value: bigint) {
  const { encryptedValues, inputProof } = await ctx.sdk.encrypt({
    values: [{ type: 'euint64', value }],
    contractAddress,
    userAddress: ctx.account.address,
  });
  return [encryptedValues[0], inputProof] as const;
}

async function read<T>(ctx: GatewayContext, address: Hex, abi: Abi, functionName: string, args: unknown[]) {
  return (await ctx.publicClient.readContract({ address, abi, functionName, args })) as T;
}

async function decrypt(ctx: GatewayContext, contractAddress: Hex, encryptedValue: Hex): Promise<bigint> {
  const values = await ctx.sdk.decryption.decryptValues([{ encryptedValue, contractAddress }]);
  const value = values[encryptedValue];
  if (typeof value !== 'bigint') throw new Error(`Unexpected decrypted value ${String(value)}`);
  return value;
}

function gatewayCli(args: string[]): void {
  const cli = new URL('../src/cli.ts', import.meta.url).pathname;
  execFileSync(process.execPath, [cli, ...args, '--network', 'bscTestnet'], { stdio: 'inherit' });
}

loadEnv();
const owner = connect('bscTestnet', requireKey('DEPLOYER_PRIVATE_KEY'));
const gateway = connect('bscTestnet');
const driver = connect('bscTestnet', requireKey('DRIVER_PRIVATE_KEY'));
const auditor = connect('bscTestnet', generatePrivateKey());
const all = [owner, gateway, driver, auditor];
try {
  const { MachineRegistry, UsageMeter, StePayBilling } = owner.deployment.contracts;
  const token = owner.deployment.token;
  assert.equal(new Set(all.map((ctx) => ctx.account.address)).size, 4, 'owner, gateway and driver keys must differ');
  console.log(`owner ${owner.account.address}, gateway ${gateway.account.address}, driver ${driver.account.address}`);

  const driverGas = await driver.publicClient.getBalance({ address: driver.account.address });
  if (driverGas < DRIVER_MIN_GAS) {
    const done = step(`deployer sends ${formatEther(DRIVER_TOP_UP)} tBNB to the driver`);
    const hash = await owner.walletClient.sendTransaction({ to: driver.account.address, value: DRIVER_TOP_UP });
    await owner.publicClient.waitForTransactionReceipt({ hash });
    done();
  }

  let done = step('owner registers a charge point with an encrypted tariff');
  const registered = await send(owner, MachineRegistry, registryAbi, 'registerMachine', [
    gateway.account.address,
    ...(await encrypt(owner, MachineRegistry, PRICE)),
    `ipfs://stepay-demo/testnet-${String(Date.now())}`,
  ]);
  const [registeredEvent] = parseEventLogs({ abi: registryAbi, eventName: 'MachineRegistered', logs: registered.logs });
  const machineId = (registeredEvent.args as { machineId: bigint }).machineId;
  await send(owner, MachineRegistry, registryAbi, 'approveRenter', [machineId, driver.account.address]);
  await send(owner, MachineRegistry, registryAbi, 'setAuditor', [machineId, auditor.account.address]);
  done();

  done = step('driver mints test USDC and wraps it into cUSDCMock');
  const underlying = await read<Hex>(
    driver,
    token,
    parseAbi(['function underlying() view returns (address)']),
    'underlying',
    [],
  );
  await send(driver, underlying, usdcMockAbi, 'mint', [driver.account.address, WRAP]);
  const shielded = await driver.sdk.createWrappedToken(token).shield(WRAP);
  console.log(`  shield: ${shielded.txHash}`);
  done();

  done = step('driver funds escrow with an encrypted deposit and starts charging');
  if (!(await read<boolean>(driver, token, operatorAbi, 'isOperator', [driver.account.address, StePayBilling]))) {
    const until = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
    await send(driver, token, operatorAbi, 'setOperator', [StePayBilling, until]);
  }
  await send(driver, StePayBilling, billingAbi, 'deposit', [...(await encrypt(driver, StePayBilling, DEPOSIT))]);
  const started = await send(driver, StePayBilling, billingAbi, 'startSession', [machineId]);
  const [startedEvent] = parseEventLogs({ abi: billingAbi, eventName: 'SessionStarted', logs: started.logs });
  const sessionId = (startedEvent.args as { sessionId: bigint }).sessionId;
  done();

  done = step('gateway CLI reports delivered energy');
  gatewayCli(['report', String(machineId), String(ENERGY_WH)]);
  done();

  done = step('driver stops the session; billing settles from escrow');
  const escrowHandle = async () => read<Hex>(driver, StePayBilling, billingAbi, 'escrowOf', [driver.account.address]);
  const escrowBefore = await decrypt(driver, StePayBilling, await escrowHandle());
  await send(driver, StePayBilling, billingAbi, 'stopSession', [sessionId]);
  done();

  done = step('each party decrypts what it was granted');
  const [usageHandle, costHandle, outstandingHandle] = await read<[Hex, Hex, Hex]>(
    driver,
    StePayBilling,
    billingAbi,
    'sessionAmounts',
    [sessionId],
  );
  const usage = await decrypt(driver, StePayBilling, usageHandle);
  const cost = await decrypt(driver, StePayBilling, costHandle);
  assert.equal(usage, ENERGY_WH);
  assert.equal(cost, ENERGY_WH * PRICE);
  assert.equal(await decrypt(driver, StePayBilling, outstandingHandle), 0n);
  assert.equal(await decrypt(driver, StePayBilling, await escrowHandle()), escrowBefore - cost);
  const incomeHandle = await read<Hex>(owner, StePayBilling, billingAbi, 'incomeOf', [machineId]);
  assert.equal(await decrypt(owner, StePayBilling, incomeHandle), cost);
  assert.equal(await decrypt(auditor, StePayBilling, costHandle), cost);
  assert.equal(await decrypt(auditor, StePayBilling, incomeHandle), cost);
  const lifetime = await read<Hex>(gateway, UsageMeter, meterAbi, 'lifetimeUsage', [machineId]);
  await assert.rejects(decrypt(gateway, UsageMeter, lifetime), NotEntitledError, 'gateway must not read usage');
  await assert.rejects(decrypt(gateway, StePayBilling, costHandle), NotEntitledError, 'gateway must not read cost');
  done();

  console.log(
    `ok: charge point ${String(machineId)}, session ${String(sessionId)}: ${String(usage)} Wh x ${String(PRICE)} ` +
      `per Wh = ${String(cost)} base units settled on BSC testnet`,
  );
} finally {
  for (const ctx of all) ctx.sdk.terminate();
}
// See src/cli.ts: the SDK's relayer transport keeps the process alive after terminate().
process.exit(process.exitCode ?? 0);
