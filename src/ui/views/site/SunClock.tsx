// The date and time whose shade is showing.
import { useEffect, useState } from 'react';
import { addDays, daysBetween, fmtDate, isoDate, parseIso } from '../../../core/shared/util.ts';
import { clockTime } from '../../format.ts';
import type { SiteEditor } from './useSiteEditor.ts';

const STEP_MIN = 5;
const DAY_MIN = 24 * 60;
/** Playing runs through the daylight hours, a quarter of an hour at a time. */
const PLAY = { from: 5 * 60, to: 21 * 60, step: 15, everyMs: 120 };

export function SunClock({ editor, sunUp = true }: { editor: Pick<SiteEditor, 'shadeDate' | 'setShadeDate' | 'shadeMinutes' | 'setShadeMinutes'>; sunUp?: boolean }) {
  const { shadeDate, setShadeDate, shadeMinutes, setShadeMinutes } = editor;
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setShadeMinutes((m) => (m >= PLAY.to || m < PLAY.from ? PLAY.from : m + PLAY.step)), PLAY.everyMs);
    return () => clearInterval(t);
  }, [playing, setShadeMinutes]);

  const newYear = parseIso(`${shadeDate.slice(0, 4)}-01-01`);
  const day = daysBetween(newYear, parseIso(shadeDate));
  const date = fmtDate(shadeDate);
  const time = clockTime(shadeMinutes);
  return (
    <div className="sun-clock">
      <button className="icon-btn" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play the day'} title={playing ? 'Pause' : 'Play the day'}>{playing ? '❚❚' : '▶'}</button>
      <label>
        <span className="sun-clock-value"><b className="tabular">{time}</b>{!sunUp && <span className="muted"> sun is down</span>}</span>
        <input type="range" min={0} max={DAY_MIN - STEP_MIN} step={STEP_MIN} value={shadeMinutes} aria-label="Time of day" aria-valuetext={time} onChange={(e) => { setPlaying(false); setShadeMinutes(+e.target.value); }} />
      </label>
      <label>
        <span className="sun-clock-value"><b className="tabular">{date}</b></span>
        <input type="range" min={0} max={364} value={Math.min(day, 364)} aria-label="Day of the year" aria-valuetext={date} onChange={(e) => setShadeDate(isoDate(addDays(newYear, +e.target.value)))} />
      </label>
    </div>
  );
}
