// Site & sun: the yard, flat or in 3D, beside a five-step panel —
// Your yard → Trees & buildings → Heights → Sun → Beds. One step's controls at a time.
import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from 'react';
import { STEP_IDS } from '../../../core/gardenfile/setup.ts';
import type { SetupStepId } from '../../../core/model/types.ts';
import { useMediaQuery } from '../../hooks.ts';
import { SiteMap } from './map/SiteMap.tsx';
import { MeasurePanel } from './MeasurePanel.tsx';
import { moveFocus } from './moveFocus.ts';
import { PointInspector } from './PointInspector.tsx';
import { PhotoPanel, SelectionPanel, SelectionSheets } from './SelectionPanel.tsx';
import { BedsStep } from './steps/BedsStep.tsx';
import { HeightsStep } from './steps/HeightsStep.tsx';
import { SunStep } from './steps/SunStep.tsx';
import { TreesStep } from './steps/TreesStep.tsx';
import { YardStep } from './steps/YardStep.tsx';
import { ThingList } from './ThingList.tsx';
import { STEP_LABEL } from './tools.ts';
import { useSiteEditor, type SiteEditor } from './useSiteEditor.ts';

// Three.js is only fetched when someone asks for the 3D view.
const SiteScene = lazy(() => import('../../scene3d/SiteScene.tsx').then((m) => ({ default: m.SiteScene })));

const STEP: Record<SetupStepId, (props: { editor: SiteEditor }) => React.ReactNode> = { yard: YardStep, trees: TreesStep, heights: HeightsStep, sun: SunStep, beds: BedsStep };

/** Fill the window below the top bar. */
function useHeightBelow(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(640);
  useEffect(() => {
    const fit = () => setHeight(Math.max(420, window.innerHeight - (ref.current?.getBoundingClientRect().top ?? 80) - window.scrollY - 16));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [ref]);
  return height;
}

/** Delete removes the selection, Escape lets go of everything. */
function useSiteKeys({ removeSelected, select, setTool, setInspect }: SiteEditor) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        select(null);
        setTool('select');
        setInspect(null);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !(e.target as Element).closest?.('input, select, textarea')) removeSelected();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}

export function SiteView() {
  const editor = useSiteEditor();
  const { flat, step, allDone, measure, setMeasure, inspect, setInspect, photoOpen } = editor;
  const root = useRef<HTMLDivElement>(null);
  const height = useHeightBelow(root);
  const phone = useMediaQuery('(max-width: 900px)');
  useSiteKeys(editor);
  const StepPanel = STEP[step];

  return (
    <div ref={root} className={`site2 ${photoOpen && !phone ? 'with-photo' : ''}`} style={{ height }}>
      <h1 className="visually-hidden">Site &amp; sun</h1>
      {photoOpen && !phone && <div className="photo-col"><PhotoPanel editor={editor} /></div>}
      {flat ? (
        <SiteMap editor={editor} />
      ) : (
        <Suspense fallback={<div className="map-pane scene-loading" role="status">Loading the 3D view…</div>}>
          <SiteScene editor={editor} />
        </Suspense>
      )}
      <aside className="step-panel">
        <StepTabs editor={editor} />
        <div className="step-body">
          {!phone && <SelectionPanel editor={editor} />}
          {measure && <MeasurePanel key={JSON.stringify(measure)} span={measure} setMeasure={setMeasure} />}
          {inspect && !phone ? <PointInspector x={inspect.x} y={inspect.y} onClose={() => setInspect(null)} /> : <StepPanel editor={editor} />}
          <ThingList editor={editor} />
        </div>
        {!allDone && <StepFooter editor={editor} />}
      </aside>
      {phone && <SelectionSheets editor={editor} />}
    </div>
  );
}

function StepTabs({ editor: { steps, step, allDone, goStep } }: { editor: SiteEditor }) {
  return (
    <nav className={`steps ${allDone ? 'as-tabs' : ''}`} aria-label={allDone ? 'Site & sun' : 'Steps'} onKeyDown={moveFocus}>
      {steps.map((s, i) => (
        <button key={s.id} className={`step ${s.id === step ? 'active' : ''} ${s.done && !allDone ? 'done' : ''}`} aria-current={s.id === step ? (allDone ? 'true' : 'step') : undefined} onClick={() => goStep(s.id)}>
          {!allDone && <span className="step-num" aria-hidden="true">{s.done ? '✓' : i + 1}</span>}
          <span className="step-label">{STEP_LABEL[s.id]}</span>
          {s.done && !allDone && <span className="visually-hidden"> (done)</span>}
        </button>
      ))}
    </nav>
  );
}

function StepFooter({ editor: { step, goStep, nextStep } }: { editor: SiteEditor }) {
  const i = STEP_IDS.indexOf(step);
  const next = STEP_IDS[i + 1];
  return (
    <footer className="step-nav">
      <button onClick={() => goStep(STEP_IDS[i - 1])} disabled={i === 0}>← Back</button>
      <button className="primary" onClick={nextStep}>{next ? `Next: ${STEP_LABEL[next]} →` : 'Plan what to grow →'}</button>
    </footer>
  );
}
