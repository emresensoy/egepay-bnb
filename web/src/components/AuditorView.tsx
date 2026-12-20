'use client';

import { sameAddress, useChargePoints, useSessions } from '@/lib/data';
import { shortAddress } from '@/lib/format';
import { useStePay } from '@/lib/stepay';

import { ChargePointFacts } from './ChargePointFacts';
import { Sessions } from './Sessions';

export function AuditorView() {
  const { account } = useStePay();
  const points = useChargePoints().filter((point) => sameAddress(point.auditor, account));
  const sessions = useSessions().filter((session) => points.some((point) => point.id === session.chargePointId));
  const labels = new Map(points.map((point) => [point.id, point.label]));
  return (
    <>
      <section className="panel">
        <h2>Charge points you audit</h2>
        {points.length === 0 && (
          <p className="muted">No owner has named your address as auditor. Owners set auditors per charge point.</p>
        )}
        <div className="cards">
          {points.map((point) => (
            <article className="card" key={String(point.id)}>
              <h3>
                #{String(point.id)} {point.label}
              </h3>
              <p className="muted">
                Owner{' '}
                <span className="mono" title={point.owner}>
                  {shortAddress(point.owner)}
                </span>
              </p>
              <ChargePointFacts point={point} show={{ lifetime: true, income: true }} />
            </article>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2>Sessions on those charge points</h2>
        <p className="hint">
          You see values shared while you were the auditor. Sessions from before your appointment show as not shared.
        </p>
        <Sessions sessions={sessions} labels={labels} />
      </section>
    </>
  );
}
