// What the Beds page is doing: the crop picked, the square open, the planting on the move — and the edits
// themselves. Every edit goes through the planning rules and lands as one undo step.
import { useEffect, useMemo, useState } from 'react';
import type { Bed, BedPlanting } from '../../../core/model/types.ts';
import { PLANT_BY_ID, type PlantType } from '../../../core/crops/plants.ts';
import { bedWarnings } from '../../../core/planning/bed.ts';
import { plantingInterval, squareSequence } from '../../../core/planning/occupancy.ts';
import { clearSquare, movePlanting, nextInSquare, placeCrop, plantingInSquare, successionPlanting, type Square } from '../../../core/planning/place.ts';
import { seasonFor } from '../../../core/planning/schedule.ts';
import { plantingHow, sowIndoorsDate, startsIndoors, type How } from '../../../core/planning/seedstart.ts';
import { plantingWindows } from '../../../core/planning/slots.ts';
import { fmtDate, isoDate, parseIso } from '../../../core/shared/util.ts';
import { bedToMap } from '../../../core/site/bedgeo.ts';
import { sampleMap } from '../../../core/sun/placement.ts';
import { useMediaQuery } from '../../hooks.ts';
import { useSoilProbes } from '../../sensors.tsx';
import { useGarden } from '../../state/garden.tsx';
import { sqName, withBed, type Brush, type MenuAt, type Sel, type Toast } from './beds.ts';
import { useBedDates } from './useBedDates.ts';

/** One brush stroke: a click, or a drag across squares — summed up in a single message. */
interface Stroke {
  visited: Set<string>;
  placed: { start: Date; text: string }[];
  busy: number;
  refused: string | null;
  removed: string[];
}
export const newStroke = (): Stroke => ({ visited: new Set(), placed: [], busy: 0, refused: null, removed: [] });

export type BedEditor = ReturnType<typeof useBedEditor>;

/** Windows that overlap (transplanting and direct sowing, say) shown as one. */
function joinWindows(windows: [Date, Date, Date][]): [Date, Date][] {
  const out: [Date, Date][] = [];
  for (const [from, to] of windows) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = to > last[1] ? to : last[1];
    else out.push([from, to]);
  }
  return out;
}

export function useBedEditor(bed: Bed) {
  const { garden, update, sun, removeWithUndo, toast: appToast, pendingBrush, setPendingBrush, pendingPlanting, setPendingPlanting, todayDate: today } = useGarden();
  const { site } = garden;
  const dates = useBedDates(bed);
  const { season, view } = dates;
  // Numbered soil probes (#1, #2, …) from Home Assistant: the badges on squares and the sensor picker.
  const { probes } = useSoilProbes();
  const isMobile = useMediaQuery('(max-width: 900px)');

  const [brush, setBrush] = useState<Brush>(null);
  const [method, setMethod] = useState<'auto' | How>('auto');
  const [sel, setSel] = useState<Sel>(null);
  /** The planting being moved: the next square pressed becomes its (top-left) square. */
  const [moving, setMoving] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [autoFill, setAutoFill] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const pickBrush = (next: Brush) => {
    setMoving(null);
    setBrush(next);
  };
  const pickMoving = (id: string | null) => {
    setBrush(null);
    setMoving(id);
  };

  // A crop picked on another page ("Plant it").
  useEffect(() => {
    if (!pendingBrush) return;
    const plant = PLANT_BY_ID[pendingBrush];
    if (plant) pickBrush({ kind: 'plant', plant });
    setPendingBrush(null);
  }, [pendingBrush, setPendingBrush]);
  // A planting opened from another page (a row of Plan's timeline). Its bed is already selected.
  useEffect(() => {
    if (!pendingPlanting) return;
    const p = garden.beds.find((b) => b.id === pendingPlanting.bedId)?.plantings.find((x) => x.id === pendingPlanting.plantingId);
    setPendingPlanting(null);
    if (!p || !PLANT_BY_ID[p.plantId]) return;
    dates.showPlanting(p);
    pickMoving(null);
    setSel({ col: p.col, row: p.row, plantingId: p.id });
  }, [pendingPlanting]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setMoving(null);
    setMenu(null);
  }, [bed.id, season]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.show ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);
  // The app-wide "Removed … · Undo" message sits in the same spot, and takes over.
  useEffect(() => {
    if (appToast) setToast(null);
  }, [appToast]);
  useEffect(() => {
    if (!brush && !moving) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') pickMoving(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [brush, moving]);

  /** Change this bed. Returning the same bed leaves the garden untouched: no undo step, no save. */
  const updateBed = (fn: (b: Bed) => Bed) => update(withBed(bed.id, fn));
  const say = (text: string, show?: Date) => setToast({ tone: 'good', undo: true, text, show: show && isoDate(show) !== isoDate(view) ? show : undefined });
  const warn = (text: string) => setToast({ tone: 'warning', text });

  const sunAt = useMemo(() => {
    const map = sun.season;
    return map ? (c: number, r: number) => sampleMap(map, 'sunHours', ...bedToMap(bed, c + 0.5, r + 0.5)) : undefined;
  }, [sun.season, bed]);

  const brushHow = brush?.kind === 'plant' ? plantingHow(brush.plant, method === 'auto' ? undefined : method) : null;
  const brushWindows = brush?.kind === 'plant' && brushHow ? joinWindows(plantingWindows(brush.plant, brushHow.method, seasonFor(site, season))) : [];

  const place = (plant: PlantType, at: Square, stroke: Stroke, dragging: boolean) => {
    updateBed((b) => {
      const res = placeCrop(b, site, {
        ...at, plant, season, view,
        how: plantingHow(plant, method === 'auto' ? undefined : method),
        notBefore: today <= dates.end ? today : undefined,
        skipBusy: dragging,
      });
      if (res.status === 'busy') stroke.busy++;
      else if (res.status === 'refused') stroke.refused = res.reason;
      else {
        const seeds = startsIndoors(res.planting, plant) ? ` — start seeds indoors ${fmtDate(sowIndoorsDate(plant, res.start))}` : '';
        const why = res.earlierThanShown ? ` (nothing fits after ${fmtDate(view)})` : res.laterWindow ? ' (later window)' : '';
        stroke.placed.push({ start: res.start, text: `${plant.name} goes in ${fmtDate(res.start)}${res.after ? ` after ${res.after.name}` : ''}${why}${seeds}` });
      }
      return res.bed;
    });
  };
  const erase = (at: Square, stroke: Stroke) => {
    updateBed((b) => {
      const { bed: next, removed } = clearSquare(b, site, at, dates);
      if (removed) stroke.removed.push(`${PLANT_BY_ID[removed.plantId]?.name ?? removed.plantId} (${fmtDate(plantingInterval(removed, site).start)})`);
      return next;
    });
  };
  /** Use the brush on a square the stroke hasn't been over yet. */
  const paint = (at: Square, stroke: Stroke, dragging: boolean) => {
    const key = `${at.col},${at.row}`;
    if (!brush || stroke.visited.has(key)) return;
    stroke.visited.add(key);
    if (brush.kind === 'erase') erase(at, stroke);
    else place(brush.plant, at, stroke, dragging);
  };
  /**
   * Say what a stroke did, once it's over (the message floats, so it never shifts the grid under the
   * pointer). The grid stays on its date: jumping to the new crop's would move where the next click starts.
   */
  const finish = (s: Stroke) => {
    if (brush?.kind === 'erase') {
      if (s.removed.length) say(`Removed ${s.removed.length > 2 ? `${s.removed.length} plantings` : s.removed.join(' and ')}`);
      else warn('Nothing planned there on or after the date shown');
      return;
    }
    if (brush?.kind !== 'plant') return;
    if (!s.placed.length) {
      if (s.refused) warn(s.refused);
      else if (s.busy) warn('Those squares are busy on this date — click one square to queue a crop after what’s there');
      return;
    }
    const first = s.placed.reduce((a, x) => (x.start < a ? x.start : a), s.placed[0].start);
    const many = s.placed.length > 1 || s.busy > 0;
    say(many ? `${brush.plant.name} planned in ${s.placed.length} square${s.placed.length > 1 ? 's' : ''} from ${fmtDate(first)}${s.busy ? ` · skipped ${s.busy} busy` : ''}` : s.placed[0].text, first);
  };

  const moveTo = (at: Square) => {
    const pl = bed.plantings.find((p) => p.id === moving);
    const plant = pl && PLANT_BY_ID[pl.plantId];
    if (!pl || !plant || (pl.col === at.col && pl.row === at.row)) return setMoving(null);
    const res = movePlanting(bed, site, pl.id, at);
    if (!res.ok) return warn(`Can’t move ${plant.name} to ${sqName(at.col, at.row)}: ${res.reason}`);
    updateBed(() => res.bed);
    setMoving(null);
    setSel({ ...at, plantingId: pl.id });
    setToast({ tone: 'good', text: `Moved ${plant.name} to square ${sqName(at.col, at.row)}` });
  };

  /** Plan the next sowing of the same crop. */
  const addSuccession = (pl: BedPlanting) => {
    const res = successionPlanting(bed, site, pl);
    if (!res.ok) return warn(res.reason);
    updateBed((b) => ({ ...b, plantings: [...b.plantings, res.planting] }));
    const { col, row } = res.planting;
    say(`Next ${PLANT_BY_ID[pl.plantId].name} ${pl.method === 'direct' ? 'sowing' : 'planting'} planned for ${fmtDate(res.start)} in square ${sqName(col, row)}`, res.start);
  };
  const addPlanting = (planting: BedPlanting, text: string) => {
    updateBed((b) => ({ ...b, plantings: [...b.plantings, planting] }));
    say(text, planting.plannedOn ? parseIso(planting.plannedOn) : undefined);
  };
  const removePlantings = (pls: BedPlanting[]) => {
    const [pl] = pls;
    const plant = PLANT_BY_ID[pl.plantId];
    const ids = new Set(pls.map((p) => p.id));
    const where = pls.length > 1 ? `${pls.length} ${(plant?.span ?? 1) > 1 ? 'spots' : 'squares'}` : sqName(pl.col, pl.row);
    removeWithUndo(`Removed ${plant?.name ?? pl.plantId} (${fmtDate(plantingInterval(pl, site).start)}) from ${where}`,
      withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => !ids.has(p.id)) })));
    if (sel?.plantingId && ids.has(sel.plantingId)) setSel(null);
  };
  /** Add another season's plan, redrawn for `season`, and show it. */
  const copyPlan = (plantings: BedPlanting[], to: number, text: string) => {
    updateBed((b) => ({ ...b, plantings: [...b.plantings, ...plantings] }));
    dates.pickSeason(to);
    setSel(null);
    setToast({ tone: 'good', undo: true, text });
  };
  /** The count badge on a square with several crops this season: show the next one due (round again from the first). */
  const showNextIn = (at: Square) => {
    const seq = squareSequence(bed, site, at.col, at.row, season);
    const i = Math.max(0, seq.findIndex((x) => x.iv.start > view));
    if (!seq[i]) return;
    const day = dates.showDay(seq[i].iv.start);
    setToast({ tone: 'good', text: `${sqName(at.col, at.row)} on ${fmtDate(day)}: ${seq[i].plant.name}, ${i + 1} of ${seq.length} there this season` });
  };

  return {
    bed, dates, probes, isMobile, sunAt,
    brush, pickBrush, brushHow, brushWindows, method, setMethod, paint, finish,
    moving, pickMoving, moveTo,
    sel, setSel,
    /** Open a square on the crop it holds, or the next one due. */
    openSquare: (at: Square) => setSel({ ...at, plantingId: plantingInSquare(bed, site, at, dates) }),
    openPlanting: (pl: BedPlanting) => {
      setSel({ col: pl.col, row: pl.row, plantingId: pl.id });
      const { start } = plantingInterval(pl, site);
      if (start > view) dates.setView(start);
    },
    closeSquare: () => {
      setSel(null);
      setMoving(null);
    },
    menu, setMenu, plantingAt: (at: Square) => plantingInSquare(bed, site, at, dates), nextAt: (at: Square) => nextInSquare(bed, site, at, dates),
    toast, setToast, say, warn,
    autoFill, setAutoFill: (on: boolean) => {
      if (on) pickBrush(null);
      setAutoFill(on);
    },
    pickerOpen, setPickerOpen,
    warnings: useMemo(() => bedWarnings(bed, site, sunAt, season), [bed, site, sunAt, season]),
    updateBed, addSuccession, addPlanting, removePlantings, copyPlan, showNextIn,
  };
}
