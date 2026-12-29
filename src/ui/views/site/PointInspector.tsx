import { useMemo, useState } from 'react';
import { isoDate } from '../../../core/shared/util.ts';
import { sampleMap } from '../../../core/sun/placement.ts';
import { daySamples } from '../../../core/sun/samples.ts';
import { horizonProfile, pointDay, pointYear } from '../../../core/sun/spot.ts';
import { sunCategory } from '../../../core/sun/sunmap.ts';
import { Chart } from '../../components/Chart.tsx';
import { SunPath } from '../../components/SunPath.tsx';
import { fmtTime } from '../../format.ts';
import { useGarden } from '../../state/garden.tsx';
import { rampCss } from '../../sunColors.ts';

export function PointInspector({ x, y, onClose, inSheet = false }: { x: number; y: number; onClose: () => void; inSheet?: boolean }) {
  const { shadeSite: site, sun, weather } = useGarden();
  const [date, setDate] = useState(isoDate(new Date()));
  const z0 = 1;
  const year = new Date().getFullYear();
  const d = useMemo(() => new Date(date + 'T12:00:00'), [date]);
  const south = site.lat < 0;

  const data = useMemo(() => {
    const day = pointDay(site, x, y, z0, d, 5);
    const months = pointYear(site, x, y, z0, year);
    const horizon = horizonProfile(site, x, y, z0, d);
    const path = (dt: Date) => daySamples(site, dt, 10).map((s) => ({ az: s.az, el: s.el, t: s.t }));
    const paths = [
      { id: 'date', label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), color: 'var(--series-1)', points: path(d) },
      { id: 'summer', label: 'Summer solstice', color: 'var(--series-2)', points: path(new Date(year, south ? 11 : 5, 21, 12)) },
      { id: 'equinox', label: 'Equinox', color: 'var(--series-3)', points: path(new Date(year, 2, 20, 12)) },
      { id: 'winter', label: 'Winter solstice', color: 'var(--series-4)', points: path(new Date(year, south ? 5 : 11, 21, 12)) },
    ];
    return { day, months, horizon, paths };
  }, [site, x, y, d, year, south]);

  const seasonSun = sun.season ? sampleMap(sun.season, 'sunHours', x, y) : null;
  const cat = sunCategory(seasonSun ?? data.day.sunHours);
  const first = data.day.samples[0];
  const last = data.day.samples[data.day.samples.length - 1];
  const fmt = (t: number) => fmtTime(t, weather?.timezone);
  const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

  return (
    <section className={inSheet ? 'inspector col gap' : 'section inspector'}>
      {!inSheet && (
        <div className="row between">
          <h3>Sun at ({x.toFixed(0)}, {y.toFixed(0)}) ft</h3>
          <button className="link" onClick={onClose} aria-label="Close inspector">✕</button>
        </div>
      )}
      <div className="row gap wrap">
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Inspect date" />
      </div>
      <dl className="metric-row metric-row-3">
        <div className="metric-item">
          <dt>Direct sun</dt>
          <dd className="tabular">{data.day.sunHours.toFixed(1)} h</dd>
          <span className="metric-sub muted">of {data.day.daylightH.toFixed(1)} h</span>
        </div>
        <div className="metric-item">
          <dt>Season avg</dt>
          <dd className="tabular">{seasonSun != null ? `${seasonSun.toFixed(1)} h` : '…'}</dd>
          <span className="metric-sub muted">{cat.label}</span>
        </div>
        <div className="metric-item">
          <dt>Clear DLI</dt>
          <dd className="tabular">{data.day.dli.toFixed(0)}</dd>
          <span className="metric-sub muted">mol/m²/d</span>
        </div>
      </dl>
      {first && (
        <div className="daystrip" aria-label="Sun and shade through the day">
          <div className="daystrip-bar">
            {data.day.samples.map((s, i) => (
              <span key={i} style={{ background: rampCss(s.trans * 0.85) }} title={`${fmt(s.t)} — ${s.trans > 0.95 ? 'sun' : s.trans < 0.05 ? 'shade' : `${Math.round(s.trans * 100)}% sun`}`} />
            ))}
          </div>
          <div className="row between small muted tabular"><span>{fmt(first.t)}</span><span>Sun ▮ / shade ▯</span><span>{fmt(last.t)}</span></div>
        </div>
      )}
      <SunPath horizon={data.horizon} paths={data.paths} now={null} size={inSheet ? 270 : 300} timeZone={weather?.timezone} />
      <Chart
        ariaLabel="Direct sun versus daylight by month"
        title="Direct sun vs. daylight, 21st of each month"
        labels={MONTHS}
        formatLabel={(_, i) => new Date(year, i, 1).toLocaleDateString(undefined, { month: 'long' })}
        series={[
          { id: 'day', label: 'Daylight', color: 'var(--series-neutral)', kind: 'bar', values: data.months.map((m) => m.daylightH) },
          { id: 'sun', label: 'Direct sun here', color: 'var(--series-2)', kind: 'bar', values: data.months.map((m) => m.sunHours) },
        ]}
        format={(v) => `${v.toFixed(1)}h`}
        refLines={[{ y: 6, label: 'Full sun 6h' }]}
        height={175}
      />
    </section>
  );
}
