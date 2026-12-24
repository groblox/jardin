// Keeps the engine in step with the garden, the sun and the selection.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cameraPose, lookBearing, towards, type CameraPose, type CameraView } from '../../core/scene/camera.ts';
import { buildScene, sceneHeight, sceneKey } from '../../core/scene/scene.ts';
import { parseIso } from '../../core/shared/util.ts';
import { chooseZoom, tilesForView } from '../../core/site/tiles.ts';
import { daySamples } from '../../core/sun/samples.ts';
import { sunPosition } from '../../core/sun/solar.ts';
import { useElementSize, useMediaQuery } from '../hooks.ts';
import { useTiles } from '../imagery.ts';
import { loadPref } from '../prefs.ts';
import { useGarden } from '../state/garden.tsx';
import type { SunPaint } from '../views/site/map/paintGround.ts';
import { useMoment, useShadeNow } from '../views/site/useShadeNow.ts';
import type { SiteEditor } from '../views/site/useSiteEditor.ts';
import { SceneEngine } from './engine.ts';
import { groundPicture, shadePicture } from './pictures.ts';

/** What lies on the ground: the shade right now, or a season's hours of sun. */
export type GroundCover = 'now' | 'hours';

const AROUND = '#8d9b78';

export function useSceneEngine(editor: SiteEditor, cover: GroundCover) {
  const { garden, sun } = useGarden();
  const { site } = garden;
  const [box, size] = useElementSize<HTMLDivElement>();
  const host = useRef<HTMLDivElement | null>(null);
  const hostRef = useCallback((el: HTMLDivElement | null) => {
    host.current = el;
    box(el);
  }, [box]);
  const compass = useRef<HTMLSpanElement>(null);
  const north = useRef(site.northDeg);
  north.current = site.northDeg;
  const lastPose = useRef<CameraPose | null>(null);
  const [engine, setEngine] = useState<SceneEngine | null>(null);
  const [trouble, setTrouble] = useState<'unavailable' | 'lost' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [camera, setCamera] = useState<CameraView | null>('corner');
  const stillness = useMediaQuery('(prefers-reduced-motion: reduce)');

  useEffect(() => {
    let made: SceneEngine;
    try {
      made = new SceneEngine({
        onCamera(pose) {
          lastPose.current = pose;
          if (compass.current) compass.current.style.transform = `rotate(${-lookBearing(pose, north.current)}deg)`;
        },
        onTaken: () => setCamera(null),
        onLost: () => setTrouble('lost'),
      });
    } catch {
      return setTrouble('unavailable');
    }
    made.canvas.tabIndex = 0;
    made.canvas.setAttribute('role', 'img');
    made.canvas.setAttribute('aria-label', 'Your yard in 3D. Arrow keys turn it, plus and minus move closer and away.');
    host.current!.append(made.canvas);
    setTrouble(null);
    setEngine(made);
    return () => {
      made.dispose();
      setEngine(null);
    };
  }, [attempt]);

  const date = useMemo(() => parseIso(editor.shadeDate), [editor.shadeDate]);
  const key = sceneKey(garden, date);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model = useMemo(() => buildScene(garden, date), [key]);
  const moment = useMoment(editor);

  useEffect(() => engine?.setSize(size.w, size.h), [engine, size.w, size.h]);
  useEffect(() => engine?.setScene(model), [engine, model]);

  // The camera starts from a corner; coming back, it is where it was left.
  const aspect = size.h ? size.w / size.h : 0;
  const pose = useCallback((view: CameraView) => cameraPose(site, sceneHeight(model), view, aspect || 1, moment), [site, model, aspect, moment]);
  const placed = useRef<SceneEngine | null>(null);
  useEffect(() => {
    if (!engine || !aspect || placed.current === engine) return;
    placed.current = engine;
    engine.setCamera(lastPose.current ?? pose('corner')!, false);
  }, [engine, aspect, pose]);
  const look = (view: CameraView) => {
    const to = pose(view);
    if (!to) return;
    engine?.setCamera(to, !stillness);
    setCamera(view);
  };

  const [photoOn] = useState(() => loadPref('photo', true));
  const tiles = useMemo(
    () => (photoOn ? tilesForView(site, 0, 0, site.widthFt, site.depthFt, Math.min(19, chooseZoom(site.lat, 8))) : []),
    [photoOn, site],
  );
  const { get: tileImage, version } = useTiles(tiles.map((t) => t.url));
  useEffect(() => {
    engine?.setGround(groundPicture(site, { tiles, tileImage }), AROUND);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, model, tiles, version]);

  const shade = useShadeNow(editor, cover === 'now', 48_000);
  const season = sun.season;
  useEffect(() => {
    if (!engine) return;
    const paint: SunPaint | null = shade
      ? { kind: 'now', ...shade, sunUp: shade.sample.el > 0 }
      : cover === 'hours' && season ? { kind: 'heat', map: season } : null;
    engine.setShade(paint && shadePicture(site, paint));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, model, shade, cover, season]);

  const { azimuth, elevation } = sunPosition(moment, site.lat, site.lon);
  const sunUp = elevation > 0;
  useEffect(() => {
    engine?.setSun({
      now: sunUp ? towards(site.northDeg, azimuth, elevation) : null,
      path: daySamples(site, date, 15).map((s) => towards(site.northDeg, s.az, s.el)),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, model, date, azimuth, elevation]);
  useEffect(() => engine?.select(editor.selected?.id ?? editor.focusId), [engine, model, editor.selected, editor.focusId]);

  return { hostRef, compass, engine, trouble, tryAgain: () => setAttempt((n) => n + 1), camera, look, sunUp };
}
