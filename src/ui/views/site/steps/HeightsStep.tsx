import type { Obstacle, Site } from '../../../../core/model/types.ts';
import { changeObstacle } from '../../../../core/site/edit.ts';
import { obstacleCentre } from '../../../../core/site/survey.ts';
import { NumberInput } from '../../../components/Field.tsx';
import { HelpTip } from '../../../components/Page.tsx';
import { useGarden } from '../../../state/garden.tsx';
import type { SiteEditor } from '../useSiteEditor.ts';
import { StepIntro } from './StepIntro.tsx';

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** "on your lot" or the compass direction from the lot, e.g. "south-west". */
function whereIs(site: Site, o: Obstacle) {
  const [x, y] = obstacleCentre(o);
  if (x >= 0 && y >= 0 && x <= site.widthFt && y <= site.depthFt) return 'on your lot';
  const dx = x - site.widthFt / 2;
  const dy = y - site.depthFt / 2;
  // Map bearing of the offset, then relative to true north (northDeg is the map bearing of north).
  const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI - site.northDeg;
  return `${COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]} of the lot`;
}

export function HeightsStep({ editor }: { editor: SiteEditor }) {
  const { selected, select, setFocusId, photoOpen, setPhotoOpen } = editor;
  const { garden, update } = useGarden();
  const obs = [...garden.site.obstacles].sort((a, b) => Number(!!b.review) - Number(!!a.review) || b.heightFt - a.heightFt);
  const toCheck = obs.filter((o) => o.review).length;
  const set = (id: string, patch: { heightFt?: number; review: undefined }) => update((g) => changeObstacle(g, id, (o) => ({ ...o, ...patch })));
  return (
    <>
      <StepIntro
        title="Heights"
        sub={toCheck > 0 ? `${toCheck} imported estimate${toCheck === 1 ? '' : 's'} marked ? to review.` : 'Check heights, especially south of your beds.'}
        help={
          <HelpTip label="Why obstacle heights matter">
            <p>A shadow is as long as the obstacle is tall. Review any imported heights marked ?, or measure them from a tilted photo.</p>
          </HelpTip>
        }
      />
      {obs.length === 0 ? (
        <p className="muted">Nothing on the map yet — go back a step to add trees and buildings.</p>
      ) : (
        <ul className="height-list">
          {obs.map((o) => (
            <li key={o.id} className={selected?.id === o.id ? 'focus' : ''} onMouseEnter={() => setFocusId(o.id)} onMouseLeave={() => setFocusId(null)}>
              <button className="link grow name" onClick={() => select({ type: 'obstacle', id: o.id })}>
                {o.name}
                {o.review && <span className="check-ink"> ?</span>}
                <span className="muted small meta">{whereIs(garden.site, o)}{o.kind === 'tree' ? ` · ${Math.round(o.canopyRadiusFt * 2)} ft wide` : ''}</span>
              </button>
              <NumberInput value={o.heightFt} min={1} step={1} suffix="ft" onChange={(v) => set(o.id, { heightFt: v, review: undefined })} />
              {o.review ? <button className="small" onClick={() => set(o.id, { review: undefined })} title="This height looks right">✓ OK</button> : <span className="ok-mark" aria-label="checked">✓</span>}
            </li>
          ))}
        </ul>
      )}
      {toCheck > 1 && (
        <button className="small" onClick={() => update((g) => ({ ...g, site: { ...g.site, obstacles: g.site.obstacles.map((o) => (o.review ? { ...o, review: undefined } : o)) } }))}>
          They all look right
        </button>
      )}
      <h3 className="sub">Not sure? Measure from a photo</h3>
      <p className="small muted">Take a tilted 3D screenshot of your yard in Google Earth (or a photo from upstairs), match 4 ground points with the map, then click the tops of trees and roofs.</p>
      {!photoOpen && <button onClick={() => setPhotoOpen(true)}>Open photo measure</button>}
      {photoOpen && <p className="small">The photo panel is open beside the map.</p>}
    </>
  );
}
