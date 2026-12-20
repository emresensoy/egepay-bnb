#!/usr/bin/env node
// StePay gateway simulator. Plays the machine-side gateway: measures usage, encrypts it for the
// UsageMeter and reports it on-chain. Plaintext usage never leaves this process.
import { parseArgs } from 'node:util';

import { formatEther } from 'viem';

import { MAX_UNITS, machineStatus, ReportOutcomeUnknownError, reportUsage, type MachineStatus } from './meter.ts';
import { connect, isNetworkName, loadEnv, NETWORK_NAMES, type GatewayContext, type NetworkName } from './network.ts';
import { readStdin, simulateMachine, UsageCounter } from './source.ts';

const USAGE = `Usage: stepay-gateway <command> [options]

Commands:
  info                         Gateway address, balance and contract addresses
  status <machineId>           Public machine and meter state
  report <machineId> <units>   Encrypt and report one usage reading
  run <machineId>              Report usage on a fixed interval until stopped

Options:
  --network <name>             ${NETWORK_NAMES.join(' | ')} (default: $STEPAY_NETWORK or localhost)
  --interval <seconds>         run: seconds between reports (default 30)
  --source <sim|stdin>         run: simulated machine, or one integer per line on stdin (default sim)
  --duty <0..1>                run --source sim: share of time the machine runs (default 0.6)
  --rate <units>               run --source sim: units per running second (default 1)
  --seed <n>                   run --source sim: random seed (default: current time)
  --reports <n>                run: stop after n reports (default: run until Ctrl+C)
  -h, --help                   Show this help

The gateway key comes from GATEWAY_PRIVATE_KEY in the repository's .env.
Every interval sends a report while a session is open, an encrypted 0 when the machine was idle,
so the transaction rhythm does not reveal when the machine works.`;

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

function parseUint(name: string, text: string | undefined, max = MAX_UNITS): bigint {
  if (text === undefined) fail(`missing ${name}`);
  if (!/^\d+$/.test(text)) fail(`${name} must be a non-negative integer, got ${JSON.stringify(text)}`);
  const value = BigInt(text);
  if (value > max) fail(`${name} must be at most ${String(max)}`);
  return value;
}

function parseNumber(name: string, text: string, min: number, max: number): number {
  const value = Number(text);
  if (!Number.isFinite(value) || value < min || value > max)
    fail(`${name} must be a number in ${String(min)}..${String(max)}`);
  return value;
}

function describe(status: MachineStatus): string {
  if (!status.exists) return `machine ${String(status.machineId)}: not registered`;
  return [
    `machine ${String(status.machineId)}${status.metadataURI ? ` (${status.metadataURI})` : ''}`,
    `  owner     ${status.owner}`,
    `  gateway   ${status.gateway}${status.isOurGateway ? ' (this gateway)' : ' (NOT this gateway)'}`,
    `  active    ${String(status.active)}`,
    `  session   ${status.meterOpen ? 'open' : 'closed'}`,
    `  reports   ${String(status.reports)}`,
  ].join('\n');
}

async function info(ctx: GatewayContext): Promise<void> {
  const balance = await ctx.publicClient.getBalance({ address: ctx.account.address });
  const { contracts, token } = ctx.deployment;
  console.log(`network         ${ctx.network} (chain ${String(ctx.publicClient.chain.id)})`);
  console.log(`gateway         ${ctx.account.address}`);
  console.log(`balance         ${formatEther(balance)} ${ctx.publicClient.chain.nativeCurrency.symbol}`);
  console.log(`MachineRegistry ${contracts.MachineRegistry}`);
  console.log(`UsageMeter      ${contracts.UsageMeter}`);
  console.log(`StePayBilling   ${contracts.StePayBilling}`);
  console.log(`token           ${token}`);
}

async function requireReportable(ctx: GatewayContext, machineId: bigint): Promise<MachineStatus> {
  const status = await machineStatus(ctx, machineId);
  if (!status.exists) fail(`machine ${String(machineId)} is not registered`);
  if (!status.isOurGateway)
    fail(`machine ${String(machineId)} takes reports from ${status.gateway}, not ${ctx.account.address}`);
  return status;
}

async function reportOnce(ctx: GatewayContext, machineId: bigint, units: bigint): Promise<void> {
  const status = await requireReportable(ctx, machineId);
  if (!status.meterOpen) fail(`machine ${String(machineId)} has no open session`);
  const result = await reportUsage(ctx, machineId, units);
  console.log(
    `report ${String(result.report)} sent: encrypt ${result.encryptMs.toFixed(0)} ms, ` +
      `confirm ${(result.confirmMs / 1000).toFixed(1)} s, tx ${result.hash}`,
  );
}

interface RunOptions {
  intervalMs: number;
  source: 'sim' | 'stdin';
  duty: number;
  rate: number;
  seed: number;
  maxReports: bigint | undefined;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });

async function run(ctx: GatewayContext, machineId: bigint, options: RunOptions): Promise<void> {
  await requireReportable(ctx, machineId);
  const counter = new UsageCounter();
  const stop = new AbortController();
  let sourceError: Error | undefined;
  const stopSource =
    options.source === 'sim'
      ? simulateMachine(counter, { duty: options.duty, unitsPerSecond: options.rate, seed: options.seed })
      : readStdin(counter, (error) => {
          sourceError = error;
          stop.abort();
        });
  process.once('SIGINT', () => {
    console.log('stopping after the current report...');
    stop.abort();
  });

  console.log(
    `gateway ${ctx.account.address} metering machine ${String(machineId)} on ${ctx.network}, ` +
      `every ${String(options.intervalMs / 1000)} s from ${options.source === 'sim' ? `simulator (seed ${String(options.seed)})` : 'stdin'}`,
  );

  let sent = 0n;
  let nextTick = performance.now() + options.intervalMs;
  try {
    while (!stop.signal.aborted && (options.maxReports === undefined || sent < options.maxReports)) {
      await sleep(nextTick - performance.now(), stop.signal);
      if (stop.signal.aborted) break;
      // A slow report pushes the next tick back instead of firing a burst to catch up.
      nextTick = Math.max(nextTick + options.intervalMs, performance.now() + options.intervalMs);

      const units = counter.drain();
      const time = new Date().toISOString().slice(11, 19);
      if (!(await machineStatus(ctx, machineId)).meterOpen) {
        console.log(`${time} no open session${units > 0n ? `, ${String(units)} units not billed` : ''}`);
        continue;
      }
      const clamped = units > MAX_UNITS ? MAX_UNITS : units;
      try {
        const result = await reportUsage(ctx, machineId, clamped);
        sent += 1n;
        console.log(
          `${time} report ${String(result.report)}: ${String(clamped)} units ` +
            `(encrypt ${result.encryptMs.toFixed(0)} ms, confirm ${(result.confirmMs / 1000).toFixed(1)} s) ${result.hash}`,
        );
      } catch (error) {
        if (error instanceof ReportOutcomeUnknownError) {
          console.error(`${time} ${error.message} Its ${String(clamped)} units are not resent.`);
        } else {
          // Nothing reached the chain: carry the units into the next report.
          counter.add(clamped);
          console.error(`${time} report failed, retrying next interval: ${(error as Error).message.split('\n')[0]}`);
        }
      }
    }
  } finally {
    stopSource();
  }
  if (sourceError) throw sourceError;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      network: { type: 'string' },
      interval: { type: 'string', default: '30' },
      source: { type: 'string', default: 'sim' },
      duty: { type: 'string', default: '0.6' },
      rate: { type: 'string', default: '1' },
      seed: { type: 'string' },
      reports: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, ...args] = positionals;
  if (values.help || command === undefined) {
    console.log(USAGE);
    return;
  }

  loadEnv();
  const networkName = values.network ?? process.env.STEPAY_NETWORK ?? 'localhost';
  if (!isNetworkName(networkName)) fail(`unknown network ${JSON.stringify(networkName)}`);
  const network: NetworkName = networkName;

  const ctx = connect(network);
  try {
    switch (command) {
      case 'info':
        await info(ctx);
        break;
      case 'status':
        console.log(describe(await machineStatus(ctx, parseUint('machineId', args[0], 2n ** 256n - 1n))));
        break;
      case 'report':
        await reportOnce(ctx, parseUint('machineId', args[0], 2n ** 256n - 1n), parseUint('units', args[1]));
        break;
      case 'run': {
        const source = values.source;
        if (source !== 'sim' && source !== 'stdin') fail('--source must be sim or stdin');
        await run(ctx, parseUint('machineId', args[0], 2n ** 256n - 1n), {
          intervalMs: parseNumber('--interval', values.interval, 1, 86_400) * 1000,
          source,
          duty: parseNumber('--duty', values.duty, 0, 1),
          rate: parseNumber('--rate', values.rate, 0, 1_000_000),
          seed:
            values.seed === undefined ? Date.now() % 2 ** 32 : Number(parseUint('--seed', values.seed, 2n ** 32n - 1n)),
          maxReports: values.reports === undefined ? undefined : parseUint('--reports', values.reports),
        });
        break;
      }
      default:
        fail(`unknown command ${JSON.stringify(command)}\n\n${USAGE}`);
    }
  } finally {
    ctx.sdk.terminate();
  }
}

await main();
