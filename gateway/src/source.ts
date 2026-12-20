// Where usage comes from. A source adds units to a counter; the reporter drains the counter on a fixed
// interval, so on-chain reports keep the same rhythm whether the charger delivers energy or not.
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

export interface SimulatedChargeOptions {
  /** Charger's maximum power in kW: 11 for an AC wallbox, 50 or more for DC fast charging. */
  maxPowerKw: number;
  /** Usable battery capacity of the car in kWh. */
  batteryKwh: number;
  /** State of charge when the car plugs in, 0..1. */
  startSoc: number;
  /** Simulated seconds per real second: 60 charges one minute's worth every second, for demos. */
  speed: number;
  seed: number;
}

/** Share of the maximum power the car accepts at a given state of charge: full power, then a taper above 80 %. */
export function chargeTaper(soc: number): number {
  if (soc >= 1) return 0;
  if (soc <= 0.8) return 1;
  return 1 - ((soc - 0.8) / 0.2) * 0.9;
}

/**
 * An EV charging session. Each real second adds the energy delivered in `speed` simulated seconds, in Wh, with
 * about ±2 % grid noise. Power tapers above 80 % state of charge and stops at 100 %; after that the counter
 * stays at zero and the gateway keeps sending encrypted zeros until the session is stopped.
 */
export function simulateCharge(counter: UsageCounter, options: SimulatedChargeOptions): () => void {
  const random = createRandom(options.seed);
  const capacityWh = options.batteryKwh * 1000;
  let soc = options.startSoc;
  let fractionWh = 0;
  const timer = setInterval(() => {
    const powerKw = options.maxPowerKw * chargeTaper(soc) * (0.98 + 0.04 * random());
    const energyWh = Math.min((powerKw * 1000 * options.speed) / 3600, (1 - soc) * capacityWh);
    if (energyWh <= 0) return;
    soc += energyWh / capacityWh;
    fractionWh += energyWh;
    const wholeWh = Math.floor(fractionWh);
    fractionWh -= wholeWh;
    if (wholeWh > 0) counter.add(BigInt(wholeWh));
  }, 1000);
  return () => clearInterval(timer);
}

/**
 * Reads usage from stdin, one non-negative integer per line: the hook for a real device bridge
 * (for example an ESP32 counting the energy meter's S0 pulses, forwarded over serial). Blank lines and lines starting with #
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
