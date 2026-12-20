// Where usage comes from. A source adds units to a counter; the reporter drains the counter on a fixed
// interval, so on-chain reports keep the same rhythm whether the machine is busy or idle.
import { createInterface } from 'node:readline';

export class UsageCounter {
  #pending = 0n;

  add(units: bigint): void {
    if (units < 0n) throw new RangeError('usage cannot be negative');
    this.#pending += units;
  }

  /** Returns the units gathered since the last call and resets the counter. */
  drain(): bigint {
    const units = this.#pending;
    this.#pending = 0n;
    return units;
  }
}

/** Deterministic PRNG (mulberry32), so a demo run can be replayed with the same --seed. */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface SimulatedMachineOptions {
  /** Share of time the spindle runs, 0..1. */
  duty: number;
  /** Units the machine produces per second of running (1 = one unit per spindle-second). */
  unitsPerSecond: number;
  seed: number;
}

/**
 * A CNC-like machine that switches between running and idle. Each simulated second it is running with
 * probability `duty`, in runs of a few seconds, like real jobs with gaps for tool changes and loading.
 */
export function simulateMachine(counter: UsageCounter, options: SimulatedMachineOptions): () => void {
  const random = createRandom(options.seed);
  let running = random() < options.duty;
  // Mean run length of ~8 s; the idle length follows from the duty cycle.
  const stopChance = 1 / 8;
  const startChance = options.duty >= 1 ? 1 : (stopChance * options.duty) / Math.max(1 - options.duty, 1e-9);
  const timer = setInterval(() => {
    if (running) counter.add(BigInt(Math.round(options.unitsPerSecond)));
    running = running ? options.duty >= 1 || random() >= stopChance : random() < startChance;
  }, 1000);
  return () => clearInterval(timer);
}

/**
 * Reads usage from stdin, one non-negative integer per line: the hook for a real device bridge
 * (for example an ESP32 pulse counter forwarded over serial). Blank lines and lines starting with #
 * are ignored; anything else stops the run, since a gateway must not guess at malformed readings.
 */
export function readStdin(counter: UsageCounter, onError: (error: Error) => void): () => void {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', (line) => {
    const text = line.trim();
    if (text === '' || text.startsWith('#')) return;
    if (!/^\d+$/.test(text)) {
      onError(new Error(`Malformed usage line on stdin: ${JSON.stringify(text)}`));
      return;
    }
    counter.add(BigInt(text));
  });
  return () => lines.close();
}
