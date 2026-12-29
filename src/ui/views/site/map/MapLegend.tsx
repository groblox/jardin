import { Click, click, isTouch } from '../../../touch.ts';
import type { SiteEditor } from '../useSiteEditor.ts';
import { HEAT_CSS } from './heat.ts';

export function MapLegend({ editor, photo, computing, traced, scan }: { editor: SiteEditor; photo: boolean; computing: boolean; traced: boolean; scan: boolean }) {
  const { step, tool, sunMode, sunStyle, setSunStyle, ghosts, obstacle } = editor;
  if (step === 'yard') {
    if (tool === 'lot') return <div className="small"><b>{Click} each corner</b> of your property on the photo. {Click} the first corner (yellow) to finish. {isTouch ? 'Pinch' : 'Scroll'} to zoom.</div>;
    if (traced) return <div className="small"><b>Drag a corner</b> to adjust · drag a <b>+</b> to add one · double-{click} a corner to remove it.</div>;
    return <div className="small">Find your address, then <b>trace your lot</b> on the photo. {isTouch ? 'Pinch' : 'Scroll'} or use +/− to zoom.</div>;
  }
  if (tool === 'select' && obstacle?.kind === 'building' && (step === 'trees' || step === 'heights')) return <div className="small"><b>Drag a corner</b> to reshape the building · drag a <b>+</b> to add a corner · double-{click} a corner to remove it.</div>;
  if (step === 'sun' || step === 'beds') {
    if (computing) return <div className="small">Working out the sun…</div>;
    if (sunMode === 'shadow' && step === 'sun') return <div className="small"><span className="lg-shade" /> Shadow at the chosen time · <span className="lg-sun-dot" /> sun direction</div>;
    const line = sunStyle === 'heat' ? ' on-heat' : '';
    return (
      <div className="small legend-sun">
        <div className="row between gap wrap">
          <b>Hours of direct sun a day</b>
          <div className="segmented small heat-toggle" role="radiogroup" aria-label="Map style">
            <button role="radio" aria-checked={sunStyle === 'heat'} className={sunStyle === 'heat' ? 'active' : ''} onClick={() => setSunStyle('heat')}>Heatmap</button>
            <button role="radio" aria-checked={sunStyle === 'shade'} className={sunStyle === 'shade' ? 'active' : ''} onClick={() => setSunStyle('shade')}>Shade</button>
          </div>
        </div>
        {sunStyle === 'heat' ? (
          <div className="heat-legend" aria-label="Colour scale from 0 to 10 or more hours">
            <span className="lg-heat" style={{ background: HEAT_CSS }} />
            <div className="heat-ticks tabular"><span>0</span><span>2</span><span>4</span><span>6</span><span>8</span><span>10+ h</span></div>
            <div className="heat-bands muted"><span>shade</span><span>part shade</span><span>part sun</span><span>full sun</span></div>
          </div>
        ) : (
          <div className="row gap"><span className="lg-ramp" /> <span>darker = fewer hours of sun</span></div>
        )}
        <div className="row gap"><span className={`lg-line${line}`} /> 6 h line: full sun inside</div>
        <div className="row gap"><span className={`lg-line dashed${line}`} /> 4 h line: part sun inside</div>
      </div>
    );
  }
  return (
    <div className="small legend-items">
      {scan && <span className="lg-scan-row"><span className="lg-scan" /> scan height 0 → 100 ft+ · <span className="lg-roof" /> roof</span>}
      <span><span className={`lg-box ${photo ? 'on-photo' : ''}`} /> building</span>
      <span><span className="lg-circle" /> tree</span>
      <span><span className="lg-fence" /> fence</span>
      <span><span className="lg-box dashed" /> height to check</span>
      {!!ghosts?.length && <span><span className="lg-box draft" /> found (not added yet)</span>}
    </div>
  );
}
