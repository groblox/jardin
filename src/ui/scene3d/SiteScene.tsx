// The yard in 3D: look round it, scrub through the day, pick things, move them and add new ones.
import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { Pt } from '../../core/model/types.ts';
import { CAMERA_VIEWS, type CameraView } from '../../core/scene/camera.ts';
import { boxAt, newBuilding, newFence, newTree, type ThingRef } from '../../core/site/edit.ts';
import { IMAGERY_ATTRIBUTION } from '../../core/site/tiles.ts';
import { loadPref } from '../prefs.ts';
import { Click, click } from '../touch.ts';
import { moveFocus } from '../views/site/moveFocus.ts';
import { SunClock } from '../views/site/SunClock.tsx';
import { TOOL_INFO } from '../views/site/tools.ts';
import type { SiteEditor, Tool } from '../views/site/useSiteEditor.ts';
import { ViewSwitch } from '../views/site/ViewSwitch.tsx';
import type { SceneEngine } from './engine.ts';
import { useSceneEngine, type GroundCover } from './useSceneEngine.ts';

const TOOLS: Tool[] = ['select', 'bed', 'tree', 'building', 'fence'];
const NAMES: Partial<Record<Tool, string>> = { bed: 'Bed', tree: 'Tree', building: 'Building', fence: 'Fence' };
const CLICK_PX = 5;

/** Put something of a usual size down around a spot. */
function place(editor: SiteEditor, [x, y]: Pt) {
  const [cx, cy] = [Math.round(x), Math.round(y)];
  if (editor.tool === 'bed') editor.addBed({ x: cx - 2, y: cy - 4, widthFt: 4, lengthFt: 8 });
  if (editor.tool === 'tree') editor.add(newTree(cx, cy));
  if (editor.tool === 'building') editor.add(newBuilding(boxAt(cx - 6, cy - 5, 12, 10)));
  if (editor.tool === 'fence') editor.add(newFence(cx - 8, cy, cx + 8, cy));
}

export function SiteScene({ editor }: { editor: SiteEditor }) {
  const { tool, selected, select } = editor;
  const [cover, setCover] = useState<GroundCover>('now');
  const { hostRef, compass, engine, trouble, tryAgain, camera, look, sunUp } = useSceneEngine(editor, cover);
  const press = useRef<{ x: number; y: number; thing: ThingRef | null; drag: { ref: ThingRef; from: Pt } | null } | null>(null);
  const placing = tool !== 'select';

  // Dragging the selected thing moves it; dragging anything else turns the yard.
  const onPointerDownCapture = (e: PointerEvent) => {
    if (!engine || !e.isPrimary || e.button !== 0) return;
    const { thing, ground } = engine.pick(e.clientX, e.clientY);
    const drag = !placing && thing && thing.id === selected?.id && ground ? { ref: thing, from: ground } : null;
    press.current = { x: e.clientX, y: e.clientY, thing, drag };
    engine.holdCamera(!!drag);
  };
  const onPointerMove = (e: PointerEvent) => {
    const drag = press.current?.drag;
    const ground = drag && engine?.pick(e.clientX, e.clientY).ground;
    if (!ground) return;
    const [dx, dy] = [Math.round(ground[0] - drag.from[0]), Math.round(ground[1] - drag.from[1])];
    if (!dx && !dy) return;
    editor.move(drag.ref, dx, dy);
    drag.from = [drag.from[0] + dx, drag.from[1] + dy];
  };
  const onPointerUp = (e: PointerEvent) => {
    const down = press.current;
    press.current = null;
    engine?.holdCamera(false);
    if (!engine || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_PX) return;
    const { ground } = engine.pick(e.clientX, e.clientY);
    if (placing) return void (ground && place(editor, ground));
    select(down.thing);
    if (!down.thing && ground && (editor.step === 'sun' || editor.step === 'beds')) editor.setInspect({ x: ground[0], y: ground[1] });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const moves = { ArrowLeft: { turnDeg: 10 }, ArrowRight: { turnDeg: -10 }, ArrowUp: { tiltDeg: -6 }, ArrowDown: { tiltDeg: 6 }, '+': { zoom: 0.85 }, '=': { zoom: 0.85 }, '-': { zoom: 1.18 } };
    const move = moves[e.key as keyof typeof moves];
    if (move) engine?.orbit(move);
    else if (e.key !== 'Enter' || !placing || !engine) return;
    else {
      const box = engine.canvas.getBoundingClientRect();
      const { ground } = engine.pick(box.left + box.width / 2, box.top + box.height / 2);
      if (ground) place(editor, ground);
    }
    e.preventDefault();
  };

  return (
    <div className={`map-pane scene ${placing ? 'placing' : ''}`}>
      <div className="scene-host" ref={hostRef} onPointerDownCapture={onPointerDownCapture} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { press.current = null; engine?.holdCamera(false); }} onKeyDown={onKeyDown}>
        {trouble ? (
          <div className="scene-trouble" role="alert">
            <h3>{trouble === 'lost' ? 'The 3D view stopped' : '3D is not available here'}</h3>
            <p>{trouble === 'lost' ? 'The browser took back the graphics it was using.' : 'This browser or device can’t draw 3D graphics. The flat map shows the same yard, sun and shade.'}</p>
            <div className="row gap">
              {trouble === 'lost' && <button className="primary" onClick={tryAgain}>Try again</button>}
              <button onClick={() => editor.setFlat(true)}>Open the map</button>
            </div>
          </div>
        ) : (
          <SceneTools editor={editor} engine={engine} compass={compass} seeAll={() => look('corner')} />
        )}
      </div>
      {!trouble && (
        <div className="scene-bar">
          <div className="scene-bar-row">
            <select value={camera ?? ''} onChange={(e) => look(e.target.value as CameraView)} aria-label="Camera">
              <option value="" disabled>Your own view</option>
              {CAMERA_VIEWS.map((v) => <option key={v.id} value={v.id} disabled={v.id === 'sun' && !sunUp}>{v.label}</option>)}
            </select>
            <div className="segmented small" role="radiogroup" aria-label="On the ground">
              <button role="radio" aria-checked={cover === 'now'} className={cover === 'now' ? 'active' : ''} onClick={() => setCover('now')}>Shade now</button>
              <button role="radio" aria-checked={cover === 'hours'} className={cover === 'hours' ? 'active' : ''} onClick={() => setCover('hours')}>Hours of sun</button>
            </div>
            <span className="muted small scene-tip">{selected ? 'Drag it to move it' : `Drag to turn · ${click} a thing to change it`}</span>
          </div>
          <SunClock editor={editor} sunUp={sunUp} />
        </div>
      )}
    </div>
  );
}

/** The buttons over the picture. Presses on them are not presses on the yard. */
function SceneTools({ editor, engine, compass, seeAll }: { editor: SiteEditor; engine: SceneEngine | null; compass: RefObject<HTMLSpanElement | null>; seeAll: () => void }) {
  const { tool, setTool } = editor;
  return (
    <div className="scene-overlay" onPointerDownCapture={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="map-float map-tools" role="toolbar" aria-label="3D tools" onKeyDown={moveFocus}>
        {TOOLS.map((t) => (
          <button key={t} className={tool === t ? 'active' : ''} aria-pressed={tool === t} onClick={() => setTool(t)}>
            <span className="tool-icon" aria-hidden="true">{TOOL_INFO[t].icon}</span> {NAMES[t] ? <><span className="visually-hidden">Add </span>{NAMES[t]}</> : TOOL_INFO[t].label}
          </button>
        ))}
      </div>
      <ViewSwitch editor={editor} />
      {tool !== 'select' && (
        <div className="map-float map-hint">
          {Click} the ground to put down a {NAMES[tool]?.toLowerCase()} · <button className="link" onClick={() => setTool('select')}>cancel</button>
        </div>
      )}
      <div className="map-float map-zoom">
        <button onClick={() => engine?.orbit({ zoom: 0.8 })} aria-label="Move closer">+</button>
        <button onClick={() => engine?.orbit({ zoom: 1.25 })} aria-label="Move away">−</button>
        <button onClick={seeAll} title="See the whole yard" aria-label="See the whole yard">⤢</button>
      </div>
      <div className="map-float north" role="img" aria-label="North arrow"><span ref={compass}>▲<b>N</b></span></div>
      {loadPref('photo', true) && <div className="attribution">{IMAGERY_ATTRIBUTION}</div>}
    </div>
  );
}
