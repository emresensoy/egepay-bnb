// End-to-end run against a local Hardhat node with the cleartext FHEVM stack:
// owner registers a charge point with an encrypted tariff, renter (an EV fleet) funds escrow and opens a session,
// the gateway CLI reports encrypted energy, the session settles, and each party decrypts only its own values.
//
//   npm run chain -w contracts            # terminal 1: Hardhat node + FHEVM stack
//   npm run deploy:localhost -w contracts # writes deployments/localhost.json
//   npm run e2e:local -w gateway
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { NotEntitledError } from '@zama-fhe/sdk';
import { parseEther, parseEventLogs, toHex, type Abi, type Hex } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';

import { connect, loadEnv, type GatewayContext } from '../src/network.ts';

// Hardhat's public development mnemonic: these accounts only ever hold local test ETH.
const HARDHAT_MNEMONIC = 'test test test test test test test test test test test junk';
const PRICE = 300n; // token base units (6 decimals) per Wh: 0.30 cUSD per kWh
const DEPOSIT = 1_000_000n; // 1 cUSD
const SCRIPTED_UNITS = [20n, 22n];
const STDIN_READINGS = ['5', '# comment lines are skipped', '7'];

function devKey(addressIndex: number): Hex {
  const key = mnemonicToAccount(HARDHAT_MNEMONIC, { addressIndex }).getHdKey().privateKey;
  if (key === null) throw new Error('No private key derived.');
  return toHex(key);
}

function abiOf(path: string): Abi {
  const url = new URL(`../../contracts/artifacts/contracts/${path}`, import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { abi: Abi }).abi;
}

const registryAbi = abiOf('MachineRegistry.sol/MachineRegistry.json');
const meterAbi = abiOf('UsageMeter.sol/UsageMeter.json');
const billingAbi = abiOf('EgePayBilling.sol/EgePayBilling.json');
const tokenAbi = abiOf('mocks/ConfidentialTokenMock.sol/ConfidentialTokenMock.json');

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

function gatewayCli(args: string[], stdin?: string): void {
  const cli = new URL('../src/cli.ts', import.meta.url).pathname;
  execFileSync(process.execPath, [cli, ...args, '--network', 'localhost'], {
    stdio: [stdin === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
    input: stdin,
  });
}

loadEnv();
const gateway = connect('localhost');
const owner = connect('localhost', devKey(1));
const renter = connect('localhost', devKey(2));
const all = [gateway, owner, renter];
try {
  const { MachineRegistry, UsageMeter, EgePayBilling } = gateway.deployment.contracts;
  const token = gateway.deployment.token;
  assert.equal(new Set(all.map((ctx) => ctx.account.address)).size, 3, 'gateway key must not be a dev account');

  // The gateway's own key holds no local ETH until the dev node gives it some.
  await gateway.publicClient.request({
    method: 'hardhat_setBalance' as never,
    params: [gateway.account.address, toHex(parseEther('10'))] as never,
  });

  console.log('owner registers a charge point with an encrypted tariff');
  const registered = await send(owner, MachineRegistry, registryAbi, 'registerMachine', [
    gateway.account.address,
    ...(await encrypt(owner, MachineRegistry, PRICE)),
    'ipfs://egepay-demo/charger-1',
  ]);
  const [registeredEvent] = parseEventLogs({ abi: registryAbi, eventName: 'MachineRegistered', logs: registered.logs });
  const machineId = (registeredEvent.args as { machineId: bigint }).machineId;
  await send(owner, MachineRegistry, registryAbi, 'approveRenter', [machineId, renter.account.address]);

  console.log('renter funds escrow and starts a session');
  await send(renter, token, tokenAbi, 'mint', [renter.account.address, DEPOSIT]);
  const until = Math.floor(Date.now() / 1000) + 3600;
  await send(renter, token, tokenAbi, 'setOperator', [EgePayBilling, until]);
  await send(renter, EgePayBilling, billingAbi, 'deposit', [...(await encrypt(renter, EgePayBilling, DEPOSIT))]);
  const started = await send(renter, EgePayBilling, billingAbi, 'startSession', [machineId]);
  const [startedEvent] = parseEventLogs({ abi: billingAbi, eventName: 'SessionStarted', logs: started.logs });
  const sessionId = (startedEvent.args as { sessionId: bigint }).sessionId;

  console.log('gateway CLI reports delivered energy');
  const id = String(machineId);
  gatewayCli(['status', id]);
  for (const units of SCRIPTED_UNITS) gatewayCli(['report', id, String(units)]);
  // A device bridge feeding readings on stdin: both lines land in one report.
  gatewayCli(['run', id, '--source', 'stdin', '--interval', '1', '--reports', '1'], STDIN_READINGS.join('\n') + '\n');
  gatewayCli(['run', id, '--interval', '2', '--reports', '2', '--power', '11', '--speed', '60', '--seed', '1']);
  assert.equal(await read<bigint>(gateway, UsageMeter, meterAbi, 'reportCount', [machineId]), 5n);

  const sessionUsage = await read<Hex>(gateway, UsageMeter, meterAbi, 'sessionUsage', [machineId]);
  await assert.rejects(decrypt(gateway, UsageMeter, sessionUsage), NotEntitledError, 'gateway must not read usage');
  const usage = await decrypt(renter, UsageMeter, sessionUsage);
  const scripted = SCRIPTED_UNITS.reduce((a, b) => a + b) + 12n;
  assert.ok(usage >= scripted, `usage ${String(usage)} below the scripted ${String(scripted)}`);

  // Escrow carries over between runs on the same node, so compare against the balance before settlement.
  const escrowOf = async () =>
    decrypt(
      renter,
      EgePayBilling,
      await read<Hex>(renter, EgePayBilling, billingAbi, 'escrowOf', [renter.account.address]),
    );
  const escrowBefore = await escrowOf();
  assert.ok(escrowBefore >= DEPOSIT);

  console.log('renter stops the session; billing settles from escrow');
  await send(renter, EgePayBilling, billingAbi, 'stopSession', [sessionId]);
  const [, costHandle, outstandingHandle] = await read<[Hex, Hex, Hex]>(
    renter,
    EgePayBilling,
    billingAbi,
    'sessionAmounts',
    [sessionId],
  );
  const cost = await decrypt(renter, EgePayBilling, costHandle);
  assert.equal(cost, usage * PRICE);
  assert.equal(await decrypt(renter, EgePayBilling, outstandingHandle), 0n);
  const escrow = await escrowOf();
  assert.equal(escrow, escrowBefore - cost);
  const income = await decrypt(
    owner,
    EgePayBilling,
    await read<Hex>(owner, EgePayBilling, billingAbi, 'incomeOf', [machineId]),
  );
  assert.equal(income, cost);
  await assert.rejects(decrypt(gateway, EgePayBilling, costHandle), NotEntitledError, 'gateway must not read cost');

  console.log(
    `ok: charge point ${id}, session ${String(sessionId)}: ${String(usage)} Wh x ${String(PRICE)} per Wh = ` +
      `${String(cost)}, escrow left ${String(escrow)}, owner income ${String(income)}`,
  );
} finally {
  for (const ctx of all) ctx.sdk.terminate();
}
