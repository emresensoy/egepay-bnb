import type { TxState } from '@/lib/egepay';

export function ActionStatus({ state }: { state: TxState }) {
  if (state.busy) return <p className="status busy">{state.busy}…</p>;
  if (state.error) return <p className="status error">{state.error}</p>;
  if (state.done) return <p className="status done">{state.done}: done</p>;
  return null;
}
