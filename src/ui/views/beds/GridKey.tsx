// What the marks on the grid mean, and which way it faces.
import type { Bed, Site } from '../../../core/model/types.ts';
import { HelpTip } from '../../components/Page.tsx';

const COMPASS = [['N', 'north'], ['NE', 'northeast'], ['E', 'east'], ['SE', 'southeast'], ['S', 'south'], ['SW', 'southwest'], ['W', 'west'], ['NW', 'northwest']];

export function GridKey({ bed, site, several, shade, compact }: { bed: Bed; site: Site; several: boolean; shade: boolean; compact: boolean }) {
  const facing = (((360 - site.northDeg + (bed.rotDeg ?? 0)) % 360) + 360) % 360;
  const [short, long] = COMPASS[Math.round(facing / 45) % 8];
  const [tallShort, tallLong] = site.lat >= 0 ? ['N', 'north'] : ['S', 'south'];
  const marks = (
    <>
      <li><span className="k-sq solid" /> In ground</li>
      <li><span className="k-sq planned" /> Planned</li>
      <li><span className="k-sq next">🥕</span> Next crop &amp; date</li>
      {several && <li><span className="k-multi">2</span> crops this season</li>}
      {shade && <li><span className="k-sq shade" /> Shadier</li>}
    </>
  );
  const compass = `↑ ${short} · tall crops on ${tallShort} side`;
  const help = (
    <HelpTip label="Grid orientation & key">
      <ul className="sfg-key sfg-key-pop small">{marks}</ul>
      <p style={{ margin: '8px 0 0' }}>
        Top of grid faces <b>{long}</b>
        {bed.rotDeg ? <> (turned {Math.abs(bed.rotDeg)}° {bed.rotDeg > 0 ? 'clockwise' : 'anticlockwise'})</> : null}.
        Grow tall crops along the {tallLong} side.
      </p>
    </HelpTip>
  );
  if (compact) return <div className="sfg-key-compact small muted"><span>Key · {compass}</span>{help}</div>;
  return (
    <ul className="sfg-key small muted">
      {marks}
      <li className="sfg-compass"><span className="compass-badge">{compass}</span>{help}</li>
    </ul>
  );
}
