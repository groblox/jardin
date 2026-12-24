// What Site & sun is showing and editing, shared by the flat map, the 3D view and the side panel.
import { useEffect, useMemo, useState } from 'react';
import type { Bed, Obstacle, SetupStepId } from '../../../core/model/types.ts';
import { newBed } from '../../../core/gardenfile/defaults.ts';
import { firstOpenStep, isSampleBed, setupSteps, confirmStep, STEP_IDS } from '../../../core/gardenfile/setup.ts';
import { isoDate } from '../../../core/shared/util.ts';
import { addBed, addObstacle, changeBed, changeObstacle, moveThing, removeThing, turnBed, type ThingRef } from '../../../core/site/edit.ts';
import type { DraftItem } from '../../../core/site/survey.ts';
import { findBestPlacements, type PlacementCandidate } from '../../../core/sun/placement.ts';
import { loadPref, savePref } from '../../prefs.ts';
import { useGarden } from '../../state/garden.tsx';

export type Tool = 'select' | 'lot' | 'bed' | 'building' | 'tree' | 'fence' | 'measure';
export type SunStyle = 'heat' | 'shade';
/** Hours of sun averaged over a period, or the shadows at one moment. */
type SunMode = 'avg' | 'shadow';
export type MapPick = ((x: number, y: number) => void) | null;
export type SetMapPick = (fn: MapPick, hint?: string) => void;

/** A numbered pin on the map (photo measuring, sky photos). */
export interface MapMarker {
  x: number;
  y: number;
  label: string;
  active?: boolean;
}

/** A line drawn or dragged on the map. */
export interface Span {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type SiteEditor = ReturnType<typeof useSiteEditor>;

export function useSiteEditor() {
  const { garden, update, removeWithUndo, sun, setSelectedBedId, setTab, pendingSiteStep, clearPendingSiteStep } = useGarden();
  const { site, beds } = garden;
  const steps = setupSteps(garden);
  // Once every step is ticked this is a place to look at sun and beds, not a wizard: plain tabs, no
  // Back / Next, and it opens on Sun or Beds. If a tick comes undone (say the last bed is deleted) the
  // wizard comes back, leading to what is left to do.
  const allDone = steps.every((s) => s.done);
  const [step, setStep] = useState<SetupStepId>(() => {
    const saved = STEP_IDS.find((id) => id === loadPref<string>('siteStep', ''));
    if (allDone) return saved === 'beds' ? 'beds' : 'sun';
    return saved ?? firstOpenStep(steps);
  });
  const [flat, setFlat] = useState(true);
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<ThingRef | null>(null);
  const [inspect, setInspect] = useState<{ x: number; y: number } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Span | null>(null);

  // The map starts with the hours of sun, the 3D view with the shade of the moment; each keeps what was chosen in it.
  const [sunModes, setSunModes] = useState<{ map: SunMode; scene: SunMode }>({ map: 'avg', scene: 'shadow' });
  const view = flat ? 'map' : 'scene';
  const sunMode = sunModes[view];
  const setSunMode = (mode: SunMode) => setSunModes((m) => ({ ...m, [view]: mode }));
  const [sunStyle, setSunStyle] = useState<SunStyle>(() => loadPref('sunStyle', 'heat'));
  const [shadeDate, setShadeDate] = useState(() => isoDate(new Date()));
  const [shadeMinutes, setShadeMinutes] = useState(13 * 60);
  const [scanOverlay, setScanOverlay] = useState(false);

  const [placeOptions, setPlaceOptions] = useState({ widthFt: 4, lengthFt: 8, targetHours: 6, count: 5 });
  const [candidates, setCandidates] = useState<PlacementCandidate[]>([]);
  const [ghosts, setGhosts] = useState<DraftItem[] | null>(null);

  const [photoOpen, setPhotoOpen] = useState(false);
  const [markers, setMarkers] = useState<MapMarker[] | null>(null);
  const [mapPick, setMapPickState] = useState<{ pick: NonNullable<MapPick>; hint?: string } | null>(null);

  const commands = useMemo(() => {
    const select = (ref: ThingRef | null) => {
      setSelected(ref);
      if (ref) setInspect(null);
    };
    return {
      select,
      goStep(s: SetupStepId) {
        setStep(s);
        savePref('siteStep', s);
        setTool('select');
        setSelected(null);
        setInspect(null);
        setCandidates([]);
        setPhotoOpen(false);
        setMeasure(null);
      },
      setMapPick: ((fn, hint) => {
        if (fn) setFlat(true); // spots are picked on the flat map
        setMapPickState(fn && { pick: fn, hint });
      }) as SetMapPick,
      setSunStyle(s: SunStyle) {
        setSunStyle(s);
        savePref('sunStyle', s);
      },
      updateBed: (id: string, fn: (b: Bed) => Bed) => update((g) => changeBed(g, id, fn)),
      updateObstacle: (id: string, fn: (o: Obstacle) => Obstacle) => update((g) => changeObstacle(g, id, fn)),
      turn: (id: string, deg: number) => update((g) => turnBed(g, id, deg)),
      move: (ref: ThingRef, dx: number, dy: number) => update((g) => moveThing(g, ref, dx, dy)),
      /** Put something new on the site, and select it. */
      add(o: Obstacle) {
        update((g) => addObstacle(g, o));
        select({ type: 'obstacle', id: o.id });
        setTool('select');
      },
      addBed(at: Pick<Bed, 'x' | 'y' | 'widthFt' | 'lengthFt'>) {
        const bed = newBed(at);
        update((g) => addBed(g, { ...bed, name: `Bed ${g.beds.length + 1}` }));
        select({ type: 'bed', id: bed.id });
        setTool('select');
      },
    };
  }, [update]);
  const { goStep, select } = commands;

  // Another page asked for a particular step: go there, once.
  useEffect(() => {
    if (!pendingSiteStep) return;
    if (pendingSiteStep !== step) goStep(pendingSiteStep);
    clearPendingSiteStep();
  }, [pendingSiteStep, step, goStep, clearPendingSiteStep]);

  const bed = selected?.type === 'bed' ? beds.find((b) => b.id === selected.id) : undefined;
  const obstacle = selected?.type === 'obstacle' ? site.obstacles.find((o) => o.id === selected.id) : undefined;

  return {
    ...commands,
    steps, allDone, step, flat, setFlat, tool, setTool,
    selected, bed, obstacle, inspect, setInspect, focusId, setFocusId, measure, setMeasure,
    sunMode, setSunMode, sunStyle, shadeDate, setShadeDate, shadeMinutes, setShadeMinutes, scanOverlay, setScanOverlay,
    placeOptions, setPlaceOptions, candidates, ghosts, setGhosts,
    photoOpen, setPhotoOpen, markers, setMarkers, mapPick,

    /** Tick this step off and go on; after the last, on to the beds themselves. */
    nextStep() {
      update((g) => confirmStep(g, step));
      const next = STEP_IDS[STEP_IDS.indexOf(step) + 1];
      if (next) return goStep(next);
      const first = beds.find((b) => !isSampleBed(b.id)) ?? beds[0];
      if (first) setSelectedBedId(first.id);
      setTab('beds');
    },
    openBed(id: string) {
      setSelectedBedId(id);
      setTab('beds');
    },
    /** No "are you sure": the message that follows offers to take it back. */
    removeSelected() {
      if (!selected) return;
      const what = bed ? `bed “${bed.name}” and its plantings` : obstacle ? `${obstacle.kind} “${obstacle.name}”` : 'the selection';
      removeWithUndo(`Deleted ${what}`, (g) => removeThing(g, selected));
      select(null);
    },
    findSpots() {
      setFlat(true);
      if (sun.season) setCandidates(findBestPlacements(sun.season, { ...placeOptions, existingBeds: beds, boundary: site.boundary }));
    },
    clearSpots: () => setCandidates([]),
    addSpot(c: PlacementCandidate) {
      commands.addBed({ x: Math.round(c.x), y: Math.round(c.y), widthFt: c.widthFt, lengthFt: c.lengthFt });
      setCandidates((all) => all.filter((x) => x !== c));
    },
  };
}
