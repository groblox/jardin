// One bed’s crops across the season, as bars.
import { monthStarts } from './beds.ts';
import type { Bed, BedPlanting } from '../../../core/model/types.ts';
import type { BedDates } from './useBedDates.ts';
import { useGarden } from '../../state/garden.tsx';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { plantingInterval } from '../../../core/planning/occupancy.ts';
import { isoDate, fmtDate } from '../../../core/shared/util.ts';
import { useElementWidth } from '../../hooks.ts';
import { PlantSvgIcon } from '../../components/PlantIcon.tsx';

export function BedSeasonStrip({ bed, dates, onSelect, embedded = false }: { bed: Bed; dates: BedDates; onSelect: (pl: BedPlanting) => void; embedded?: boolean }) {
  const { season, view, start: rangeStart, end: rangeEnd } = dates;
  const { garden } = useGarden();
  const site = garden.site;
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const groups = new Map<string, { pl: BedPlanting; n: number; start: Date; end: Date; planted: boolean }>();
  for (const pl of bed.plantings) {
    if (pl.season !== season || !PLANT_BY_ID[pl.plantId]) continue;
    const iv = plantingInterval(pl, site);
    const k = `${pl.plantId}|${isoDate(iv.start)}`;
    const g = groups.get(k);
    if (g) g.n++;
    else groups.set(k, { pl, n: 1, start: iv.start, end: iv.end, planted: !!pl.plantedOn });
  }
  const rows = [...groups.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
  const W = Math.max(320, width || 600);
  const L = 120;
  const rowH = 20;
  const H = 22 + rows.length * rowH + 6;
  const span = rangeEnd.getTime() - rangeStart.getTime();
  const x = (d: Date) => L + Math.max(0, Math.min(1, (d.getTime() - rangeStart.getTime()) / span)) * (W - L - 6);
  const months = monthStarts(rangeStart, rangeEnd);
  const monthFmt = (W - L) / Math.max(1, months.length) < 28 ? 'narrow' : 'short';
  if (!rows.length) return null;
  const content = (
    <>
      <div className="legend" aria-hidden="true">
        <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--series-3)' }} />Planted</span>
        <span className="legend-item"><span className="legend-swatch planned-swatch" />Planned</span>
      </div>
      <div ref={ref} className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Season plan for ${bed.name}`}>
          {months.map((m) => (
            <g key={m.toISOString()}>
              <line x1={x(m)} x2={x(m)} y1={14} y2={H - 2} className="grid" />
              <text x={x(m) + 3} y={10} className="axis-label">{m.toLocaleDateString(undefined, { month: monthFmt })}</text>
            </g>
          ))}
          <line x1={x(view)} x2={x(view)} y1={14} y2={H - 2} className="today-line" />
          {rows.map((g, i) => {
            const p = PLANT_BY_ID[g.pl.plantId];
            const y = 18 + i * rowH;
            return (
              <g key={i} onClick={() => onSelect(g.pl)} style={{ cursor: 'pointer' }}>
                <PlantSvgIcon id={p.id} x={4} cy={y + 9} />
                <text x={21} y={y + 13} className="axis-label strong">{p.name}{g.n > 1 ? ` ×${g.n}` : ''}</text>
                <rect x={x(g.start)} y={y + 3} width={Math.max(4, x(g.end) - x(g.start))} height={rowH - 7} rx={4}
                  fill={g.planted ? 'var(--series-3)' : 'var(--planned-fill)'} stroke={g.planted ? 'none' : 'var(--series-3)'} strokeDasharray={g.planted ? undefined : '4 3'} strokeWidth={1.5}>
                  <title>{`${p.name}: ${fmtDate(g.start)} – ${fmtDate(g.end)}${g.planted ? '' : ' (planned)'}`}</title>
                </rect>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
  if (embedded) return content;
  return (
    <section className="section">
      <div className="section-head"><h3>{bed.name} through {season}</h3></div>
      {content}
    </section>
  );
}
