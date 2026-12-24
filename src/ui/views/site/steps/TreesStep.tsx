import { useState } from 'react';
import { LidarPanel } from '../../LidarPanel.tsx';
import { SurveyPanel } from '../../SurveyPanel.tsx';
import { useGarden } from '../../../state/garden.tsx';
import { Click } from '../../../touch.ts';
import { TOOL_INFO } from '../tools.ts';
import type { SiteEditor } from '../useSiteEditor.ts';
import { StepIntro } from './StepIntro.tsx';

export function TreesStep({ editor }: { editor: SiteEditor }) {
  const { tool, setTool, setGhosts, focusId, setFocusId, scanOverlay, setScanOverlay } = editor;
  const { garden } = useGarden();
  const n = garden.site.obstacles.length;
  // With the laser scan supplying the shade, traced trees and buildings are reference only (fences still
  // cast shade): the scan's panel shrinks to a status line and the other two ways fold into one section.
  const scanOn = garden.site.shadeSource === 'lidar' && !!garden.site.lidar;
  const [tracedOpen, setTracedOpen] = useState(false);
  const maps = (title: string) => (
    <>
      <h3 className="sub">{title}</h3>
      <p className="small muted">Trees from a satellite tree-height map, buildings from OpenStreetMap.</p>
      <SurveyPanel onDraft={setGhosts} focusId={focusId} setFocusId={setFocusId} />
    </>
  );
  const draw = (title: string) => (
    <>
      <h3 className="sub">{title}</h3>
      <div className="row gap wrap">
        {(['building', 'tree', 'fence'] as const).map((t) => (
          <button key={t} className={tool === t ? 'active' : ''} onClick={() => setTool(t)}>{TOOL_INFO[t].icon} {TOOL_INFO[t].label}</button>
        ))}
      </div>
      <p className="small muted">{Click} anything on the map to edit or delete it; drag to move it.</p>
    </>
  );
  return (
    <>
      <StepIntro
        title="Trees & buildings"
        sub="Add nearby trees, houses, and fences that cast shade."
      />
      {scanOn ? (
        <>
          <LidarPanel overlay={scanOverlay} setOverlay={setScanOverlay} compact />
          <details className="sub-details traced-tools" open={tracedOpen || tool !== 'select'} onToggle={(e) => setTracedOpen(e.currentTarget.open)}>
            <summary className="small"><b>Add or edit traced shapes</b> — fences still cast shade; trees and buildings are kept for reference</summary>
            {maps('Find them from maps')}
            {draw('Draw them on the photo')}
          </details>
        </>
      ) : (
        <>
          <h3 className="sub">Measure them with a laser scan</h3>
          <LidarPanel overlay={scanOverlay} setOverlay={setScanOverlay} />
          {maps('Or find them from maps')}
          {draw('Or draw them on the photo')}
        </>
      )}
      <p className="small">{n ? `${n} on the map so far.` : 'Nothing on the map yet.'}</p>
    </>
  );
}
