import type { SunPeriod } from '../../../../core/sun/samples.ts';
import { Field } from '../../../components/Field.tsx';
import { HelpTip } from '../../../components/Page.tsx';
import { useGarden } from '../../../state/garden.tsx';
import { Click, isTouch } from '../../../touch.ts';
import { SkyPhotosPanel } from '../../SkyPhotos.tsx';
import { SunClock } from '../SunClock.tsx';
import type { SiteEditor } from '../useSiteEditor.ts';
import { StepIntro } from './StepIntro.tsx';

const PERIODS: { id: SunPeriod; label: string }[] = [
  { id: 'season', label: 'Growing season (frost-free)' },
  { id: 'summer-solstice', label: 'Midsummer (Jun 21)' },
  { id: 'equinox', label: 'Spring / fall equinox' },
  { id: 'winter-solstice', label: 'Midwinter (Dec 21)' },
  { id: 'year', label: 'Whole year' },
  { id: 'date', label: 'A specific date' },
];

export function SunStep({ editor }: { editor: SiteEditor }) {
  const { flat, sunMode: mode, setSunMode: setMode, setMapPick, setMarkers } = editor;
  const { sun, setSunPeriod } = useGarden();
  return (
    <>
      <StepIntro
        title="Sun"
        sub="Tap any spot on the map for its daily and yearly sun."
        help={
          <HelpTip label="Reading the sun heatmap">
            <p>Dark amber is shade, bright yellow is full sun. On the map, inside the solid line is 6+ h (full sun); between solid and dashed is 4–6 h (part sun).</p>
          </HelpTip>
        }
      />
      <div className="segmented" role="radiogroup" aria-label="Sun view">
        <button role="radio" aria-checked={mode === 'avg'} className={mode === 'avg' ? 'active' : ''} onClick={() => setMode('avg')}>Hours of sun</button>
        <button role="radio" aria-checked={mode === 'shadow'} className={mode === 'shadow' ? 'active' : ''} onClick={() => setMode('shadow')}>Shadows at a time</button>
      </div>
      {mode === 'avg' ? (
        <>
          <Field label="Averaged over">
            <select value={sun.period} onChange={(e) => setSunPeriod(e.target.value as SunPeriod)}>
              {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </Field>
          {sun.period === 'date' && <input type="date" value={sun.date} onChange={(e) => e.target.value && setSunPeriod('date', e.target.value)} aria-label="Date" />}
          {sun.computing && <p className="small muted">Working it out… {Math.round(sun.progress * 100)}%</p>}
          {!flat && <p className="small">Bright yellow gets the most sun, dark amber the least. The map draws lines at 6 and 4 hours.</p>}
          {flat && <ul className="sun-key small">
            <li><b>Inside the solid line — 6 h or more:</b> full sun. Tomatoes, peppers, squash, beans, most herbs.</li>
            <li><b>Between the lines — 4 to 6 h:</b> part sun. Lettuce, greens, peas, roots.</li>
            <li><b>Darker than that:</b> shade-tolerant plants only.</li>
          </ul>}
          <p className="small">{isTouch || !flat ? '' : 'Hover the map to read any spot. '}<b>{Click} a spot</b> for its sun through the day and year.</p>
        </>
      ) : (
        <>
          {flat && <SunClock editor={editor} />}
          <p className="small muted">Slide through the day to watch the shadows move. {flat ? 'The yellow dot' : 'The yellow ball'} shows where the sun is.</p>
        </>
      )}
      <h3 className="sub">Sky photos (360°)</h3>
      <SkyPhotosPanel setMapPick={setMapPick} setMarkers={setMarkers} />
    </>
  );
}
