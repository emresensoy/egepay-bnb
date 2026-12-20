// Demo gateway service: watches StePayBilling for open sessions on any charge point registered with this
// gateway's address and reports a simulated EV charge for each, so visitors of the live demo can run the whole
// flow without the CLI. Stateless across restarts: what to meter is read from the chain on every tick.
import { formatEther, parseEther, type Address } from 'viem';

import { stePayBillingAbi } from './abi.ts';
import { MAX_UNITS, machineStatus, ReportOutcomeUnknownError, reportUsage } from './meter.ts';
import type { GatewayContext } from './network.ts';
import { createRandom, simulateCharge, UsageCounter } from './source.ts';

export interface ServeOptions {
  intervalMs: number;
  maxPowerKw: number;
  speed: number;
  /** Sessions older than this get no more reports, which bounds the gas one visitor can spend. */
  maxSessionMs: number;
  /** Reporting pauses below this gas balance, so the key keeps enough to recover. */
  minBalance: bigint;
  /** On start, look this many sessions back for ones that are still open. */
  lookback: bigint;
}

export const DEFAULT_SERVE_OPTIONS: ServeOptions = {
  intervalMs: 20_000,
  maxPowerKw: 11,
  speed: 30,
  maxSessionMs: 10 * 60_000,
  minBalance: parseEther('0.01'),
  lookback: 50n,
};

interface Metered {
  sessionId: bigint;
  machineId: bigint;
  startedAt: number;
  counter: UsageCounter;
  stopCharge: () => void;
}

const log = (message: string) => console.log(`${new Date().toISOString().slice(0, 19)}Z ${message}`);

async function sessionInfo(ctx: GatewayContext, sessionId: bigint) {
  const [machineId, renter, startedAt, , open] = await ctx.publicClient.readContract({
    address: ctx.deployment.contracts.StePayBilling,
    abi: stePayBillingAbi,
    functionName: 'sessionInfo',
    args: [sessionId],
  });
  return { machineId, renter: renter as Address, startedAt: Number(startedAt) * 1000, open };
}

export async function serve(ctx: GatewayContext, options: ServeOptions, signal: AbortSignal): Promise<void> {
  const billing = ctx.deployment.contracts.StePayBilling;
  const sessionCount = () =>
    ctx.publicClient.readContract({ address: billing, abi: stePayBillingAbi, functionName: 'sessionCount' });
  const metered = new Map<bigint, Metered>();
  let scanned = (await sessionCount()) - options.lookback;
  if (scanned < 0n) scanned = 0n;
  let paused = false;

  log(
    `demo gateway ${ctx.account.address} on ${ctx.network}: every ${String(options.intervalMs / 1000)} s, ` +
      `${String(options.maxPowerKw)} kW x${String(options.speed)}, up to ${String(options.maxSessionMs / 60_000)} min ` +
      `per session, scanning from session ${String(scanned + 1n)}`,
  );

  const stopMetering = (session: Metered, why: string) => {
    session.stopCharge();
    metered.delete(session.sessionId);
    log(`session ${String(session.sessionId)} (charge point ${String(session.machineId)}): ${why}`);
  };

  while (!signal.aborted) {
    const tickStart = performance.now();
    try {
      // New sessions on charge points that name this gateway.
      const count = await sessionCount();
      for (let id = scanned + 1n; id <= count; id++) {
        const info = await sessionInfo(ctx, id);
        scanned = id;
        if (!info.open || Date.now() - info.startedAt > options.maxSessionMs) continue;
        if (!(await machineStatus(ctx, info.machineId)).isOurGateway) continue;
        const counter = new UsageCounter();
        const random = createRandom(Number(id % 2n ** 32n));
        const stopCharge = simulateCharge(counter, {
          maxPowerKw: options.maxPowerKw,
          batteryKwh: 40 + Math.round(random() * 40),
          startSoc: 0.1 + random() * 0.3,
          speed: options.speed,
          seed: Number(id % 2n ** 32n),
        });
        metered.set(id, { sessionId: id, machineId: info.machineId, startedAt: info.startedAt, counter, stopCharge });
        log(`session ${String(id)} on charge point ${String(info.machineId)} by ${info.renter}: metering`);
      }

      const balance = await ctx.publicClient.getBalance({ address: ctx.account.address });
      if (balance < options.minBalance !== paused) {
        paused = !paused;
        log(`${paused ? 'paused' : 'resumed'}: gas balance ${formatEther(balance)}`);
      }

      for (const session of [...metered.values()]) {
        if (signal.aborted) break;
        const info = await sessionInfo(ctx, session.sessionId);
        if (!info.open) {
          stopMetering(session, 'stopped by the driver or owner');
          continue;
        }
        if (Date.now() - session.startedAt > options.maxSessionMs) {
          stopMetering(session, 'demo time limit reached, no more reports');
          continue;
        }
        if (paused) continue;
        const units = session.counter.drain();
        const clamped = units > MAX_UNITS ? MAX_UNITS : units;
        try {
          const result = await reportUsage(ctx, session.machineId, clamped);
          log(
            `session ${String(session.sessionId)}: report ${String(result.report)}, ${String(clamped)} Wh ` +
              `(encrypt ${result.encryptMs.toFixed(0)} ms, confirm ${(result.confirmMs / 1000).toFixed(1)} s)`,
          );
        } catch (error) {
          if (!(error instanceof ReportOutcomeUnknownError)) session.counter.add(clamped);
          log(`session ${String(session.sessionId)}: report failed: ${(error as Error).message.split('\n')[0]}`);
        }
      }
    } catch (error) {
      // RPC hiccups: keep the service up and try again next tick.
      log(`tick failed: ${(error as Error).message.split('\n')[0]}`);
    }
    const wait = options.intervalMs - (performance.now() - tickStart);
    if (wait > 0)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          resolve();
        });
      });
  }
  for (const session of metered.values()) session.stopCharge();
  log('demo gateway stopped');
}
