import { bedSunHours } from '../../../../core/sun/bedsun.ts';
import { Field, NumberInput } from '../../../components/Field.tsx';
import { useGarden } from '../../../state/garden.tsx';
import type { SiteEditor } from '../useSiteEditor.ts';
import { StepIntro } from './StepIntro.tsx';

export function BedsStep({ editor }: { editor: SiteEditor }) {
  const { placeOptions, setPlaceOptions, candidates, selected } = editor;
  const { garden, sun } = useGarden();
  return (
    <>
      <StepIntro
        title="Beds"
        sub="Find the sunniest spots or draw beds directly."
      />
      <h3 className="sub">Find the sunniest spots</h3>
      <div className="grid2">
        <Field label="Bed width"><NumberInput value={placeOptions.widthFt} min={1} suffix="ft" onChange={(v) => setPlaceOptions({ ...placeOptions, widthFt: Math.round(v) })} /></Field>
        <Field label="Bed length"><NumberInput value={placeOptions.lengthFt} min={1} suffix="ft" onChange={(v) => setPlaceOptions({ ...placeOptions, lengthFt: Math.round(v) })} /></Field>
      </div>
      <div className="row gap wrap">
        <button className="primary" onClick={editor.findSpots} disabled={!sun.season}>{sun.season ? 'Find spots' : 'Working out the sun…'}</button>
        <button onClick={() => editor.setTool('bed')}>▦ Draw a bed</button>
      </div>
      {candidates.length > 0 && (
        <>
          <ol className="candidates">
            {candidates.map((c, i) => (
              <li key={i}>
                <span className="badge-num">{i + 1}</span>
                <div className="grow">
                  <b className="tabular">{c.meanSun.toFixed(1)} h</b> of sun <span className="muted small">(at least {c.minSun.toFixed(1)} h everywhere in the bed)</span>
                </div>
                <button onClick={() => editor.addSpot(c)}>Add</button>
              </li>
            ))}
          </ol>
          <button className="link small" onClick={editor.clearSpots}>Clear suggestions</button>
        </>
      )}
      <h3 className="sub">Your beds</h3>
      {garden.beds.length === 0 ? (
        <p className="small muted">None yet.</p>
      ) : (
        <ul className="height-list">
          {garden.beds.map((b) => (
            <li key={b.id} className={selected?.id === b.id ? 'focus' : ''}>
              <button className="link grow name" onClick={() => editor.select({ type: 'bed', id: b.id })}>{b.name}</button>
              <span className="small muted tabular">{b.widthFt}×{b.lengthFt} ft{sun.season ? ` · ${bedSunHours(sun.season, b).toFixed(1)} h sun` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
