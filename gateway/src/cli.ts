#!/usr/bin/env node
// StePay gateway simulator. Plays the charge point's gateway: meters delivered energy (Wh), encrypts it for
// the UsageMeter and reports it on-chain. Plaintext readings never leave this process.
import { parseArgs } from 'node:util';

import { formatEther, parseEther } from 'viem';

import { MAX_UNITS, machineStatus, ReportOutcomeUnknownError, reportUsage, type MachineStatus } from './meter.ts';
import { DEFAULT_SERVE_OPTIONS, serve } from './serve.ts';
import { connect, isNetworkName, loadEnv, NETWORK_NAMES, type GatewayContext, type NetworkName } from './network.ts';
import { readStdin, simulateCharge, UsageCounter, type SimulatedChargeOptions } from './source.ts';

const USAGE = `Usage: stepay-gateway <command> [options]

Commands:
  info                         Gateway address, balance and contract addresses
  status <machineId>           Public machine and meter state
  report <machineId> <Wh>      Encrypt and report one energy reading
  run <machineId>              Report usage on a fixed interval until stopped
  serve                        Demo service: meter a simulated charge for every open session on any charge
                               point that names this gateway, until each session stops or hits --max-minutes

Options:
  --network <name>             ${NETWORK_NAMES.join(' | ')} (default: $STEPAY_NETWORK or localhost)
  --interval <seconds>         run, serve: seconds between reports (default 30; serve 20)
  --source <sim|stdin>         run: simulated EV charge, or one integer (Wh) per line on stdin (default sim)
  --power <kW>                 run --source sim, serve: charger's maximum power (default 11)
  --battery <kWh>              run --source sim: usable battery capacity (default 60)
  --soc <0..1>                 run --source sim: state of charge at plug-in (default 0.2)
  --speed <x>                  run --source sim, serve: simulated seconds per real second (default 1; serve 30)
  --seed <n>                   run --source sim: random seed for grid noise (default: current time)
  --reports <n>                run: stop after n reports (default: run until Ctrl+C)
  --max-minutes <n>            serve: stop reporting for a session this long after it started (default 10)
  --min-balance <BNB>          serve: pause reporting below this gas balance (default 0.01)
  -h, --help                   Show this help

The gateway key comes from GATEWAY_PRIVATE_KEY in the repository's .env.
Every interval sends a report while a session is open, an encrypted 0 when no energy flowed,
so the transaction rhythm does not reveal the charging curve or when the car is full.`;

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
  charge: SimulatedChargeOptions;
  maxReports: bigint | undefined;
}

function describeCharge(charge: SimulatedChargeOptions): string {
  return (
    `simulated EV charge (${String(charge.maxPowerKw)} kW, ${String(charge.batteryKwh)} kWh battery from ` +
    `${String(Math.round(charge.startSoc * 100))} %, x${String(charge.speed)}, seed ${String(charge.seed)})`
  );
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
      ? simulateCharge(counter, options.charge)
      : readStdin(counter, (error) => {
          sourceError = error;
          stop.abort();
        });
  process.once('SIGINT', () => {
    console.log('stopping after the current report...');
    stop.abort();
  });

  console.log(
    `gateway ${ctx.account.address} metering charge point ${String(machineId)} on ${ctx.network}, ` +
      `every ${String(options.intervalMs / 1000)} s from ${options.source === 'sim' ? describeCharge(options.charge) : 'stdin'}`,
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
        console.log(`${time} no open session${units > 0n ? `, ${String(units)} Wh not billed` : ''}`);
        continue;
      }
      const clamped = units > MAX_UNITS ? MAX_UNITS : units;
      try {
        const result = await reportUsage(ctx, machineId, clamped);
        sent += 1n;
        console.log(
          `${time} report ${String(result.report)}: ${String(clamped)} Wh ` +
            `(encrypt ${result.encryptMs.toFixed(0)} ms, confirm ${(result.confirmMs / 1000).toFixed(1)} s) ${result.hash}`,
        );
      } catch (error) {
        if (error instanceof ReportOutcomeUnknownError) {
          console.error(`${time} ${error.message} Its ${String(clamped)} Wh are not resent.`);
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
      interval: { type: 'string' },
      source: { type: 'string', default: 'sim' },
      power: { type: 'string', default: '11' },
      battery: { type: 'string', default: '60' },
      soc: { type: 'string', default: '0.2' },
      speed: { type: 'string' },
      seed: { type: 'string' },
      reports: { type: 'string' },
      'max-minutes': { type: 'string' },
      'min-balance': { type: 'string' },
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
        await reportOnce(ctx, parseUint('machineId', args[0], 2n ** 256n - 1n), parseUint('Wh', args[1]));
        break;
      case 'run': {
        const source = values.source;
        if (source !== 'sim' && source !== 'stdin') fail('--source must be sim or stdin');
        await run(ctx, parseUint('machineId', args[0], 2n ** 256n - 1n), {
          intervalMs: parseNumber('--interval', values.interval ?? '30', 1, 86_400) * 1000,
          source,
          charge: {
            maxPowerKw: parseNumber('--power', values.power, 0, 1000),
            batteryKwh: parseNumber('--battery', values.battery, 1, 1000),
            startSoc: parseNumber('--soc', values.soc, 0, 1),
            speed: parseNumber('--speed', values.speed ?? '1', 1, 3600),
            seed:
              values.seed === undefined
                ? Date.now() % 2 ** 32
                : Number(parseUint('--seed', values.seed, 2n ** 32n - 1n)),
          },
          maxReports: values.reports === undefined ? undefined : parseUint('--reports', values.reports),
        });
        break;
      }
      case 'serve': {
        const stop = new AbortController();
        for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort());
        const defaults = DEFAULT_SERVE_OPTIONS;
        await serve(
          ctx,
          {
            intervalMs:
              values.interval === undefined
                ? defaults.intervalMs
                : parseNumber('--interval', values.interval, 5, 86_400) * 1000,
            maxPowerKw: parseNumber('--power', values.power, 0, 1000),
            speed: values.speed === undefined ? defaults.speed : parseNumber('--speed', values.speed, 1, 3600),
            maxSessionMs:
              values['max-minutes'] === undefined
                ? defaults.maxSessionMs
                : parseNumber('--max-minutes', values['max-minutes'], 1, 1440) * 60_000,
            minBalance:
              values['min-balance'] === undefined
                ? defaults.minBalance
                : parseEther(String(parseNumber('--min-balance', values['min-balance'], 0, 100))),
            lookback: defaults.lookback,
          },
          stop.signal,
        );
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
// With the relayer transport (BSC testnet), @zama-fhe/sdk 3.9.2 leaves threads running after sdk.terminate()
// (no JS handle stays open; reproduced with a bare encrypt + terminate), so the process would never exit.
process.exit(process.exitCode ?? 0);
