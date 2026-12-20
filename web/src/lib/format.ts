import { formatUnits, parseUnits } from 'viem';

/** cUSDCMock and the local mock both use 6 decimals. */
export const TOKEN_DECIMALS = 6;

export function formatCusd(amount: bigint): string {
  return `${formatUnits(amount, TOKEN_DECIMALS)} cUSD`;
}

export function parseCusd(text: string): bigint {
  return parseUnits(text.trim(), TOKEN_DECIMALS);
}

/** Usage is metered in Wh. */
export function formatEnergy(wh: bigint): string {
  return `${formatUnits(wh, 3)} kWh`;
}

/**
 * Tariffs are stored as token base units per Wh. One base unit per Wh is 0.001 cUSD per kWh, so a tariff in
 * cUSD/kWh has three decimals of precision.
 */
export function formatTariff(perWh: bigint): string {
  return `${formatUnits(perWh, 3)} cUSD/kWh`;
}

export function parseTariff(cusdPerKwh: string): bigint {
  return parseUnits(cusdPerKwh.trim(), 3);
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function formatTime(seconds: bigint): string {
  return seconds === 0n ? '—' : new Date(Number(seconds) * 1000).toLocaleString();
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'shortMessage' in error && typeof error.shortMessage === 'string') {
    return error.shortMessage;
  }
  return error instanceof Error ? error.message.split('\n')[0] : String(error);
}
