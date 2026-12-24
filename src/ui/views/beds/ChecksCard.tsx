// What the bed check found.
import { useState } from 'react';
import { warningLines } from '../../../core/planning/bed.ts';
import { Status } from '../../components/Field.tsx';

const TONE = { bad: 'critical', warn: 'warning', info: 'info', good: 'good' } as const;

/** The season's checks, one line per crop or pair; the first few shown. */
export function ChecksCard({ season, lines, embedded = false }: { season: number; lines: ReturnType<typeof warningLines>; embedded?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, 4);
  const body = (
    <>
      <ul className="warnings">
        {shown.map((wn, i) => (
          <li key={i}><Status tone={TONE[wn.level]}><span>{wn.message}{wn.count > 1 ? <span className="muted"> · {wn.count} squares</span> : null}</span></Status></li>
        ))}
      </ul>
      {lines.length > 4 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${lines.length - 4} more`}</button>}
    </>
  );
  if (embedded) return body;
  return (
    <section className="section">
      <div className="section-head"><h3>Checks for {season}</h3></div>
      {body}
    </section>
  );
}
