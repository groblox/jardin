// The date the bed grid shows.
import { DAY, monthStarts } from './beds.ts';
import { type ReactNode } from 'react';
import type { BedDates } from './useBedDates.ts';
import { addDays, isoDate, fmtDate } from '../../../core/shared/util.ts';
import { useElementWidth } from '../../hooks.ts';
import { HelpTip } from '../../components/Page.tsx';
import { Icon } from '../../components/Icon.tsx';

/**
 * The date the grid shows. Its track marks where the months, frost dates and today really fall,
 * and — while a crop is picked — the windows that crop can go in.
 */
export function DateScrubber({ bedName, dates, today, windows, extra, compact = false }: {
  bedName: string; dates: BedDates; today: Date;
  windows?: { name: string; list: [Date, Date][] };
  extra?: ReactNode;
  compact?: boolean;
}) {
  const { season, view, setView, start: rangeStart, end: rangeEnd, lastFrost, firstFrost } = dates;
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const days = Math.round((rangeEnd.getTime() - rangeStart.getTime()) / DAY);
  const pct = (d: Date) => `${Math.max(0, Math.min(100, ((d.getTime() - rangeStart.getTime()) / DAY / days) * 100))}%`;
  const months = monthStarts(rangeStart, rangeEnd);
  const frac = (d: Date) => (d.getTime() - rangeStart.getTime()) / DAY / days;
  const monthFmt = width && width / Math.max(1, months.length) < 34 ? 'narrow' : 'short';
  const monthLabels = [
    ...(months.length && frac(months[0]) >= 0.06 ? [rangeStart] : []),
    ...months.filter((m) => frac(m) <= 0.95),
  ];
  const narrow = width > 0 && width < 520;
  const todayIn = today >= rangeStart && today <= rangeEnd;
  const onToday = isoDate(view) === isoDate(today);
  const long = fmtDate(view, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const shortDate = fmtDate(view, { month: 'short', day: 'numeric', year: 'numeric' });
  const frostLabel = (d: Date, label: string, cls: string) => (
    <span className={`scrub-flag ${cls}`} style={{ left: pct(d) }}><Icon name="frost" size={12} />{narrow ? '' : ` ${label}`} {fmtDate(d)}</span>
  );
  return (
    <section className={`scrubber ${compact ? 'scrubber-compact' : ''}`} aria-label={`Date shown on ${bedName}`}>
      <div className="row between wrap gap">
        <div className="scrub-title">
          <b className="scrub-date tabular">{compact ? shortDate : long}{onToday ? <span className="muted"> · today</span> : null}</b>
        </div>
        <span className="row gap wrap">
          {!onToday && todayIn && <button className="link small" onClick={() => setView(today)}>Today</button>}
          {!compact && extra}
          <HelpTip label="Date scrubber & frost dates">
            <p style={{ margin: '0 0 6px' }}>
              Slide through {season} to see what’s in {bedName} on any day. New plantings start from the date shown.
            </p>
            <p className="small muted" style={{ margin: '0 0 6px' }}>
              Frost-free: <b>{fmtDate(lastFrost)}</b> – <b>{fmtDate(firstFrost)}</b>
            </p>
            <div className="scrub-legend small muted" style={{ margin: 0 }}>
              <span><span className="lg lg-frostfree" /> Frost-free</span>
              {todayIn && <span><span className="lg lg-today" /> Today</span>}
              {windows && windows.list.length > 0 && <span><span className="lg lg-window" /> {windows.name} window</span>}
            </div>
            {compact && extra && <div style={{ marginTop: 8 }}>{extra}</div>}
          </HelpTip>
        </span>
      </div>
      <div className="scrub" ref={ref}>
        {!compact && (
          <div className="scrub-flags" aria-hidden="true">
            {frostLabel(lastFrost, 'Last frost', 'start')}
            {frostLabel(firstFrost, 'First frost', 'end')}
          </div>
        )}
        <div className="scrub-track">
          <div className="scrub-rail" aria-hidden="true">
            <span className="scrub-frostfree" style={{ left: pct(lastFrost), width: `calc(${pct(firstFrost)} - ${pct(lastFrost)})` }} />
            {windows?.list.map(([a, b], i) => (
              <span key={i} className="scrub-window" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />
            ))}
            {months.map((m) => <span key={m.getTime()} className="scrub-tick" style={{ left: pct(m) }} />)}
            <span className="scrub-frost" style={{ left: pct(lastFrost) }} />
            <span className="scrub-frost" style={{ left: pct(firstFrost) }} />
            {todayIn && <span className="scrub-today" style={{ left: pct(today) }} />}
          </div>
          <input
            type="range" min={0} max={days} step={1}
            value={Math.round((view.getTime() - rangeStart.getTime()) / DAY)}
            onChange={(e) => setView(addDays(rangeStart, +e.target.value))}
            aria-label="Date shown on the grid" aria-valuetext={long}
            className="scrub-input"
          />
        </div>
        <div className="scrub-months" aria-hidden="true">
          {monthLabels.map((m) => <span key={m.getTime()} style={{ left: pct(m) }}>{m.toLocaleDateString(undefined, { month: monthFmt })}</span>)}
        </div>
      </div>
      {!compact && (
        <div className="scrub-legend small muted" aria-hidden="true">
          <span><span className="lg lg-frostfree" /> Frost-free season</span>
          {todayIn && <span><span className="lg lg-today" /> Today</span>}
          {windows && windows.list.length > 0 && <span><span className="lg lg-window" /> When {windows.name} can go in</span>}
        </div>
      )}
    </section>
  );
}
