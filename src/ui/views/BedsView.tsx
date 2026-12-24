import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Bed, BedPlanting, Garden, JournalEntry, NutrientLevel, Site, SoilType } from '../../core/model/types.ts';
import { useGarden } from '../state/garden.tsx';
import { useSeasonLink } from '../state/useSeasonLink.ts';
import { PLANTS, PLANT_BY_ID, type PlantType } from '../../core/crops/plants.ts';
import { getPlantGuide } from '../../core/crops/plantguides.ts';
import { bedSummary, bedWarnings, plantCount, plantingsOutside, warningLines } from '../../core/planning/bed.ts';
import { germText, howOf, howOptions, HOW_LABEL, plantingGuide, plantingHow, seedlingWeeks, sowIndoorsDate, startsIndoors, weeksOld, type How } from '../../core/planning/seedstart.ts';
import { canMoveTo, plantingWindows, scheduleNear } from '../../core/planning/slots.ts';
import { copySeasonPlan, followOns, nextSuccession } from '../../core/planning/succession.ts';
import { occupancyAt, plantingInterval, seasonToShow, sowingOf, squareHistory, squareSequence, cellsOf } from '../../core/planning/occupancy.ts';
import { plantNow, seasonFor } from '../../core/planning/schedule.ts';
import { bedFillMix, compostNeeded, soilAdvice } from '../../core/crops/soil.ts';
import { sampleMap } from '../../core/sun/placement.ts';
import { bedToMap } from '../../core/site/bedgeo.ts';
import { SOILS } from '../../core/water/soilwater.ts';
import { stageAt } from '../../core/crops/stages.ts';
import { newBed } from '../../core/gardenfile/defaults.ts';
import { addDays, isoDate, uid, fmtDate, parseIso } from '../../core/shared/util.ts';
import { cleanPlantingNote, PLANTING_NOTE_MAX } from '../../core/model/plantingnote.ts';
import { useElementWidth, useMediaQuery } from '../hooks.ts';
import { useSoilProbes } from '../sensors.tsx';
import type { SoilProbe } from '../../core/water/soilprobes.ts';
import { ProbeBadge, SoilSensorField } from './SoilProbe.tsx';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { Click, click, isNarrow } from '../touch.ts';
import { EmptyState, HelpTip, PageHeader, SeasonPicker } from '../components/Page.tsx';
import { ActionMenu, BottomSheet, type ActionMenuEntry } from '../components/Overlay.tsx';
import { Icon } from '../components/Icon.tsx';
import { Meter } from '../components/Chart.tsx';
import { PlantIcon, PlantSvgIcon, usePlantCursor } from '../components/PlantIcon.tsx';
import { PlantGuideDisclosure } from '../components/PlantGuide.tsx';

// Loaded when Auto-fill is opened (8.1).
const AutofillDialog = lazy(() => import('./Autofill.tsx').then((m) => ({ default: m.AutofillDialog })));

type Brush = { kind: 'plant'; plant: PlantType } | { kind: 'erase' } | null;
type Sel = { kind: 'square'; col: number; row: number; plantingId?: string } | null;
type PaletteFilter = 'all' | 'now' | 'sun' | 'cool' | 'warm';
const FILTERS: { id: PaletteFilter; label: string; title: string }[] = [
  { id: 'all', label: 'All', title: 'Every crop' },
  { id: 'now', label: 'Plant now', title: 'In a sowing, seed-starting or planting window today' },
  { id: 'sun', label: 'Fits sun', title: 'Gets enough sun in this bed' },
  { id: 'cool', label: 'Cool', title: 'Cool-season crops' },
  { id: 'warm', label: 'Warm', title: 'Warm-season crops' },
];
type PlaceResult = { ok: true; start: Date; text: string } | { ok: false; reason: string } | { skipped: true };
/** One brush stroke: a click, or a mouse drag across squares — summarised in a single toast. */
type Stroke = { visited: Set<string>; placed: { start: Date; text: string }[]; skipped: number; failed: string | null; removed: string[] };
/** show: a date the grid can jump to; undo: offer to undo the change the toast reports. */
type Toast = { tone: 'good' | 'warning' | 'critical'; text: string; show?: Date; undo?: boolean };
/** The press-and-hold menu: the square pressed, the planting it's for, and where the square is on screen. */
type MenuAt = { col: number; row: number; plantingId: string; rect: { left: number; top: number; right: number; bottom: number }; el: HTMLElement | null };
/** A garden edit that applies `fn` to one bed — the very same garden object back when nothing changed. */
const withBed = (id: string, fn: (b: Bed) => Bed) => (g: Garden): Garden => {
  let changed = false;
  const beds = g.beds.map((b) => {
    if (b.id !== id) return b;
    const nb = fn(b);
    if (nb !== b) changed = true;
    return nb;
  });
  return changed ? { ...g, beds } : g;
};

const DAY = 86400000;
/** How long a press on a planted square takes to open its menu. */
const HOLD_MS = 480;
const sqName = (c: number, r: number) => `${String.fromCharCode(65 + c)}${r + 1}`;
const compass8 = (deg: number) => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(deg / 45) % 8];
const compassShort = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

export function BedsView() {
  const { garden, update, selectedBedId, setSelectedBedId, sun, openSiteStep, undo, removeWithUndo, toast: globalToast, urlSeason, pendingBrush, setPendingBrush, pendingPlanting, setPendingPlanting, todayDate: today } = useGarden();
  const site = garden.site;
  const bed = garden.beds.find((b) => b.id === selectedBedId) ?? garden.beds[0];
  // Numbered soil probes (#1, #2, …) from Home Assistant: the badges on squares and the Soil sensor picker.
  const { probes } = useSoilProbes();
  // Open each bed on the season that's in its ground now (fall crops in November), else the one being
  // planned — which is next year's as soon as that has a plan and this year's is empty.
  const seasonForBed = (b?: Bed) => {
    const cur = today.getFullYear();
    const cs = seasonFor(site, cur);
    const inRange = today >= addDays(cs.lastFrost, -70) && today <= addDays(cs.firstFrost, 45);
    const growing = !!b?.plantings.some((p) => p.season === cur && p.plantedOn && !p.removedOn);
    return inRange && growing ? cur : seasonToShow(site, today, b?.plantings ?? [], garden.beds.flatMap((x) => x.plantings));
  };
  const [season, setSeason] = useState(() => urlSeason ?? seasonForBed(bed));
  // A season picked by hand (or named by a link) stays put while moving between beds (planning next
  // year bed by bed); until then each bed opens on its own.
  const seasonPicked = useRef(urlSeason != null);
  // The season shown goes into the page address, and a link that names another season moves the view.
  useSeasonLink(season, (y) => {
    seasonPicked.current = true;
    setSeason(y);
  });
  useEffect(() => {
    if (!seasonPicked.current) setSeason(seasonForBed(bed));
  }, [bed?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = seasonFor(site, season);
  const rangeStart = addDays(s.lastFrost, -70);
  const rangeEnd = addDays(s.firstFrost, 45);
  const defaultView = () => (today >= rangeStart && today <= rangeEnd ? today : addDays(s.lastFrost, -56));
  const [view, setView] = useState<Date>(defaultView);
  // A new season starts the scrubber at its default date. Only an actual change: effects run again each
  // time the (kept-mounted) Beds page is shown, and the date you left it on should still be there.
  const viewSeason = useRef(season);
  /** A date asked for along with a season (a planting opened from Plan's timeline): used instead of the default once that season shows. */
  const pendingView = useRef<{ season: number; date: Date } | null>(null);
  const inRange = (d: Date) => (d < rangeStart ? rangeStart : d > rangeEnd ? rangeEnd : d);
  useEffect(() => {
    if (viewSeason.current === season) return;
    viewSeason.current = season;
    const asked = pendingView.current;
    pendingView.current = null;
    setView(asked?.season === season ? inRange(asked.date) : defaultView());
  }, [season]); // eslint-disable-line react-hooks/exhaustive-deps
  const [brush, setBrush] = useState<Brush>(null);
  useEffect(() => {
    if (!pendingBrush) return;
    const plant = PLANT_BY_ID[pendingBrush];
    if (plant) {
      setMoving(null);
      setBrush({ kind: 'plant', plant });
    }
    setPendingBrush(null);
  }, [pendingBrush, setPendingBrush]);
  // While a crop is picked, the mouse pointer over the grid is that crop's picture.
  const brushCursor = usePlantCursor(brush?.kind === 'plant' ? brush.plant.id : null);
  const [sel, setSel] = useState<Sel>(null);
  // A planting opened from elsewhere (a row of Plan's timeline): its bed is already selected; show its season,
  // the day it goes in, and its details.
  useEffect(() => {
    if (!pendingPlanting) return;
    const p = garden.beds.find((b) => b.id === pendingPlanting.bedId)?.plantings.find((x) => x.id === pendingPlanting.plantingId);
    setPendingPlanting(null);
    if (!p || !PLANT_BY_ID[p.plantId]) return;
    const d = plantingInterval(p, site).start;
    seasonPicked.current = true;
    pendingView.current = { season: p.season, date: d };
    setSeason(p.season);
    if (p.season === season) setView(inRange(d));
    setBrush(null);
    setMoving(null);
    setSel({ kind: 'square', col: p.col, row: p.row, plantingId: p.id });
  }, [pendingPlanting]); // eslint-disable-line react-hooks/exhaustive-deps
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState<'auto' | How>('auto');
  const [filter, setFilter] = useState<PaletteFilter>('all');
  const nowIds = useMemo(() => new Set(plantNow(site, today).map((x) => x.plant.id)), [site, today]);
  const stroke = useRef<Stroke | null>(null);
  /** A mouse/pen stroke already handled this press, so the click that follows it is ignored. */
  const strokeClick = useRef(false);
  const [showSun, setShowSun] = useState(true);
  /** A planting being moved: the next square clicked becomes its (top-left) square. */
  const [moving, setMoving] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.show ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);
  // The app-wide "Removed … · Undo" toast sits in the same spot; it takes over.
  useEffect(() => {
    if (globalToast) setToast(null);
  }, [globalToast]);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [autoFill, setAutoFill] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const isMobile = useMediaQuery('(max-width: 900px)');
  /** Cancels a press-and-hold in progress on the grid. */
  const hold = useRef<(() => void) | null>(null);
  /** The click that ends a press-and-hold is swallowed: the menu is already open. */
  const heldClick = useRef(false);
  useEffect(() => {
    setMoving(null);
    setMenu(null);
  }, [bed?.id, season]);
  useEffect(() => () => hold.current?.(), []);
  // Phone: the bed buttons are one swipeable row; bring the open bed's button into it.
  const bedTabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = bedTabs.current;
    const a = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!box || !a || box.scrollWidth <= box.clientWidth) return;
    if (a.offsetLeft < box.scrollLeft || a.offsetLeft + a.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = a.offsetLeft - 16;
  }, [bed?.id]);
  // Phone: the square's panel opens as a sheet over the lower half of the screen; keep the tapped square in view above it.
  useEffect(() => {
    if (!sel || !isNarrow()) return;
    const raf = requestAnimationFrame(() => {
      const sq = document.querySelector('.sfg .sq.selected');
      const sheet = document.querySelector('.side-col.sheet');
      if (!sq || !sheet) return;
      const r = sq.getBoundingClientRect();
      const top = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + 8;
      const bottom = sheet.getBoundingClientRect().top - 8;
      if (r.top >= top && r.bottom <= bottom) return;
      const target = r.height < bottom - top ? top + (bottom - top - r.height) / 2 : top;
      window.scrollBy({ top: r.top - target, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [sel?.col, sel?.row]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!brush && !moving) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setBrush(null);
      setMoving(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [brush, moving]);

  // Leaves the garden untouched (no undo step, no save) when the bed function returns the same bed.
  const updateBed = (fn: (b: Bed) => Bed) => bed && update(withBed(bed.id, fn));

  const sunAt = useMemo(() => {
    const m = sun.season;
    if (!m || !bed) return undefined;
    return (c: number, r: number) => sampleMap(m, 'sunHours', ...bedToMap(bed, c + 0.5, r + 0.5));
  }, [sun.season, bed]);

  if (!bed) {
    return (
      <div className="view">
        <PageHeader title="Beds" />
        <EmptyState icon="beds" title="Plan your first bed"
          actions={<>
            <button className="primary with-icon" onClick={() => openSiteStep('beds')}><Icon name="sun" size={16} /> Find a sunny spot on the map</button>
            <button onClick={() => { const b = newBed({ name: 'Bed 1', widthFt: 4, lengthFt: 8 }); update((g) => ({ ...g, beds: [b] })); setSelectedBedId(b.id); }}>Add a 4 × 8 ft bed</button>
          </>}>
          <p>Each bed is a square-foot grid. Pick a crop, {click} the squares it should fill, and Jardin schedules sowing, transplanting and harvest from your frost dates and the bed’s sun.</p>
          <p className="small">Placing the bed on the map first means Jardin knows how many hours of sun it gets and can warn you when a crop needs more.</p>
        </EmptyState>
      </div>
    );
  }

  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  const occ = occupancyAt(bed, site, view);
  const seasonPlantings = bed.plantings.filter((p) => p.season === season && PLANT_BY_ID[p.plantId]);
  const warnings = bedWarnings(bed, site, sunAt, season);
  const summary = bedSummary(bed, site, season, view);

  const nextIn = (c: number, r: number) =>
    seasonPlantings
      .filter((p) => cellsOf(p).some(([cc, rr]) => cc === c && rr === r))
      .map((p) => ({ p, iv: plantingInterval(p, site) }))
      .filter((x) => x.iv.start > view)
      .sort((a, b) => a.iv.start.getTime() - b.iv.start.getTime())[0];
  const countIn = (c: number, r: number) => seasonPlantings.filter((p) => cellsOf(p).some(([cc, rr]) => cc === c && rr === r)).length;
  // Any square with a succession this season? Then the key explains the little count badge.
  const hasMulti = seasonPlantings.some((p) => cellsOf(p).some(([c, r]) => countIn(c, r) > 1));
  /** The count badge on a square with several crops this season: show the next one due there (round again from the first). */
  const showNextIn = (c: number, r: number) => {
    const seq = squareSequence(bed, site, c, r, season);
    const i = seq.findIndex((x) => x.iv.start > view);
    const nxt = seq[i < 0 ? 0 : i];
    if (!nxt) return;
    const d = nxt.iv.start < rangeStart ? rangeStart : nxt.iv.start > rangeEnd ? rangeEnd : nxt.iv.start;
    setView(d);
    setToast({ tone: 'good', text: `${sqName(c, r)} on ${fmtDate(d)}: ${nxt.plant.name}, ${(i < 0 ? 0 : i) + 1} of ${seq.length} there this season` });
  };

  /**
   * Plan `plant` in square (c, r) against the latest bed state (so several squares in one drag see each
   * other). While `continuing` a drag, busy squares are skipped instead of queued after their crop.
   */
  // New plantings never go in before today — except in a season that's over, where they record what grew.
  const notBefore = today <= rangeEnd ? today : undefined;
  const brushHow = brush?.kind === 'plant' ? plantingHow(brush.plant, method === 'auto' ? undefined : method) : null;
  // Overlapping windows (e.g. transplant and direct sowing) shown as one.
  const brushWindows = (brush?.kind === 'plant' && brushHow ? plantingWindows(brush.plant, brushHow.method, s) : []).reduce<[Date, Date, Date][]>((acc, wnd) => {
    const last = acc[acc.length - 1];
    if (last && wnd[0] <= last[1]) last[1] = wnd[1] > last[1] ? wnd[1] : last[1];
    else acc.push([wnd[0], wnd[1], wnd[2]]);
    return acc;
  }, []);

  const place = (plant: PlantType, c: number, r: number, continuing: boolean): PlaceResult => {
    const how = plantingHow(plant, method === 'auto' ? undefined : method);
    let out: PlaceResult = { skipped: true };
    updateBed((b) => {
      if (continuing) {
        const now = occupancyAt(b, site, view);
        for (let dr = 0; dr < plant.span; dr++)
          for (let dc = 0; dc < plant.span; dc++) if (c + dc < w && r + dr < h && now[(r + dr) * w + c + dc]) return b;
      }
      // The first free slot in the crop's windows from the date shown; earlier in the season if nothing fits after it.
      const res = scheduleNear(b, site, plant, how.method, c, r, season, view, notBefore);
      if (!res.ok) {
        out = res;
        return b;
      }
      const pl: BedPlanting = { id: uid('pl'), plantId: plant.id, col: c, row: r, ...how, season, plannedOn: isoDate(res.start) };
      const before = squareHistory(b, site, c, r).filter((x) => x.iv.end <= res.start && x.pl.season === season).pop();
      const seeds = startsIndoors(pl, plant) ? ` — start seeds indoors ${fmtDate(sowIndoorsDate(plant, res.start))}` : '';
      const why = res.earlierThanShown ? ` (nothing fits after ${fmtDate(view)})` : res.window > 0 ? ' (later window)' : '';
      out = { ok: true, start: res.start, text: `${plant.name} goes in ${fmtDate(res.start)}${before ? ` after ${before.plant.name}` : ''}${why}${seeds}` };
      return { ...b, plantings: [...b.plantings, pl] };
    });
    return out;
  };

  /** Remove what's in the square on the date shown, else the next crop due there. Returns what was removed. */
  const erase = (c: number, r: number) => {
    let removed: string | null = null;
    updateBed((b) => {
      const id = occupancyAt(b, site, view)[r * w + c] ??
        b.plantings
          .filter((p) => p.season === season && PLANT_BY_ID[p.plantId] && cellsOf(p).some(([cc, rr]) => cc === c && rr === r))
          .map((p) => ({ p, iv: plantingInterval(p, site) }))
          .filter((x) => x.iv.start > view)
          .sort((a, b2) => a.iv.start.getTime() - b2.iv.start.getTime())[0]?.p.id;
      const gone = id && b.plantings.find((p) => p.id === id);
      if (!gone) return b;
      removed = `${PLANT_BY_ID[gone.plantId]?.name ?? gone.plantId} (${fmtDate(plantingInterval(gone, site).start)})`;
      return { ...b, plantings: b.plantings.filter((p) => p.id !== id) };
    });
    return removed;
  };

  const strokeCell = (c: number, r: number, continuing: boolean) => {
    const s = stroke.current;
    if (!s || !brush) return;
    const key = `${c},${r}`;
    if (s.visited.has(key)) return;
    s.visited.add(key);
    if (brush.kind === 'erase') {
      const gone = erase(c, r);
      if (gone) s.removed.push(gone);
      return;
    }
    const res = place(brush.plant, c, r, continuing);
    if ('skipped' in res) s.skipped++;
    else if (!res.ok) s.failed = res.reason;
    else s.placed.push({ start: res.start, text: res.text });
  };
  const endStroke = () => {
    const s = stroke.current;
    stroke.current = null;
    if (!s) return;
    if (brush?.kind === 'erase') {
      if (s.removed.length) setToast({ tone: 'good', undo: true, text: `Removed ${s.removed.length > 2 ? `${s.removed.length} plantings` : s.removed.join(' and ')}` });
      else setToast({ tone: 'warning', text: 'Nothing planned there on or after the date shown' });
      return;
    }
    if (brush?.kind !== 'plant') return;
    if (!s.placed.length) {
      if (s.failed) setToast({ tone: 'warning', text: s.failed });
      else if (s.skipped) setToast({ tone: 'warning', text: 'Those squares are busy on this date — click one square to queue a crop after what’s there' });
      return;
    }
    const first = s.placed.reduce((a, x) => (x.start < a ? x.start : a), s.placed[0].start);
    // Toast only once the stroke is over (it floats, so it never shifts the grid under the pointer). The grid
    // stays on its date — jumping to the new crop's date moved the starting point for the next click too.
    const show = isoDate(first) !== isoDate(view) ? first : undefined;
    if (s.placed.length > 1 || s.skipped)
      setToast({ tone: 'good', show, undo: true, text: `${brush.plant.name} planned in ${s.placed.length} square${s.placed.length > 1 ? 's' : ''} from ${fmtDate(first)}${s.skipped ? ` · skipped ${s.skipped} busy` : ''}` });
    else setToast({ tone: 'good', show, undo: true, text: s.placed[0].text });
  };
  const paintOne = (c: number, r: number) => {
    stroke.current = { visited: new Set(), placed: [], skipped: 0, failed: null, removed: [] };
    strokeCell(c, r, false);
    endStroke();
  };

  const moveTo = (c: number, r: number) => {
    const pl = bed.plantings.find((p) => p.id === moving);
    const plant = pl && PLANT_BY_ID[pl.plantId];
    if (!pl || !plant) return setMoving(null);
    if (pl.col === c && pl.row === r) return setMoving(null);
    const ok = canMoveTo(bed, site, pl, c, r);
    if (!ok.ok) return setToast({ tone: 'warning', text: `Can’t move ${plant.name} to ${String.fromCharCode(65 + c)}${r + 1}: ${ok.reason}` });
    updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (p.id === pl.id ? { ...p, col: c, row: r } : p)) }));
    setMoving(null);
    setSel({ kind: 'square', col: c, row: r, plantingId: pl.id });
    setToast({ tone: 'good', text: `Moved ${plant.name} to square ${String.fromCharCode(65 + c)}${r + 1}` });
  };
  /** The square under a screen point (the right quarter of a merged tile). */
  const cellAt = (x: number, y: number) => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-c]');
    if (!el) return null;
    const cw = Number(el.dataset.cw ?? 1);
    const rh = Number(el.dataset.rh ?? 1);
    const b = el.getBoundingClientRect();
    const part = (v: number, lo: number, len: number, k: number) => Math.min(k - 1, Math.max(0, Math.floor(((v - lo) / len) * k)));
    return { c: Number(el.dataset.c) + part(x, b.left, b.width, cw), r: Number(el.dataset.r) + part(y, b.top, b.height, rh) };
  };
  // Mouse and pen paint across squares while the button is held. Touch keeps one tap = one square,
  // so a finger on the grid still scrolls the page.
  /** What a press on (c, r) is about: the crop in the ground on the date shown, else the next one due. */
  const plantingAt = (c: number, r: number) => occ[r * w + c] ?? nextIn(c, r)?.p.id;
  const openMenu = (c: number, r: number, id: string, el: HTMLElement | null) => {
    const b = el?.getBoundingClientRect();
    setMenu({ col: c, row: r, plantingId: id, el, rect: b ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : { left: 16, top: 120, right: 16, bottom: 120 } });
  };
  // Press and hold a planted square for its menu. Moving more than a few pixels (scrolling the page,
  // painting a drag) or lifting early cancels it, and the press is an ordinary click.
  const startHold = (e: ReactPointerEvent) => {
    const cell = cellAt(e.clientX, e.clientY);
    const id = cell && plantingAt(cell.c, cell.r);
    if (!cell || !id) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
    const x0 = e.clientX;
    const y0 = e.clientY;
    el?.classList.add('holding');
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) cancel();
    };
    const cancel = () => {
      window.clearTimeout(timer);
      el?.classList.remove('holding');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', cancel);
      window.removeEventListener('pointercancel', cancel);
      hold.current = null;
    };
    const timer = window.setTimeout(() => {
      cancel();
      heldClick.current = true;
      navigator.vibrate?.(10);
      openMenu(cell.c, cell.r, id, el);
    }, HOLD_MS);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', cancel);
    window.addEventListener('pointercancel', cancel);
    hold.current = cancel;
  };
  // Right-click, a long press the browser reports itself (Android), or the keyboard's menu key / Shift+F10.
  const onGridContextMenu = (e: ReactMouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
    if (!el) return;
    const cell = (e.clientX || e.clientY ? cellAt(e.clientX, e.clientY) : null) ?? { c: Number(el.dataset.c), r: Number(el.dataset.r) };
    const id = plantingAt(cell.c, cell.r);
    if (!id) return;
    e.preventDefault();
    hold.current?.();
    if (menu?.plantingId === id && menu.col === cell.c && menu.row === cell.r) return;
    openMenu(cell.c, cell.r, id, el);
  };
  const closeMenu = (refocus = false) => {
    if (refocus) menu?.el?.focus();
    setMenu(null);
  };
  const done = (text: string, show?: Date) => setToast({ tone: 'good', undo: true, text, show: show && isoDate(show) !== isoDate(view) ? show : undefined });
  const menuAct: MenuActions = {
    change: (ids, fn, text) => {
      updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (ids.includes(p.id) ? fn(p) : p)) }));
      if (!text) return;
      done(text);
      closeMenu(true);
    },
    move: (pl) => {
      setBrush(null);
      setMoving(pl.id);
      closeMenu(true);
    },
    more: (plant) => {
      setMoving(null);
      setBrush({ kind: 'plant', plant });
      closeMenu(true);
    },
    succession: (pl) => {
      closeMenu(true);
      const res = successionOf(bed, site, pl);
      if (!res.ok) return setToast({ tone: 'warning', text: res.reason });
      updateBed((b) => ({ ...b, plantings: [...b.plantings, res.np] }));
      done(res.text, res.start);
    },
    plan: (np, text) => {
      closeMenu(true);
      updateBed((b) => ({ ...b, plantings: [...b.plantings, np] }));
      done(text, np.plannedOn ? parseIso(np.plannedOn) : undefined);
    },
    details: (pl) => {
      const at = menu;
      closeMenu();
      setSel({ kind: 'square', col: at?.col ?? pl.col, row: at?.row ?? pl.row, plantingId: pl.id });
    },
    remove: (pls) => {
      const pl = pls[0];
      const ids = new Set(pls.map((p) => p.id));
      const name = PLANT_BY_ID[pl.plantId]?.name ?? pl.plantId;
      const start = plantingInterval(pl, site).start;
      closeMenu(true);
      removeWithUndo(`Removed ${name} (${fmtDate(start)}) from ${pls.length > 1 ? `${pls.length} ${(PLANT_BY_ID[pl.plantId]?.span ?? 1) > 1 ? 'spots' : 'squares'}` : sqName(pl.col, pl.row)}`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => !ids.has(p.id)) })));
      if (sel?.plantingId && ids.has(sel.plantingId)) setSel(null);
    },
  };
  /** Add another season's plan, redrawn for `to` (see BedPanel), and show it. */
  const copyPlan = (plantings: BedPlanting[], to: number, text: string) => {
    updateBed((b) => ({ ...b, plantings: [...b.plantings, ...plantings] }));
    seasonPicked.current = true;
    setSeason(to);
    setSel(null);
    setToast({ tone: 'good', undo: true, text });
  };

  const onGridPointerDown = (e: ReactPointerEvent) => {
    strokeClick.current = false;
    heldClick.current = false;
    hold.current?.();
    // A held mouse button paints with a brush, so with one picked, right-click opens the menu instead.
    if (e.button === 0 && !moving && (!brush || e.pointerType === 'touch')) startHold(e);
    if (!brush || e.pointerType === 'touch' || e.button > 0) return;
    const cell = cellAt(e.clientX, e.clientY);
    if (!cell) return;
    e.preventDefault();
    strokeClick.current = true;
    stroke.current = { visited: new Set(), placed: [], skipped: 0, failed: null, removed: [] };
    strokeCell(cell.c, cell.r, false);
    const move = (ev: PointerEvent) => {
      const at = cellAt(ev.clientX, ev.clientY);
      if (at) strokeCell(at.c, at.r, true);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      endStroke();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const clickCell = (c: number, r: number, viaKeyboard = false) => {
    if (heldClick.current && !viaKeyboard) {
      heldClick.current = false;
      return;
    }
    if (moving) return moveTo(c, r);
    if (brush) {
      // Already painted on pointer-down (mouse/pen); taps and the keyboard paint one square here.
      if (!viaKeyboard && strokeClick.current) {
        strokeClick.current = false;
        return;
      }
      return paintOne(c, r);
    }
    const id = occ[r * w + c];
    setSel({ kind: 'square', col: c, row: r, plantingId: id ?? nextIn(c, r)?.p.id });
  };

  /** Arrow-key focus movement across the square-foot grid (7.5). */
  const onGridKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('.sq[data-c]');
    if (!el) return;
    const c = Number(el.dataset.c);
    const r = Number(el.dataset.r);
    const cw = Number(el.dataset.cw ?? 1);
    const rh = Number(el.dataset.rh ?? 1);
    let tc = c;
    let tr = r;
    if (e.key === 'ArrowRight') tc = Math.min(w - 1, c + cw);
    else if (e.key === 'ArrowLeft') tc = Math.max(0, c - 1);
    else if (e.key === 'ArrowDown') tr = Math.min(h - 1, r + rh);
    else if (e.key === 'ArrowUp') tr = Math.max(0, r - 1);
    else if (e.key === 'Home') { tc = 0; if (e.ctrlKey) tr = 0; }
    else if (e.key === 'End') { tc = w - 1; if (e.ctrlKey) tr = h - 1; }
    else return;
    e.preventDefault();
    const cells = e.currentTarget.querySelectorAll<HTMLElement>('.sq[data-c]');
    for (const sq of cells) {
      const sc = Number(sq.dataset.c);
      const sr = Number(sq.dataset.r);
      const scw = Number(sq.dataset.cw ?? 1);
      const srh = Number(sq.dataset.rh ?? 1);
      if (tc >= sc && tc < sc + scw && tr >= sr && tr < sr + srh) {
        sq.focus();
        break;
      }
    }
  };

  const bedSun = bed.analysis?.sunHours;
  const q = query.toLowerCase();
  const filtered = PLANTS.filter((p) => {
    if (!q) return true;
    const g = getPlantGuide(p.id);
    return p.name.toLowerCase().includes(q)
      || p.family.toLowerCase().includes(q)
      || !!g?.botanical.toLowerCase().includes(q)
      || !!g?.familyCommon.toLowerCase().includes(q);
  }).filter((p) =>
    filter === 'now' ? nowIds.has(p.id) : filter === 'sun' ? bedSun == null || bedSun >= p.minSunHours : filter === 'cool' || filter === 'warm' ? p.season === filter : true,
  );
  // Shade inside the bed, relative to its sunniest square (a uniformly sunny bed shows plain soil).
  const sunGrid: (number | undefined)[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) sunGrid.push(sunAt?.(c, r));
  const known = sunGrid.filter((v): v is number => v != null);
  const sunMax = known.length ? Math.max(...known) : 0;
  const shadeVaries = known.length > 0 && sunMax - Math.min(...known) >= 1;
  const shadeOn = showSun && shadeVaries;
  // A crop that takes several squares (squash, melons…) draws as one tile over all of them, as long as
  // nothing else shows in any of those squares on this date; otherwise each square draws on its own.
  const nextGrid = occ.map((id, i) => (id ? undefined : nextIn(i % w, Math.floor(i / w))));
  const tileSize = new Map<number, [cols: number, rows: number]>(); // keyed by the tile's top-left square
  const covered = new Set<number>();
  for (const p of bed.plantings) {
    const span = PLANT_BY_ID[p.plantId]?.span ?? 1;
    if (span < 2 || p.col >= w || p.row >= h) continue;
    const cells = cellsOf(p).filter(([c, r]) => c < w && r < h).map(([c, r]) => r * w + c);
    const showsHere = cells.every((i) => occ[i] === p.id) || cells.every((i) => nextGrid[i]?.p.id === p.id);
    if (cells.length < 2 || !showsHere) continue;
    tileSize.set(cells[0], [Math.min(span, w - p.col), Math.min(span, h - p.row)]);
    for (const i of cells.slice(1)) covered.add(i);
  }

  const addBed = () => {
    const b = newBed({ name: `Bed ${garden.beds.length + 1}`, x: 2, y: 2 });
    update((g) => ({ ...g, beds: [...g.beds, b] }));
    setSelectedBedId(b.id);
  };
  const headerMenuItems: ActionMenuEntry[] = [
    { id: 'autofill', label: 'Auto-fill bed…', onSelect: () => { setBrush(null); setMoving(null); setAutoFill(true); } },
    { id: 'sunmap', label: 'View on sun map', onSelect: () => openSiteStep('beds') },
    { kind: 'divider', id: 'div-bed' },
    { id: 'newbed', label: '+ New bed', onSelect: addBed },
  ];

  const paletteControls = (
    <>
      <div className="palette-top">
        <input type="search" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search plants" />
        <label className="start-pill small" title="How to start new plantings">
          <span className="muted">Start:</span>
          <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} aria-label="Start new plantings">
            <option value="auto">Auto</option>
            {(['direct', 'indoors', 'bought'] as const).map((h) => <option key={h} value={h}>{HOW_LABEL[h]}</option>)}
          </select>
        </label>
      </div>
      <div className="chips palette-filters" role="group" aria-label="Filter plants">
        {FILTERS.map((f) => (
          <button key={f.id} className={`chip ${filter === f.id ? 'active' : ''}`} aria-pressed={filter === f.id} title={f.title} onClick={() => setFilter(f.id)}>{f.label}</button>
        ))}
        {!isMobile && (
          <button
            type="button"
            className={`chip erase-chip ${brush?.kind === 'erase' ? 'active' : ''}`}
            aria-pressed={brush?.kind === 'erase'}
            onClick={() => { setMoving(null); setBrush(brush?.kind === 'erase' ? null : { kind: 'erase' }); }}
          >
            ⌫ Eraser
          </button>
        )}
      </div>
      <div className={isMobile ? 'picker-list hairline-list' : 'palette-list'}>
        {!filtered.length && <p className="muted small">{filter === 'now' ? 'Nothing is in its planting window today.' : 'No plants match.'}</p>}
        {filtered.map((p) => {
          const fits = bedSun == null || bedSun >= p.minSunHours;
          const active = brush?.kind === 'plant' && brush.plant.id === p.id;
          return (
            <button
              key={p.id}
              className={`palette-item ${active ? 'active' : ''}`}
              aria-pressed={active}
              onClick={() => {
                setMoving(null);
                setSel(null);
                setBrush(active ? null : { kind: 'plant', plant: p });
                if (isMobile) setPickerOpen(false);
              }}
              title={p.notes}
            >
              <PlantIcon className="pi-icon" id={p.id} />
              <span className="grow">
                <span className="pi-name">{p.name}</span>
                <span className="muted small block">{p.span > 1 ? `${p.span}×${p.span} sq` : `${p.perSquare}/sq`} · {p.minSunHours}h+ sun · {p.daysToMaturity}d</span>
              </span>
              {!fits && <span className="status-dot critical" title="This bed gets less sun than this plant needs">!</span>}
            </button>
          );
        })}
      </div>
    </>
  );

  const selPlanting = sel?.plantingId ? bed.plantings.find((p) => p.id === sel.plantingId) : undefined;
  const selPlant = selPlanting ? PLANT_BY_ID[selPlanting.plantId] : undefined;
  const selTitle = sel ? `Square ${sqName(sel.col, sel.row)}${selPlant ? ` · ${selPlant.name}` : ' · Empty'}` : '';
  const movingPlanting = moving ? bed.plantings.find((p) => p.id === moving) : undefined;
  const movingPlant = movingPlanting ? PLANT_BY_ID[movingPlanting.plantId] : undefined;

  return (
    <div className="view beds-view">
      <PageHeader
        title="Beds"
        sub={!isMobile ? (
          <>
            {bed.widthFt} × {bed.lengthFt} ft{bedSun != null ? <> · <b>{bedSun.toFixed(1)} h</b> sun/day</> : ' · place on Site & sun for sun hours'}
            {' · '}
            <button className="link small" onClick={() => openSiteStep('beds')}>View on sun map</button>
          </>
        ) : undefined}
        actions={isMobile ? (
          <>
            <SeasonPicker year={season} onChange={(y) => { seasonPicked.current = true; setSeason(y); setSel(null); }} label="" />
            <ActionMenu label="Bed actions" items={headerMenuItems} />
          </>
        ) : (
          <>
            <button className="small with-icon" onClick={() => { setBrush(null); setMoving(null); setAutoFill(true); }} title="Pick vegetables and let Jardin (with Claude, when linked) work out how many and where"><Icon name="sparkle" size={15} /> Auto-fill</button>
            <SeasonPicker year={season} onChange={(y) => { seasonPicked.current = true; setSeason(y); setSel(null); }} />
          </>
        )}
      />

      <div className="bed-tabs-row">
        <div className="bed-tabs" role="tablist" aria-label="Beds" ref={bedTabs}>
          {garden.beds.map((b) => (
            <button key={b.id} role="tab" aria-selected={b.id === bed.id} className={b.id === bed.id ? 'active' : ''} onClick={() => { setSelectedBedId(b.id); setSel(null); }}>
              <span>{b.name}</span> <span className="muted small tabular">{b.widthFt}×{b.lengthFt}</span>
            </button>
          ))}
          {!isMobile && (
            <button className="add-bed with-icon" onClick={addBed}><Icon name="plus" size={15} /> Bed</button>
          )}
        </div>
        {isMobile && bedSun != null && (
          <span className="bed-sun-meta muted small tabular">{bedSun.toFixed(1)}h sun</span>
        )}
      </div>

      <div className="beds-layout">
        {!isMobile && (
          <aside className="palette">
            <h3 className="palette-title">Plants</h3>
            {paletteControls}
          </aside>
        )}

        <div className="bed-main">
          <DateScrubber
            bedName={bed.name} season={season} view={view} setView={setView} today={today}
            rangeStart={rangeStart} rangeEnd={rangeEnd} lastFrost={s.lastFrost} firstFrost={s.firstFrost}
            windows={brush?.kind === 'plant' ? { name: brush.plant.name, list: brushWindows } : undefined}
            compact={isMobile}
            extra={shadeVaries && <label className="row gap small"><input type="checkbox" checked={showSun} onChange={(e) => setShowSun(e.target.checked)} /> Show shade</label>}
          />
          {toast && (
            <div className="toast" role="status">
              <Status tone={toast.tone}>{toast.text}</Status>
              {toast.show && <button className="small" onClick={() => { setView(toast.show!); setToast(null); }}>Show {fmtDate(toast.show)}</button>}
              {toast.undo && <button className="small" onClick={() => { undo(); setToast(null); }}><Icon name="undo" size={14} /> Undo</button>}
            </div>
          )}

          {!isMobile && (
            <div className={`grid-hint small ${brush || moving ? 'active' : ''}`} role="status">
              {moving ? (
                <>
                  <span className="grow grid-hint-text"><b>Move {movingPlant?.name ?? 'planting'}</b> — {click} its new square{movingPlant && movingPlant.span > 1 ? ' (top-left)' : ''}; dates stay the same.</span>
                  <button className="small" onClick={() => setMoving(null)}>Cancel</button>
                </>
              ) : brush?.kind === 'plant' ? (
                <>
                  <PlantIcon id={brush.plant.id} />
                  <span className="grow grid-hint-text">
                    <b>{Click} squares for {brush.plant.name}</b>{' '}
                    <span className="muted">
                      · {brushWindows.length ? brushWindows.map(([a, b]) => `${fmtDate(a)}–${fmtDate(b)}`).join(' or ') : 'no window for your frost dates'}
                    </span>
                  </span>
                  <HelpTip label={`Planting ${brush.plant.name}`}>
                    <p style={{ margin: '0 0 6px' }}>
                      <b>{brush.plant.name}</b> ({brush.plant.span > 1 ? `${brush.plant.span}×${brush.plant.span} squares` : `${brush.plant.perSquare} per square`} · {brush.plant.minSunHours}h+ sun · {brush.plant.daysToMaturity} days)
                    </p>
                    <p style={{ margin: 0 }}>
                      {brushWindows.length
                        ? <>It goes in on the first free day of its {brushHow?.method === 'direct' ? 'sowing' : 'planting'} window — {brushWindows.map(([a, b]) => `${fmtDate(a)} – ${fmtDate(b)}`).join(' or ')} — from the date shown{view < today ? ' (or today)' : ''}. </>
                        : <>No planting window for it with your frost dates. </>}
                      Drag to fill several; a busy square you click is queued after its crop.
                    </p>
                    <PlantGuideDisclosure plant={brush.plant} hideSun />
                  </HelpTip>
                  <button className="small" onClick={() => setBrush(null)}>Done</button>
                </>
              ) : brush?.kind === 'erase' ? (
                <>
                  <span className="grow grid-hint-text"><b>Eraser</b> — click or drag across squares to remove what’s there on or after this date.</span>
                  <button className="small" onClick={() => setBrush(null)}>Done</button>
                </>
              ) : (
                <>
                  <span className="grow muted grid-hint-text">Pick a plant to place it · click a square for details · right-click for quick actions</span>
                  <HelpTip label="How the bed grid works">
                    <p style={{ margin: 0 }}>
                      Pick a plant, then click squares to plan it (or drag across several). Click a planted square to see its dates and change them — or <b>right-click</b> it for quick actions.
                    </p>
                  </HelpTip>
                </>
              )}
            </div>
          )}

          <div className={`sfg ${brush ? 'painting' : ''} ${moving ? 'moving' : ''}`} style={{ gridTemplateColumns: `16px repeat(${w}, minmax(var(--sq-min, 44px), var(--sq-max, 72px)))`, ...(brushCursor ? ({ '--brush-cursor': brushCursor } as CSSProperties) : {}) }} role="grid" aria-label={`${bed.name} square-foot grid`} aria-describedby="sfg-hold-help" onPointerDown={onGridPointerDown} onContextMenu={onGridContextMenu} onKeyDown={onGridKeyDown}>
            <span className="sfg-axis corner" aria-hidden="true" style={{ gridColumn: 1, gridRow: 1 }} />
            {Array.from({ length: w }, (_, c) => (
              <span key={`col-${c}`} className="sfg-axis col" aria-hidden="true" style={{ gridColumn: c + 2, gridRow: 1 }}>{String.fromCharCode(65 + c)}</span>
            ))}
            {Array.from({ length: h }, (_, r) => (
              <span key={`row-${r}`} className="sfg-axis row" aria-hidden="true" style={{ gridColumn: 1, gridRow: r + 2 }}>{r + 1}</span>
            ))}
            {occ.map((id, i) => {
                if (covered.has(i)) return null;
                const c = i % w;
                const r = Math.floor(i / w);
                const [cw, rh] = tileSize.get(i) ?? [1, 1];
                const merged = cw * rh > 1;
                const area: number[] = [];
                for (let dr = 0; dr < rh; dr++) for (let dc = 0; dc < cw; dc++) area.push((r + dr) * w + c + dc);
                const pl = id ? bed.plantings.find((p) => p.id === id) : undefined;
                const plant = pl ? PLANT_BY_ID[pl.plantId] : undefined;
                const isAnchor = pl && pl.col === c && pl.row === r;
                const nxt = !pl ? nextGrid[i] : undefined;
                const suns = area.map((j) => sunGrid[j]).filter((v): v is number => v != null);
                const sunH = suns.length ? suns.reduce((a, b) => a + b, 0) / suns.length : undefined;
                const deficit = sunH != null ? sunMax - sunH : 0;
                const warn = pl && warnings.some((x) => x.plantingId === pl.id && x.level !== 'info');
                const st = pl && plant ? stageAt(plant, pl.plantedOn, pl.method, view) : null;
                const counts = area.map((j) => countIn(j % w, Math.floor(j / w)));
                const n = Math.max(...counts);
                const busiest = area[counts.indexOf(n)];
                const seqText = n > 1 ? squareSequence(bed, site, busiest % w, Math.floor(busiest / w), season).map((x) => `${x.plant.name} ${fmtDate(x.iv.start)} – ${fmtDate(x.iv.end)}`).join(' → ') : '';
                const isSel = !!sel && sel.col >= c && sel.col < c + cw && sel.row >= r && sel.row < r + rh;
                const menuHere = !!menu && menu.col >= c && menu.col < c + cw && menu.row >= r && menu.row < r + rh;
                const part = (v: number, lo: number, len: number, k: number) => Math.min(k - 1, Math.max(0, Math.floor(((v - lo) / len) * k)));
                return (
                  <button
                    key={`${c}-${r}`}
                    role="gridcell"
                    aria-colspan={merged ? cw : undefined}
                    aria-rowspan={merged ? rh : undefined}
                    className={`sq ${merged ? 'merged' : ''} ${pl ? 'filled' : ''} ${isSel ? 'selected' : ''} ${pl && !isAnchor ? 'cont' : ''} ${pl && !pl.plantedOn ? 'is-planned' : ''} ${moving && pl?.id === moving ? 'is-moving' : ''} ${menuHere ? 'menu-open' : ''}`}
                    aria-haspopup={pl || nxt ? 'dialog' : undefined}
                    aria-expanded={menuHere || undefined}
                    style={{
                      gridColumn: `${c + 2} / span ${cw}`,
                      gridRow: `${r + 2} / span ${rh}`,
                      ...(merged ? { aspectRatio: `${cw} / ${rh}` } : {}),
                      ...(shadeOn && deficit >= 0.5 ? { ['--shade' as string]: Math.min(0.55, 0.12 + deficit * 0.07).toFixed(2) } : {}),
                    }}
                    data-c={c} data-r={r} data-cw={cw} data-rh={rh}
                    onClick={(e) => {
                      const kb = e.detail === 0;
                      if (!merged || kb) return clickCell(c, r, kb);
                      const b = e.currentTarget.getBoundingClientRect();
                      clickCell(c + part(e.clientX, b.left, b.width, cw), r + part(e.clientY, b.top, b.height, rh));
                    }}
                    title={`${sqName(c, r)}: ${plant ? plant.name + (pl!.plantedOn ? ' (planted ' + fmtDate(pl!.plantedOn) + ')' : ' (planned)') : nxt ? 'Next: ' + (PLANT_BY_ID[nxt.p.plantId]?.name ?? nxt.p.plantId) + ' ' + fmtDate(nxt.iv.start) : 'Empty'}${sunH != null ? ' · ' + sunH.toFixed(1) + ' h sun' : ''}${seqText ? `\nThis season: ${seqText}` : ''}${pl?.note ? `\nNote: ${pl.note.length > 140 ? pl.note.slice(0, 139) + '…' : pl.note}` : ''}`}
                  >
                    {plant && isAnchor && (
                      <>
                        <PlantIcon className="sq-icon" id={plant.id} />
                        <span className="sq-count tabular">{plantCount(pl!, plant) > 1 ? `×${plantCount(pl!, plant)}` : ''}</span>
                        {st && st.stage !== 'planned' && <span className="sq-stage" style={{ width: `${Math.min(100, st.frac * 100)}%` }} />}
                      </>
                    )}
                    {pl && isAnchor && pl.soilSensorEntity && <ProbeBadge garden={garden} entity={pl.soilSensorEntity} probes={probes} />}
                    {plant && !isAnchor && <PlantIcon className="sq-icon faint" id={plant.id} />}
                    {!plant && nxt && (
                      <span className="sq-next">
                        <PlantIcon id={nxt.p.plantId} />
                        <span className="tabular">{fmtDate(nxt.iv.start, { month: 'numeric', day: 'numeric' })}</span>
                      </span>
                    )}
                    {n > 1 && (
                      <span className="sq-multi" title={`${n} crops here this season: ${seqText}${brush || moving ? '' : `\n${Click} to show the next one`}`}
                        onClick={(e) => {
                          if (brush || moving) return;
                          e.stopPropagation();
                          heldClick.current = false;
                          showNextIn(busiest % w, Math.floor(busiest / w));
                        }}>{n}</span>
                    )}
                    {warn && isAnchor && <span className="sq-warn" aria-label="Has warnings">!</span>}
                    {(pl ? isAnchor && pl.note : nxt?.p.note) && <span className="sq-note" role="img" aria-label="Has a note" />}
                    {!plant && !nxt && shadeOn && deficit >= 1 && <span className="sq-sun tabular">{sunH!.toFixed(0)}h</span>}
                  </button>
                );
              })}
          </div>
          <p id="sfg-hold-help" className="visually-hidden">Press the menu key or Shift+F10 on a planted square for its quick actions.</p>
          {menu && <PlantMenu bed={bed} at={menu} season={season} onClose={closeMenu} setTarget={(id) => setMenu({ ...menu, plantingId: id })} act={menuAct} />}

          {(() => {
            const topDeg = (((360 - site.northDeg + (bed.rotDeg ?? 0)) % 360) + 360) % 360;
            const topShort = compassShort(topDeg);
            const tallSide = site.lat >= 0 ? 'N' : 'S';
            const keyHelp = (
              <HelpTip label="Grid orientation & key">
                <ul className="sfg-key sfg-key-pop small">
                  <li><span className="k-sq solid" /> In ground</li>
                  <li><span className="k-sq planned" /> Planned</li>
                  <li><span className="k-sq next">🥕</span> Next crop &amp; date</li>
                  {hasMulti && <li><span className="k-multi">2</span> crops this season</li>}
                  {shadeOn && <li><span className="k-sq shade" /> Shadier square</li>}
                </ul>
                <p style={{ margin: '8px 0 0' }}>
                  Top of grid faces <b>{compass8(topDeg)}</b>
                  {bed.rotDeg ? <> (turned {Math.abs(bed.rotDeg)}° {bed.rotDeg > 0 ? 'CW' : 'CCW'})</> : null}.
                  Grow tall crops along the {site.lat >= 0 ? 'north' : 'south'} side.
                </p>
              </HelpTip>
            );
            if (isMobile) {
              return (
                <div className="sfg-key-compact small muted">
                  <span>Key · ↑ {topShort} · tall crops on {tallSide} side</span>
                  {keyHelp}
                </div>
              );
            }
            return (
              <ul className="sfg-key small muted">
                <li><span className="k-sq solid" /> In ground</li>
                <li><span className="k-sq planned" /> Planned</li>
                <li><span className="k-sq next">🥕</span> Next crop &amp; date</li>
                {hasMulti && <li><span className="k-multi">2</span> crops this season</li>}
                {shadeOn && <li><span className="k-sq shade" /> Shadier</li>}
                <li className="sfg-compass">
                  <span className="compass-badge">↑ {topShort} · tall crops on {tallSide} side</span>
                  {keyHelp}
                </li>
              </ul>
            );
          })()}

          {!isMobile && (
            <>
              <BedSeasonStrip bed={bed} season={season} view={view} rangeStart={rangeStart} rangeEnd={rangeEnd} onSelect={(pl) => { setSel({ kind: 'square', col: pl.col, row: pl.row, plantingId: pl.id }); setView(plantingInterval(pl, site).start > view ? plantingInterval(pl, site).start : view); }} />
              {warnings.length > 0 && <ChecksCard season={season} lines={warningLines(warnings)} />}
            </>
          )}
        </div>

        <aside className="side-col">
          {!isMobile && sel ? (
            <SquarePanel bed={bed} col={sel.col} row={sel.row} selectedId={sel.plantingId} season={season} probes={probes}
              onSelect={(id) => setSel({ ...sel, plantingId: id })}
              onClose={() => { setSel(null); setMoving(null); }}
              updateBed={updateBed}
              moving={moving}
              onMove={(id) => { setBrush(null); setMoving(moving === id ? null : id); }}
              onPlanned={(text, tone = 'good') => setToast({ tone, text })} />
          ) : (
            <BedPanel
              key={bed.id}
              bed={bed}
              season={season}
              view={view}
              summary={summary}
              updateBed={updateBed}
              onCopyPlan={copyPlan}
              collapsible={isMobile}
              warnings={isMobile ? warningLines(warnings) : undefined}
              seasonStrip={isMobile ? (
                <BedSeasonStrip
                  bed={bed}
                  season={season}
                  view={view}
                  rangeStart={rangeStart}
                  rangeEnd={rangeEnd}
                  embedded
                  onSelect={(pl) => { setSel({ kind: 'square', col: pl.col, row: pl.row, plantingId: pl.id }); setView(plantingInterval(pl, site).start > view ? plantingInterval(pl, site).start : view); }}
                />
              ) : undefined}
            />
          )}
        </aside>
      </div>

      {isMobile && !sel && !pickerOpen && (
        <div className={`beds-dock ${brush || moving ? 'active' : ''}`} role="region" aria-label="Bed actions">
          {moving ? (
            <>
              <span className="dock-label small"><b>Move {movingPlant?.name ?? 'planting'}</b> · tap a square</span>
              <button className="small" onClick={() => setMoving(null)}>Cancel</button>
            </>
          ) : brush?.kind === 'plant' ? (
            <>
              <button type="button" className="dock-brush-info" onClick={() => setPickerOpen(true)} title="Pick another crop">
                <PlantIcon id={brush.plant.id} />
                <span className="dock-label small">
                  <b>{brush.plant.name}</b>
                  {brushWindows.length > 0 && (
                    <span className="muted"> · {fmtDate(brushWindows[0][0])}–{fmtDate(brushWindows[0][1])}</span>
                  )}
                </span>
              </button>
              <HelpTip label={`Planting ${brush.plant.name}`}>
                <p style={{ margin: '0 0 6px' }}>
                  <b>{brush.plant.name}</b> ({brush.plant.span > 1 ? `${brush.plant.span}×${brush.plant.span} squares` : `${brush.plant.perSquare} per square`} · {brush.plant.minSunHours}h+ sun · {brush.plant.daysToMaturity} days)
                </p>
                <p style={{ margin: 0 }}>
                  {brushWindows.length
                    ? <>Window: {brushWindows.map(([a, b]) => `${fmtDate(a)} – ${fmtDate(b)}`).join(' or ')}. </>
                    : <>No planting window for your frost dates. </>}
                  Tap any square to place it; a busy square queues it after its crop.
                </p>
                <PlantGuideDisclosure plant={brush.plant} hideSun />
              </HelpTip>
              <button className="primary small" onClick={() => setBrush(null)}>Done</button>
            </>
          ) : brush?.kind === 'erase' ? (
            <>
              <span className="dock-label small"><b>⌫ Erasing squares</b> · tap to remove</span>
              <button className="primary small" onClick={() => setBrush(null)}>Done</button>
            </>
          ) : (
            <>
              <button className="primary dock-primary with-icon" onClick={() => setPickerOpen(true)}>
                <Icon name="plus" size={16} /> Plant crop
              </button>
              <button className="dock-btn" onClick={() => { setMoving(null); setBrush({ kind: 'erase' }); }}>
                ⌫ Erase
              </button>
              <button className="dock-btn with-icon" onClick={() => { setBrush(null); setMoving(null); setAutoFill(true); }}>
                <Icon name="sparkle" size={15} /> Auto-fill
              </button>
            </>
          )}
        </div>
      )}

      {isMobile && (
        <BottomSheet open={pickerOpen} onClose={() => setPickerOpen(false)} title="Plant a crop" className="picker-sheet">
          <div className="picker-body">{paletteControls}</div>
        </BottomSheet>
      )}

      {isMobile && (
        <BottomSheet
          open={!!sel}
          onClose={() => { setSel(null); setMoving(null); }}
          title={selTitle}
          className="inspector-sheet"
        >
          {sel && (
            <SquarePanel
              bed={bed}
              col={sel.col}
              row={sel.row}
              selectedId={sel.plantingId}
              season={season}
              probes={probes}
              inSheet
              onSelect={(id) => setSel({ ...sel, plantingId: id })}
              onClose={() => { setSel(null); setMoving(null); }}
              onOpenPicker={() => { setSel(null); setPickerOpen(true); }}
              updateBed={updateBed}
              moving={moving}
              onMove={(id) => { setBrush(null); setMoving(moving === id ? null : id); setSel(null); }}
              onPlanned={(text, tone = 'good') => setToast({ tone, text })}
            />
          )}
        </BottomSheet>
      )}

      {autoFill && (
        <Suspense fallback={null}>
          <AutofillDialog season={season} bedId={bed.id} onClose={() => setAutoFill(false)} />
        </Suspense>
      )}
    </div>
  );
}

/** The next sowing of a crop, in the nearest free square — as a new planting and the line saying so. */
function successionOf(bed: Bed, site: Site, pl: BedPlanting): { ok: true; np: BedPlanting; start: Date; text: string } | { ok: false; reason: string } {
  const plant = PLANT_BY_ID[pl.plantId];
  const res = nextSuccession(bed, site, pl);
  if (!res.ok) return res;
  const np: BedPlanting = { id: uid('pl'), plantId: plant.id, col: res.col, row: res.row, method: pl.method, bought: pl.bought, season: pl.season, plannedOn: isoDate(res.start), count: pl.count };
  return { ok: true, np, start: res.start, text: `Next ${plant.name} ${pl.method === 'direct' ? 'sowing' : 'planting'} planned for ${fmtDate(res.start)} in square ${sqName(res.col, res.row)}` };
}

type MenuActions = {
  /** Change these plantings; with `text`, say so and close the menu (without, it stays open — the count stepper). */
  change: (ids: string[], fn: (p: BedPlanting) => BedPlanting, text?: string) => void;
  move: (pl: BedPlanting) => void;
  more: (plant: PlantType) => void;
  succession: (pl: BedPlanting) => void;
  plan: (np: BedPlanting, text: string) => void;
  details: (pl: BedPlanting) => void;
  remove: (pls: BedPlanting[]) => void;
};

/**
 * Quick actions for one planting, opened by pressing and holding (or right-clicking) its square.
 * Floats beside the square; closes on Escape, a press elsewhere, scrolling, or any action but the count.
 */
function PlantMenu({ bed, at, season, onClose, setTarget, act }: {
  bed: Bed; at: MenuAt; season: number; onClose: (refocus?: boolean) => void; setTarget: (id: string) => void; act: MenuActions;
}) {
  const { garden, todayIso } = useGarden();
  const site = garden.site;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight?: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const pl = bed.plantings.find((p) => p.id === at.plantingId);
  const plant = pl && PLANT_BY_ID[pl.plantId];
  const iv = pl && plantingInterval(pl, site);
  // Every crop in the pressed square this season, so the menu can switch between them.
  const here = bed.plantings
    .filter((p) => p.season === season && PLANT_BY_ID[p.plantId] && cellsOf(p).some(([c, r]) => c === at.col && r === at.row))
    .map((p) => ({ p, iv: plantingInterval(p, site) }))
    .sort((a, b) => a.iv.start.getTime() - b.iv.start.getTime());
  // "Plant after it" only when nothing is planned after it in its squares yet.
  const lastHere = !!pl && !!iv && !bed.plantings.some((o) => o.id !== pl.id && o.season === pl.season && PLANT_BY_ID[o.plantId] &&
    cellsOf(o).some(([c, r]) => cellsOf(pl).some(([c2, r2]) => c === c2 && r === r2)) && plantingInterval(o, site).start >= iv.end);
  const follow = useMemo(() => (pl && lastHere && !pl.removedOn ? followOns(bed, site, pl, 3) : []), [bed, site, pl, lastHere]);
  // A crop painted across several squares is one planting per square. "All N" applies planted / pulled /
  // count / remove to every square of that sowing; each menu opens on just the square pressed.
  const group = useMemo(() => (pl ? sowingOf(bed, site, pl) : []), [bed, site, pl]);
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [at.plantingId]);

  // Below the square when it fits, else above, else beside it — never over the square when there's
  // anywhere else to go — and always on screen.
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const width = m.getBoundingClientRect().width;
    const height = m.scrollHeight; // its full height, even while a max-height is scrolling it
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const r = at.rect;
    const gap = 6;
    const clampX = (x: number) => Math.max(8, Math.min(x, vw - 8 - width));
    const clampY = (y: number) => Math.max(8, Math.min(y, vh - 8 - height));
    const below = vh - 8 - (r.bottom + gap);
    const above = r.top - gap - 8;
    if (height <= below) setPos({ left: clampX(r.left), top: r.bottom + gap });
    else if (height <= above) setPos({ left: clampX(r.left), top: r.top - gap - height });
    else if (r.right + gap + width <= vw - 8) setPos({ left: r.right + gap, top: clampY(r.top) });
    else if (r.left - gap - width >= 8) setPos({ left: r.left - gap - width, top: clampY(r.top) });
    // A phone: the roomier side of the square, scrolling inside if it must.
    else if (Math.max(below, above) >= 220) setPos(below >= above ? { left: clampX(r.left), top: r.bottom + gap, maxHeight: below } : { left: clampX(r.left), top: 8, maxHeight: above });
    else setPos({ left: clampX(r.left), top: clampY(r.bottom + gap) });
  }, [at.rect, at.plantingId, follow.length, group.length > 1]);
  // Once it's placed (a hidden element can't take focus), focus its first action.
  const placed = !!pos;
  useEffect(() => {
    if (placed) ref.current?.querySelector<HTMLElement>('.pm-item:not(.pm-scope)')?.focus({ preventScroll: true });
  }, [at.plantingId, placed]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const resize = () => close.current();
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', resize);
    };
  }, []);

  if (!pl || !plant || !iv) return null;
  const span = plant.span;
  const where = span > 1 ? `${sqName(pl.col, pl.row)}–${sqName(pl.col + span - 1, pl.row + span - 1)}` : sqName(pl.col, pl.row);
  const status = pl.removedOn ? `pulled ${fmtDate(pl.removedOn)}` : pl.plantedOn ? `in since ${fmtDate(pl.plantedOn)}` : 'planned';
  const n = plantCount(pl, plant);
  const unit = span > 1 ? 'spots' : 'squares';
  const scope = all && group.length > 1 ? group : [pl];
  const ids = scope.map((p) => p.id);
  const toPlant = scope.filter((p) => !p.plantedOn);
  const toPull = scope.filter((p) => p.plantedOn && !p.removedOn);
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return onClose(true);
    }
    if (e.key === 'Tab') return onClose(); // focus moves on past the grid as usual
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('.pm-item') ?? [])];
    if (!items.length) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[j].focus();
  };
  return (
    <div ref={ref} className="plant-menu" role="dialog" aria-label={`${plant.name} in ${where} — quick actions`}
      style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : { left: 0, top: 0, visibility: 'hidden' }} onKeyDown={onKey}>
      <div className="pm-head">
        <PlantIcon id={plant.id} />
        <span className="grow">
          <b>{plant.name}</b> <span className="muted small">{where}</span>
          <span className="muted small block tabular">{fmtDate(iv.start)} – {plant.perennial && !pl.removedOn ? 'perennial' : fmtDate(iv.end)} · {status}</span>
        </span>
        <button className="link" aria-label="Close" onClick={() => onClose(true)}>✕</button>
      </div>
      {here.length > 1 && (
        <div className="pm-others" role="group" aria-label={`Crops in ${sqName(at.col, at.row)} this season`}>
          {here.map(({ p, iv: hv }) => (
            <button key={p.id} className={`chip ${p.id === pl.id ? 'active' : ''}`} aria-pressed={p.id === pl.id} onClick={() => setTarget(p.id)}
              title={`${PLANT_BY_ID[p.plantId].name} ${fmtDate(hv.start)} – ${fmtDate(hv.end)}`}>
              <PlantIcon id={p.plantId} /> {fmtDate(hv.start)}
            </button>
          ))}
        </div>
      )}
      <div className="pm-list">
        {group.length > 1 && (
          <button className={`pm-item pm-scope ${all ? 'on' : ''}`} role="switch" aria-checked={all} onClick={() => setAll(!all)}
            title={`${plant.name} goes into ${group.length} ${unit} on ${fmtDate(iv.start)}. Tick to mark, count or remove them all at once.`}>
            <span className="pm-check" aria-hidden="true">{all ? <Icon name="check" size={13} /> : null}</span> All {group.length} {unit} of this sowing
          </button>
        )}
        {toPlant.length > 0 && (
          <button className="pm-item" onClick={() => act.change(toPlant.map((p) => p.id), (p) => ({ ...p, plantedOn: todayIso }), `${plant.name} in ${toPlant.length > 1 ? `${toPlant.length} ${unit}` : where} marked planted today`)}>
            <Icon name="check" size={16} /> Planted today{scope.length > 1 ? ` · ${toPlant.length} ${unit}` : ''}
          </button>
        )}
        {toPull.length > 0 && (
          <button className="pm-item" onClick={() => act.change(toPull.map((p) => p.id), (p) => ({ ...p, removedOn: todayIso }), toPull.length > 1 ? `${plant.name} pulled today — ${toPull.length} ${unit} are free for what’s next` : `${plant.name} pulled today — ${where} is free for what’s next`)}>
            <Icon name="check" size={16} /> Pulled today{scope.length > 1 ? ` · ${toPull.length} ${unit}` : ''}
          </button>
        )}
        <button className="pm-item" onClick={() => act.move(pl)}><Icon name="arrow" size={16} /> Move to another square…</button>
        <button className="pm-item" onClick={() => act.more(plant)}><Icon name="plus" size={16} /> Plant more {plant.name}…</button>
        {!plant.perennial && (
          <button className="pm-item" onClick={() => act.succession(pl)}><Icon name="plan" size={16} /> Another sowing {plant.successionDays ?? 14} days later</button>
        )}
        {span === 1 && (
          <div className="pm-count" role="group" aria-label={scope.length > 1 ? 'Plants in each square' : 'Plants in this square'}>
            <span className="grow">{scope.length > 1 ? 'Plants in each square' : 'Plants in the square'}</span>
            <button className="small" aria-label="One fewer" disabled={n <= 1} onClick={() => act.change(ids, (p) => ({ ...p, count: Math.max(1, n - 1) }))}>−</button>
            <b className="tabular" aria-live="polite">{n}</b>
            <button className="small" aria-label="One more" disabled={n >= 32} onClick={() => act.change(ids, (p) => ({ ...p, count: Math.min(32, n + 1) }))}>+</button>
          </div>
        )}
        {follow.length > 0 && (
          <>
            <div className="pm-label small muted">Then plant, after {fmtDate(iv.end)}</div>
            {follow.map((f) => (
              <button key={f.plant.id} className="pm-item" title={f.why}
                onClick={() => act.plan({ id: uid('pl'), plantId: f.plant.id, col: pl.col, row: pl.row, method: f.method, season: pl.season, plannedOn: isoDate(f.start) }, `${f.plant.name} planned for ${fmtDate(f.start)} after ${plant.name}`)}>
                <PlantIcon id={f.plant.id} /> <span className="grow">{f.plant.name}</span> <span className="muted small tabular">{f.method === 'transplant' ? 'plant out' : 'sow'} {fmtDate(f.start)}</span>
              </button>
            ))}
          </>
        )}
        <button className="pm-item" onClick={() => act.details(pl)}><Icon name="journal" size={16} /> Dates, harvest &amp; details…</button>
        <button className="pm-item danger" onClick={() => act.remove(scope)}>✕ {scope.length > 1 ? `Remove all ${scope.length} ${unit}` : 'Remove from the bed'}</button>
      </div>
    </div>
  );
}

/**
 * The date the grid shows. Its track marks where the months, frost dates and today really fall,
 * and — while a crop is picked — the windows that crop can go in.
 */
function DateScrubber({ bedName, season, view, setView, today, rangeStart, rangeEnd, lastFrost, firstFrost, windows, extra, compact = false }: {
  bedName: string; season: number; view: Date; setView: (d: Date) => void; today: Date;
  rangeStart: Date; rangeEnd: Date; lastFrost: Date; firstFrost: Date;
  windows?: { name: string; list: [Date, Date, Date][] };
  extra?: ReactNode;
  compact?: boolean;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const days = Math.round((rangeEnd.getTime() - rangeStart.getTime()) / DAY);
  const pct = (d: Date) => `${Math.max(0, Math.min(100, ((d.getTime() - rangeStart.getTime()) / DAY / days) * 100))}%`;
  const months: Date[] = [];
  for (let d = new Date(rangeStart.getFullYear(), rangeStart.getMonth() + 1, 1); d < rangeEnd; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
  const frac = (d: Date) => (d.getTime() - rangeStart.getTime()) / DAY / days;
  const monthFmt = width && width / Math.max(1, months.length) < 34 ? 'narrow' : 'short';
  const monthLabels = [
    ...(months.length && frac(months[0]) >= 0.06 ? [rangeStart] : []),
    ...months.filter((m) => frac(m) <= 0.95),
  ];
  const narrow = width > 0 && width < 520;
  const todayIn = today >= rangeStart && today <= rangeEnd;
  const onToday = isoDate(view) === isoDate(today);
  const long = fmtDate(view, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const shortDate = fmtDate(view, { month: 'short', day: 'numeric', year: 'numeric' });
  const frostLabel = (d: Date, label: string, cls: string) => (
    <span className={`scrub-flag ${cls}`} style={{ left: pct(d) }}><Icon name="frost" size={12} />{narrow ? '' : ` ${label}`} {fmtDate(d)}</span>
  );
  return (
    <section className={`scrubber ${compact ? 'scrubber-compact' : ''}`} aria-label={`Date shown on ${bedName}`}>
      <div className="row between wrap gap">
        <div className="scrub-title">
          <b className="scrub-date tabular">{compact ? shortDate : long}{onToday ? <span className="muted"> · today</span> : null}</b>
        </div>
        <span className="row gap wrap">
          {!onToday && todayIn && <button className="link small" onClick={() => setView(today)}>Today</button>}
          {!compact && extra}
          <HelpTip label="Date scrubber & frost dates">
            <p style={{ margin: '0 0 6px' }}>
              Slide through {season} to see what’s in {bedName} on any day. New plantings start from the date shown.
            </p>
            <p className="small muted" style={{ margin: '0 0 6px' }}>
              Frost-free: <b>{fmtDate(lastFrost)}</b> – <b>{fmtDate(firstFrost)}</b>
            </p>
            <div className="scrub-legend small muted" style={{ margin: 0 }}>
              <span><span className="lg lg-frostfree" /> Frost-free</span>
              {todayIn && <span><span className="lg lg-today" /> Today</span>}
              {windows && windows.list.length > 0 && <span><span className="lg lg-window" /> {windows.name} window</span>}
            </div>
            {compact && extra && <div style={{ marginTop: 8 }}>{extra}</div>}
          </HelpTip>
        </span>
      </div>
      <div className="scrub" ref={ref}>
        {!compact && (
          <div className="scrub-flags" aria-hidden="true">
            {frostLabel(lastFrost, 'Last frost', 'start')}
            {frostLabel(firstFrost, 'First frost', 'end')}
          </div>
        )}
        <div className="scrub-track">
          <div className="scrub-rail" aria-hidden="true">
            <span className="scrub-frostfree" style={{ left: pct(lastFrost), width: `calc(${pct(firstFrost)} - ${pct(lastFrost)})` }} />
            {windows?.list.map(([a, b], i) => (
              <span key={i} className="scrub-window" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />
            ))}
            {months.map((m) => <span key={m.getTime()} className="scrub-tick" style={{ left: pct(m) }} />)}
            <span className="scrub-frost" style={{ left: pct(lastFrost) }} />
            <span className="scrub-frost" style={{ left: pct(firstFrost) }} />
            {todayIn && <span className="scrub-today" style={{ left: pct(today) }} />}
          </div>
          <input
            type="range" min={0} max={days} step={1}
            value={Math.round((view.getTime() - rangeStart.getTime()) / DAY)}
            onChange={(e) => setView(addDays(rangeStart, +e.target.value))}
            aria-label="Date shown on the grid" aria-valuetext={long}
            className="scrub-input"
          />
        </div>
        <div className="scrub-months" aria-hidden="true">
          {monthLabels.map((m) => <span key={m.getTime()} style={{ left: pct(m) }}>{m.toLocaleDateString(undefined, { month: monthFmt })}</span>)}
        </div>
      </div>
      {!compact && (
        <div className="scrub-legend small muted" aria-hidden="true">
          <span><span className="lg lg-frostfree" /> Frost-free season</span>
          {todayIn && <span><span className="lg lg-today" /> Today</span>}
          {windows && windows.list.length > 0 && <span><span className="lg lg-window" /> When {windows.name} can go in</span>}
        </div>
      )}
    </section>
  );
}

function BedSeasonStrip({ bed, season, view, rangeStart, rangeEnd, onSelect, embedded = false }: {
  bed: Bed; season: number; view: Date; rangeStart: Date; rangeEnd: Date; onSelect: (pl: BedPlanting) => void; embedded?: boolean;
}) {
  const { garden } = useGarden();
  const site = garden.site;
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const groups = new Map<string, { pl: BedPlanting; n: number; start: Date; end: Date; planted: boolean }>();
  for (const pl of bed.plantings) {
    if (pl.season !== season || !PLANT_BY_ID[pl.plantId]) continue;
    const iv = plantingInterval(pl, site);
    const k = `${pl.plantId}|${isoDate(iv.start)}`;
    const g = groups.get(k);
    if (g) g.n++;
    else groups.set(k, { pl, n: 1, start: iv.start, end: iv.end, planted: !!pl.plantedOn });
  }
  const rows = [...groups.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
  const W = Math.max(320, width || 600);
  const L = 120;
  const rowH = 20;
  const H = 22 + rows.length * rowH + 6;
  const span = rangeEnd.getTime() - rangeStart.getTime();
  const x = (d: Date) => L + Math.max(0, Math.min(1, (d.getTime() - rangeStart.getTime()) / span)) * (W - L - 6);
  const months: Date[] = [];
  for (let d = new Date(rangeStart.getFullYear(), rangeStart.getMonth() + 1, 1); d < rangeEnd; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
  const monthFmt = (W - L) / Math.max(1, months.length) < 28 ? 'narrow' : 'short';
  if (!rows.length) return null;
  const content = (
    <>
      <div className="legend" aria-hidden="true">
        <span className="legend-item"><span className="legend-swatch" style={{ background: 'var(--series-3)' }} />Planted</span>
        <span className="legend-item"><span className="legend-swatch planned-swatch" />Planned</span>
      </div>
      <div ref={ref} className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Season plan for ${bed.name}`}>
          {months.map((m) => (
            <g key={m.toISOString()}>
              <line x1={x(m)} x2={x(m)} y1={14} y2={H - 2} className="grid" />
              <text x={x(m) + 3} y={10} className="axis-label">{m.toLocaleDateString(undefined, { month: monthFmt })}</text>
            </g>
          ))}
          <line x1={x(view)} x2={x(view)} y1={14} y2={H - 2} className="today-line" />
          {rows.map((g, i) => {
            const p = PLANT_BY_ID[g.pl.plantId];
            const y = 18 + i * rowH;
            return (
              <g key={i} onClick={() => onSelect(g.pl)} style={{ cursor: 'pointer' }}>
                <PlantSvgIcon id={p.id} x={4} cy={y + 9} />
                <text x={21} y={y + 13} className="axis-label strong">{p.name}{g.n > 1 ? ` ×${g.n}` : ''}</text>
                <rect x={x(g.start)} y={y + 3} width={Math.max(4, x(g.end) - x(g.start))} height={rowH - 7} rx={4}
                  fill={g.planted ? 'var(--series-3)' : 'var(--planned-fill)'} stroke={g.planted ? 'none' : 'var(--series-3)'} strokeDasharray={g.planted ? undefined : '4 3'} strokeWidth={1.5}>
                  <title>{`${p.name}: ${fmtDate(g.start)} – ${fmtDate(g.end)}${g.planted ? '' : ' (planned)'}`}</title>
                </rect>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
  if (embedded) return content;
  return (
    <section className="section">
      <div className="section-head"><h3>{bed.name} through {season}</h3></div>
      {content}
    </section>
  );
}

function SquarePanel({ bed, col, row, selectedId, season, probes, onSelect, onClose, updateBed, onPlanned, moving, onMove, inSheet = false, onOpenPicker }: {
  bed: Bed; col: number; row: number; selectedId?: string; season: number; probes: SoilProbe[];
  onSelect: (id: string) => void; onClose: () => void; updateBed: (fn: (b: Bed) => Bed) => void; onPlanned: (t: string, tone?: 'good' | 'warning') => void;
  moving: string | null; onMove: (id: string) => void;
  inSheet?: boolean; onOpenPicker?: () => void;
}) {
  const { garden } = useGarden();
  const site = garden.site;
  const hist = squareHistory(bed, site, col, row).reverse();
  const pl = selectedId ? bed.plantings.find((p) => p.id === selectedId) : undefined;
  const last = hist.filter((x) => x.pl.season === season && !x.plant.perennial).sort((a, b) => b.iv.end.getTime() - a.iv.end.getTime())[0]?.pl;
  const suggestions = useMemo(() => (last ? followOns(bed, site, last, 6) : []), [bed, site, last]);
  const selPlant = pl ? PLANT_BY_ID[pl.plantId] : undefined;

  return (
    <div className="sq-inspector">
      {!inSheet && (
        <div className="row between sq-inspector-head">
          <h3>Square {sqName(col, row)}{selPlant ? <span className="muted"> · {selPlant.name}</span> : ''}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
      )}

      {hist.length === 0 ? (
        <div className="col gap">
          <p className="muted small">Nothing planned in square {sqName(col, row)}.</p>
          {onOpenPicker && (
            <button className="primary small with-icon" onClick={onOpenPicker} style={{ alignSelf: 'flex-start' }}>
              <Icon name="plus" size={15} /> Plant a crop here
            </button>
          )}
        </div>
      ) : (
        <div className="sq-seq-pills" role="tablist" aria-label={`Crops in square ${sqName(col, row)}`}>
          {hist.map(({ pl: p, plant, iv }) => {
            const state = !p.plantedOn ? 'planned' : p.removedOn ? 'done' : 'growing';
            return (
              <button
                key={p.id}
                role="tab"
                aria-selected={p.id === selectedId}
                className={`chip sq-seq-pill ${p.id === selectedId ? 'active' : ''}`}
                onClick={() => onSelect(p.id)}
                title={`${plant.name} ${p.season}: ${fmtDate(iv.start)} – ${plant.perennial && !p.removedOn ? 'perennial' : fmtDate(iv.end)} (${state})`}
              >
                <PlantIcon id={plant.id} />
                <span>{plant.name}</span>
                <span className="muted small tabular">{p.season} · {state}</span>
              </button>
            );
          })}
        </div>
      )}

      {pl && (
        <PlantingPanel
          key={pl.id}
          bed={bed}
          pl={pl}
          probes={probes}
          updateBed={updateBed}
          onPlanned={onPlanned}
          moving={moving === pl.id}
          onMove={() => onMove(pl.id)}
          followSection={last && suggestions.length > 0 ? (
            <details className="hairline-disclosure">
              <summary>
                <span>Plant after {PLANT_BY_ID[last.plantId].name}</span>
                <span className="muted small tabular">after {fmtDate(plantingInterval(last, site).end)}</span>
              </summary>
              <div className="hd-body">
                <p className="muted small" style={{ margin: 0 }}>Fits the gap before frost, ranked for rotation and feeding.</p>
                <ul className="follow hairline-list">
                  {suggestions.map((f) => (
                    <li key={f.plant.id}>
                      <PlantIcon id={f.plant.id} />
                      <span className="grow">
                        <b>{f.plant.name}</b> <span className="muted small">{f.method === 'transplant' ? 'transplant' : 'sow'} {fmtDate(f.start)}</span>
                        <span className="muted small block">{f.why}</span>
                      </span>
                      <button className="small" onClick={() => {
                        const np: BedPlanting = { id: uid('pl'), plantId: f.plant.id, col: last.col, row: last.row, method: f.method, season: last.season, plannedOn: isoDate(f.start) };
                        updateBed((b) => ({ ...b, plantings: [...b.plantings, np] }));
                        onPlanned(`${f.plant.name} planned for ${fmtDate(f.start)} after ${PLANT_BY_ID[last.plantId].name}`);
                      }}>Plan</button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ) : null}
        />
      )}
    </div>
  );
}

/** The planting with its note set, or with the field removed when the note is cleared. */
const withNote = (p: BedPlanting, note: string | undefined): BedPlanting => {
  const { note: _old, ...rest } = p;
  return note ? { ...rest, note } : rest;
};

/** A small note on a planting; toggled from the quick action strip or shown inline when present. */
function PlantingNote({ value, onSave, open, setOpen }: { value?: string; onSave: (note: string | undefined) => void; open: boolean; setOpen: (v: boolean) => void }) {
  const [draft, setDraft] = useState(value ?? '');
  const focused = useRef(false);
  const cancelled = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value ?? '');
  }, [value]);
  const save = () => {
    focused.current = false;
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(value ?? '');
      if (!value) setOpen(false);
      return;
    }
    const clean = cleanPlantingNote(draft);
    setDraft(clean ?? '');
    if (clean !== value) onSave(clean);
    if (!clean) setOpen(false);
  };
  if (!open && !value && !draft) return null;
  return (
    <div className="planting-note">
      <div className="row between">
        <label className="field-label" htmlFor="planting-note">Note</label>
        {(value || draft) && <button className="link small" onClick={() => { setDraft(''); onSave(undefined); setOpen(false); }}>Clear</button>}
      </div>
      <textarea
        id="planting-note"
        rows={2}
        maxLength={PLANTING_NOTE_MAX}
        value={draft}
        autoFocus={open && !value}
        placeholder="e.g. Mom's seeds, slugs love this corner"
        onFocus={() => { focused.current = true; }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); cancelled.current = true; e.currentTarget.blur(); } }}
      />
      {draft.length > PLANTING_NOTE_MAX - 100 && <span className="field-hint tabular">{draft.length} / {PLANTING_NOTE_MAX}</span>}
    </div>
  );
}

function PlantingPanel({ bed, pl, probes, updateBed, onPlanned, moving, onMove, followSection }: {
  bed: Bed; pl: BedPlanting; probes: SoilProbe[]; updateBed: (fn: (b: Bed) => Bed) => void; onPlanned: (t: string, tone?: 'good' | 'warning') => void;
  moving: boolean; onMove: () => void; followSection?: ReactNode;
}) {
  const { garden, update, removeWithUndo, todayIso, todayDate, server } = useGarden();
  const site = garden.site;
  const plant = PLANT_BY_ID[pl.plantId];
  const iv = plantingInterval(pl, site);
  const st = stageAt(plant, pl.plantedOn, pl.method, todayDate);
  const how = howOf(pl, plant);
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState<NonNullable<JournalEntry['unit']>>('lb');
  const [noteOpen, setNoteOpen] = useState(false);
  const group = sowingOf(bed, site, pl);
  const [all, setAll] = useState(false);
  const scope = all && group.length > 1 ? group : [pl];
  const scopeIds = new Set(scope.map((p) => p.id));
  const sqs = plant.span > 1 ? 'spots' : 'squares';
  const change = (fn: (p: BedPlanting) => BedPlanting) => updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (scopeIds.has(p.id) ? fn(p) : p)) }));
  const toPlant = scope.filter((p) => !p.plantedOn).length;
  const toPull = scope.filter((p) => p.plantedOn && !p.removedOn).length;
  const clash = bed.plantings.some((o) => o.id !== pl.id && PLANT_BY_ID[o.plantId] && cellsOf(o).some(([c, r]) => cellsOf(pl).some(([c2, r2]) => c === c2 && r === r2)) && (() => { const oi = plantingInterval(o, site); return oi.start < iv.end && iv.start < oi.end; })());
  const harvested = garden.journal.filter((e) => e.kind === 'harvest' && e.plantingId === pl.id);
  const logHarvest = () => {
    const e: JournalEntry = { id: uid('j'), date: todayIso, kind: 'harvest', bedId: bed.id, plantingId: pl.id, plantId: plant.id, qty, unit };
    update((g) => ({ ...g, journal: [...g.journal, e] }));
  };

  return (
    <div className="sq-inspector-body">
      {clash && <Status tone="warning">Overlaps another crop in these squares — adjust the dates.</Status>}

      {group.length > 1 && (
        <div className="sowing-scope">
          <div className="segmented small" role="group" aria-label="Changes apply to">
            <button className={!all ? 'active' : ''} aria-pressed={!all} onClick={() => setAll(false)}>This {plant.span > 1 ? 'one' : 'square'}</button>
            <button className={all ? 'active' : ''} aria-pressed={all} onClick={() => setAll(true)}>All {group.length} {sqs}</button>
          </div>
        </div>
      )}

      {/* Quick Action Strip at the top so common garden actions are visible immediately without scrolling. */}
      <div className="row gap wrap sq-quick-actions">
        {toPlant > 0 && <button className="primary small" onClick={() => change((p) => (p.plantedOn ? p : { ...p, plantedOn: todayIso }))}>Planted today{scope.length > 1 ? ` · ${toPlant}` : ''}</button>}
        {toPull > 0 && <button className="primary small" onClick={() => change((p) => (p.plantedOn && !p.removedOn ? { ...p, removedOn: todayIso } : p))}>Pulled today{scope.length > 1 ? ` · ${toPull}` : ''}</button>}
        <button className={`small ${moving ? 'toggle-on' : ''}`} aria-pressed={moving} title="Move this planting to other squares (same dates)" onClick={onMove}>{moving ? 'Tap square…' : 'Move'}</button>
        {!plant.perennial && (
          <button className="small" title={`Plan another ${plant.name} sowing ${plant.successionDays ?? 14} days later`} onClick={() => {
            const res = successionOf(bed, site, pl);
            if (!res.ok) return onPlanned(res.reason, 'warning');
            updateBed((b) => ({ ...b, plantings: [...b.plantings, res.np] }));
            onPlanned(res.text);
          }}>+ Succession</button>
        )}
        {!noteOpen && !pl.note && (
          <button className="small" onClick={() => setNoteOpen(true)}>+ Note</button>
        )}
      </div>

      <PlantingNote value={pl.note} onSave={(note) => change((p) => (p.note === note ? p : withNote(p, note)))} open={noteOpen} setOpen={setNoteOpen} />

      {!pl.plantedOn && <p className="small muted" style={{ margin: 0 }}>{plantingGuide(pl, plant)}</p>}

      {pl.plantedOn && !pl.removedOn && (
        <div className="col gap" style={{ gap: 4 }}>
          <div className="row between small">
            <span>Stage: <b>{st.stage}</b></span>
            <span className="muted tabular">harvest ~{fmtDate(addDays(parseIso(pl.plantedOn), Math.round(plant.daysToMaturity * (pl.method === 'transplant' ? 0.88 : 1))))}</span>
          </div>
          <Meter value={Math.min(1, st.frac)} label="Progress to maturity" tone={st.frac >= 1 ? 'good' : 'accent'} />
        </div>
      )}

      <Field label="How it starts">
        <select value={how} onChange={(e) => {
          const h = e.target.value as How;
          change((p) => ({ ...p, method: h === 'direct' ? 'direct' : 'transplant', bought: h === 'bought' ? true : undefined, sownIndoorsOn: h === 'indoors' ? p.sownIndoorsOn : undefined }));
        }}>
          {[...new Set([...howOptions(plant), how])].map((h) => <option key={h} value={h}>{HOW_LABEL[h]}</option>)}
        </select>
      </Field>

      <div className="grid2">
        {plant.span === 1 && (
          <Field label={scope.length > 1 ? 'Plants/sq (each)' : 'Plants/sq'}><NumberInput value={plantCount(pl, plant)} min={1} max={32} onChange={(v) => change((p) => ({ ...p, count: Math.round(v) }))} /></Field>
        )}
        <Field label={how === 'direct' ? 'Sow on' : 'Plant out on'}>
          <input type="date" value={pl.plannedOn ?? isoDate(iv.start)} onChange={(e) => e.target.value && change((p) => ({ ...p, plannedOn: e.target.value }))} />
        </Field>
        <Field label="Planted on">
          <input type="date" value={pl.plantedOn ?? ''} onChange={(e) => change((p) => ({ ...p, plantedOn: e.target.value || undefined }))} />
        </Field>
        {(scope.some((p) => p.plantedOn) || pl.removedOn) && (
          <Field label="Pulled on">
            <input type="date" value={pl.removedOn ?? ''} onChange={(e) => change((p) => ({ ...p, removedOn: e.target.value || undefined }))} />
          </Field>
        )}
      </div>

      {how === 'indoors' && !pl.plantedOn && <SeedPlan pl={pl} plant={plant} plantOut={iv.start} onSown={(d) => change((p) => ({ ...p, sownIndoorsOn: d }))} />}

      <div className="sq-disclosures">
        {pl.plantedOn && (
          <details className="hairline-disclosure">
            <summary>
              <span>Harvest</span>
              <span className="muted small tabular">{harvested.length ? `${harvested.length} logged` : 'Log yield'}</span>
            </summary>
            <div className="hd-body">
              <div className="row gap wrap">
                <NumberInput value={qty} min={0} step={0.25} label="Harvest amount" onChange={setQty} />
                <select value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)} aria-label="Unit">
                  {(['lb', 'oz', 'kg', 'g', 'count', 'bunch'] as const).map((u) => <option key={u}>{u}</option>)}
                </select>
                <button className="primary small" onClick={logHarvest}>Log harvest</button>
              </div>
              {harvested.length > 0 && <p className="small muted" style={{ margin: 0 }}>Logged: {harvested.map((e) => `${e.qty} ${e.unit}`).join(', ')}</p>}
            </div>
          </details>
        )}
        {(server || pl.soilSensorEntity) && (
          <div className="sq-disclosure-row">
            <SoilSensorField bed={bed} pl={pl} probes={probes} onPlanned={onPlanned} />
          </div>
        )}
        <div className="sq-disclosure-row">
          <PlantGuideDisclosure
            plant={plant}
            summary="Growing guide"
            hideDepth={!pl.plantedOn && how === 'direct'}
            hideGerm={!pl.plantedOn && how === 'indoors'}
          />
        </div>
        {followSection}
      </div>

      <div className="sq-delete-row">
        <button className="link danger small" onClick={() => removeWithUndo(scope.length > 1 ? `Deleted ${plant.name} (${fmtDate(iv.start)}) from ${scope.length} ${sqs} in ${bed.name}` : `Deleted ${plant.name} planting (${fmtDate(iv.start)}) from ${bed.name}`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => !scopeIds.has(p.id)) })))}>
          {scope.length > 1 ? `Delete all ${scope.length} ${sqs}` : 'Delete planting'}
        </button>
      </div>
    </div>
  );
}

function BedPanel({ bed, season, view, summary, updateBed, onCopyPlan, collapsible = false, warnings, seasonStrip }: {
  bed: Bed; season: number; view: Date; summary: ReturnType<typeof bedSummary>; updateBed: (fn: (b: Bed) => Bed) => void;
  onCopyPlan: (plantings: BedPlanting[], to: number, text: string) => void;
  collapsible?: boolean;
  warnings?: ReturnType<typeof warningLines>;
  seasonStrip?: ReactNode;
}) {
  const { garden, setSelectedBedId, removeWithUndo, todayIso, todayDate } = useGarden();
  const [copy, setCopy] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => setCopy(null), [season]);
  const copyPreview = useMemo(() => (copy ? copySeasonPlan(bed, garden.site, copy.from, copy.to, () => uid('pl')) : null), [copy, bed, garden.site]);
  const annuals = (y: number) => bed.plantings.filter((p) => p.season === y && PLANT_BY_ID[p.plantId] && !PLANT_BY_ID[p.plantId].perennial).length;
  const hereCount = annuals(season);
  const prevCount = annuals(season - 1);
  const soil = soilAdvice(bed, garden.site, season);
  const compost = compostNeeded(bed, 1);
  const fill = bed.heightFt > 0 || bed.soil === 'raised-mix' ? bedFillMix(bed) : null;
  const outside = plantingsOutside(bed);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [ph, setPh] = useState(soil.test?.ph ?? 6.5);
  const [om, setOm] = useState<number | undefined>(soil.test?.organicMatterPct);
  const [npk, setNpk] = useState<{ n?: NutrientLevel; p?: NutrientLevel; k?: NutrientLevel }>({ n: soil.test?.n, p: soil.test?.p, k: soil.test?.k });
  const [adding, setAdding] = useState(false);
  const due = bed.plantings.filter((p) => PLANT_BY_ID[p.plantId] && !p.plantedOn && p.season === season && plantingInterval(p, garden.site).start <= addDays(todayDate, 3));
  const lvl = (k: 'n' | 'p' | 'k', label: string) => (
    <Field label={label}>
      <select value={npk[k] ?? ''} onChange={(e) => setNpk({ ...npk, [k]: (e.target.value || undefined) as NutrientLevel | undefined })}>
        <option value="">—</option>
        {(['low', 'medium', 'high', 'very-high'] as const).map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </Field>
  );

  const planBody = (
    <>
      <div className="row between small muted tabular">
        <span>{summary.used}/{summary.area} sq in use on {fmtDate(view)}</span>
        {summary.expectedLb > 0 && <span>~{summary.expectedLb.toFixed(0)} lb expected</span>}
      </div>
      <Meter value={summary.used} max={summary.area} label="Squares in use" />
      {summary.counts.size > 0 ? (
        <ul className="counts">
          {[...summary.counts].map(([id, n]) => (
            <li key={id}><PlantIcon id={id} /> {PLANT_BY_ID[id].name} <b className="tabular">{n}</b></li>
          ))}
        </ul>
      ) : <p className="muted small">Nothing planned yet.</p>}
      <div className="row gap wrap">
        {due.length > 0 && (
          <button className="primary small" onClick={() => updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (due.some((d) => d.id === p.id) ? { ...p, plantedOn: todayIso } : p)) }))}>
            Mark {due.length} due planted
          </button>
        )}
        {!copy && hereCount === 0 && prevCount > 0 && (
          <button className="primary small" onClick={() => setCopy({ from: season - 1, to: season })} title={`Redraw the ${season - 1} plan for ${season}`}>Start from {season - 1}…</button>
        )}
        {!copy && hereCount > 0 && (
          <button className="small" onClick={() => setCopy({ from: season, to: season + 1 })} title={`Redraw this plan for ${season + 1}`}>Copy to {season + 1}…</button>
        )}
        {bed.plantings.some((p) => p.season === season) && (
          <button className="danger small" onClick={() => removeWithUndo(`Cleared the ${season} plan from ${bed.name} (${bed.plantings.filter((p) => p.season === season).length} plantings)`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => p.season !== season) })))}>Clear {season}</button>
        )}
      </div>
      {copy && copyPreview && (
        <div className="inset-note copy-plan" role="group" aria-label={`Copy the ${copy.from} plan to ${copy.to}`}>
          <b>Copy {copy.from} plan to {copy.to}</b>
          {copyPreview.plantings.length > 0 ? (
            <>
              <span className="small">{copyPreview.plantings.length} planting{copyPreview.plantings.length > 1 ? 's' : ''} copied as planned.{copyPreview.skipped > 0 ? ` ${copyPreview.skipped} skipped (busy or outside bed).` : ''}</span>
              {copyPreview.repeatCount > 0 ? (
                <Status tone="warning">
                  {copyPreview.repeatCount} repeat a crop family too soon: {copyPreview.repeats.map((r) => `${r.label} (${r.n}, wait ${r.years}y)`).join(', ')}. Marked ! on the grid.
                </Status>
              ) : <Status tone="good">No crop family repeats too soon.</Status>}
            </>
          ) : (
            <span className="small">Nothing to copy: {copyPreview.skipped > 0 ? `squares are taken in ${copy.to}.` : `${copy.from} has no annual crops.`}</span>
          )}
          <div className="row gap wrap">
            {copyPreview.plantings.length > 0 && (
              <button className="primary small" onClick={() => {
                const n = copyPreview.plantings.length;
                onCopyPlan(copyPreview.plantings, copy.to, `Copied ${n} planting${n > 1 ? 's' : ''} from ${copy.from} to ${copy.to} in ${bed.name}${copyPreview.repeatCount ? ` · ${copyPreview.repeatCount} to rotate` : ''}`);
                setCopy(null);
              }}>Copy {copyPreview.plantings.length}</button>
            )}
            <button className="small" onClick={() => setCopy(null)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );

  const planSummaryText = summary.counts.size > 0
    ? `${summary.counts.size} crop${summary.counts.size === 1 ? '' : 's'}${summary.expectedLb > 0 ? ` · ~${summary.expectedLb.toFixed(0)} lb` : ''}`
    : `${summary.used}/${summary.area} sq`;
  const hasCriticalWarn = !!warnings?.some((w) => w.level === 'bad');

  return (
    <div className="bed-panel-stack">
      {collapsible ? (
        <details className="hairline-disclosure" open={!!copy || due.length > 0}>
          <summary>
            <span>{season} plan</span>
            <span className="muted small tabular">{planSummaryText}</span>
          </summary>
          <div className="hd-body">{planBody}</div>
        </details>
      ) : (
        <section className="section">
          <div className="section-head">
            <h3>{bed.name} · {season} plan</h3>
          </div>
          {planBody}
        </section>
      )}

      {collapsible && seasonStrip && (
        <details className="hairline-disclosure">
          <summary>
            <span>{bed.name} through {season}</span>
            <span className="muted small">timeline</span>
          </summary>
          <div className="hd-body">{seasonStrip}</div>
        </details>
      )}

      {collapsible && warnings && warnings.length > 0 && (
        <details className="hairline-disclosure" open={hasCriticalWarn}>
          <summary>
            <span>Checks for {season}</span>
            <Status tone={hasCriticalWarn ? 'critical' : 'warning'}>{warnings.length} warning{warnings.length === 1 ? '' : 's'}</Status>
          </summary>
          <div className="hd-body">
            <ChecksCard season={season} lines={warnings} embedded />
          </div>
        </details>
      )}

      <details className="hairline-disclosure" open={detailsOpen || outside.length > 0} onToggle={(e) => setDetailsOpen(e.currentTarget.open)}>
        <summary>
          <span>Bed details</span>
          <span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} · {(SOILS[bed.soil]?.label ?? bed.soil).split(' (')[0]}</span>
        </summary>
        <div className="hd-body">
          <div className="grid2">
            <Field label="Name"><input value={bed.name} onChange={(e) => updateBed((b) => ({ ...b, name: e.target.value }))} /></Field>
            <Field label="Soil depth"><NumberInput value={bed.soilDepthIn} min={4} max={36} suffix="in" onChange={(v) => updateBed((b) => ({ ...b, soilDepthIn: v }))} /></Field>
            <Field label="Width"><NumberInput value={bed.widthFt} min={1} max={20} suffix="ft" onChange={(v) => updateBed((b) => ({ ...b, widthFt: Math.round(v) }))} /></Field>
            <Field label="Length"><NumberInput value={bed.lengthFt} min={1} max={40} suffix="ft" onChange={(v) => updateBed((b) => ({ ...b, lengthFt: Math.round(v) }))} /></Field>
          </div>
          {outside.length > 0 && (
            <div className="inset-note">
              <Status tone="critical">{outside.length} planting{outside.length > 1 ? 's' : ''} no longer fit this {Math.round(bed.widthFt)}×{Math.round(bed.lengthFt)} ft bed.</Status>
              <div className="row gap wrap">
                <button className="small danger" onClick={() => removeWithUndo(`Removed ${outside.length} planting${outside.length > 1 ? 's' : ''} that didn’t fit ${bed.name}`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => !outside.some((o) => o.id === p.id)) })))}>Remove them</button>
                <span className="muted small">or make the bed bigger again to keep them.</span>
              </div>
            </div>
          )}
          <Field label="Soil">
            <select value={bed.soil} onChange={(e) => updateBed((b) => ({ ...b, soil: e.target.value as SoilType }))}>
              {Object.entries(SOILS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </select>
          </Field>
          <label className="row gap"><input type="checkbox" checked={bed.mulched} onChange={(e) => updateBed((b) => ({ ...b, mulched: e.target.checked }))} /> Mulched</label>
          {bed.analysis && <p className="small muted" style={{ margin: 0 }}>Season sun: <b>{bed.analysis.sunHours.toFixed(1)} h/day</b> · DLI {bed.analysis.dli.toFixed(0)} mol/m²</p>}
          <button className="danger small" style={{ alignSelf: 'flex-start' }} onClick={() => {
            removeWithUndo(`Deleted ${bed.name} and everything planned in it`, (g) => ({ ...g, beds: g.beds.filter((b) => b.id !== bed.id) }));
            setSelectedBedId(null);
          }}>Delete bed</button>
        </div>
      </details>

      <details className="hairline-disclosure" open={!!soil.amendment || adding}>
        <summary>
          <span>Soil</span>
          <span className="muted small tabular">{soil.test ? `pH ${soil.test.ph}` : 'no test yet'}</span>
        </summary>
        <div className="hd-body">
          {soil.test && <p className="small" style={{ margin: 0 }}>Last test {fmtDate(soil.test.date, { month: 'short', day: 'numeric', year: 'numeric' })}: pH <b>{soil.test.ph}</b>{soil.test.organicMatterPct != null ? ` · OM ${soil.test.organicMatterPct}%` : ''}{soil.test.n ? ` · N ${soil.test.n}` : ''}{soil.test.p ? ` · P ${soil.test.p}` : ''}{soil.test.k ? ` · K ${soil.test.k}` : ''}</p>}
          <ul className="warnings">
            {soil.advice.map((a, i) => <li key={i}><Status tone={a.level === 'good' ? 'good' : a.level === 'warn' ? 'warning' : 'info'}>{a.message}</Status></li>)}
          </ul>
          {soil.amendment && (
            <p className="small" style={{ margin: 0 }}><b>{soil.amendment.product === 'lime' ? 'Raise' : 'Lower'} pH to {soil.target?.target}:</b> {soil.amendment.lbTotal.toFixed(1)} lb {soil.amendment.product} ({soil.amendment.lbPer100SqFt.toFixed(1)} lb/100 sq ft). {soil.amendment.note}</p>
          )}
          <p className="small muted" style={{ margin: 0 }}>1" compost top-dressing: {compost.cuft.toFixed(1)} cu ft (≈ {compost.bags} bags).</p>
          {fill && fill.cuft > 0 && (
            <p className="small muted" style={{ margin: 0 }}>New fill ({bed.soilDepthIn}" Mel’s mix): {fill.cuft.toFixed(1)} cu ft — {fill.each.toFixed(1)} cu ft each of compost (≈ {fill.compostBags} bags), peat/coir, and vermiculite (≈ {fill.vermiculiteBags} bag{fill.vermiculiteBags > 1 ? 's' : ''}).</p>
          )}
          {!adding ? <button className="small" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>Record soil test</button> : (
            <div className="inset-note">
              <div className="grid2">
                <Field label="pH"><NumberInput value={ph} step={0.1} min={3} max={10} onChange={setPh} /></Field>
                <Field label="Organic matter"><NumberInput value={om ?? NaN} step={0.5} min={0} max={80} suffix="%" onChange={setOm} /></Field>
                {lvl('n', 'Nitrogen')}
                {lvl('p', 'Phosphorus')}
                {lvl('k', 'Potassium')}
              </div>
              <div className="row gap">
                <button className="primary small" onClick={() => { updateBed((b) => ({ ...b, soilTests: [...(b.soilTests ?? []), { date: todayIso, ph, organicMatterPct: om, ...npk }] })); setAdding(false); }}>Save test</button>
                <button className="small" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

/** The season's checks, one line per crop or pair; the first few shown. */
function ChecksCard({ season, lines, embedded = false }: { season: number; lines: ReturnType<typeof warningLines>; embedded?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, 4);
  const body = (
    <>
      <ul className="warnings">
        {shown.map((wn, i) => (
          <li key={i}><Status tone={wn.level === 'bad' ? 'critical' : wn.level === 'warn' ? 'warning' : 'info'}><span>{wn.message}{wn.count > 1 ? <span className="muted"> · {wn.count} squares</span> : null}</span></Status></li>
        ))}
      </ul>
      {lines.length > 4 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${lines.length - 4} more`}</button>}
    </>
  );
  if (embedded) return body;
  return (
    <section className="section">
      <div className="section-head"><h3>Checks for {season}</h3></div>
      {body}
    </section>
  );
}

/** Indoor seed starting for one planting: sow, pot up, harden off, plant out — and recording the sowing. */
function SeedPlan({ pl, plant, plantOut, onSown }: { pl: BedPlanting; plant: PlantType; plantOut: Date; onSown: (date: string | undefined) => void }) {
  const { garden, todayIso, todayDate: today } = useGarden();
  const s = seasonFor(garden.site, pl.season);
  const weeks = seedlingWeeks(plant);
  const sow = sowIndoorsDate(plant, plantOut);
  const sown = pl.sownIndoorsOn ? parseIso(pl.sownIndoorsOn) : undefined;
  const fromLast = Math.round((plantOut.getTime() - s.lastFrost.getTime()) / (7 * DAY));
  const spring = plantOut < addDays(s.lastFrost, 120);
  const when = spring
    ? fromLast === 0 ? `around your average last frost (${fmtDate(s.lastFrost)})` : `${Math.abs(fromLast)} week${Math.abs(fromLast) > 1 ? 's' : ''} ${fromLast > 0 ? 'after' : 'before'} your average last frost (${fmtDate(s.lastFrost)})`
    : `${Math.round((s.firstFrost.getTime() - plantOut.getTime()) / (7 * DAY))} weeks before your first fall frost (${fmtDate(s.firstFrost)})`;
  const age = sown ? Math.round((plantOut.getTime() - sown.getTime()) / (7 * DAY)) : weeks;
  return (
    <div className="seed-plan">
      <h4>Seed starting</h4>
      <ol className="seed-steps">
        <li className={sown ? 'done' : todayIso >= isoDate(sow) ? 'now' : ''}>
          <span className="ss-when tabular">{fmtDate(sown ?? sow)}</span>
          <span><b>{sown ? 'Sown indoors' : 'Sow indoors'}</b><span className="muted small block">{germText(plant)}</span></span>
        </li>
        {weeks >= 7 && (
          <li><span className="ss-when tabular">{fmtDate(addDays(sown ?? sow, 21))}</span><span><b>Pot up</b><span className="muted small block">Into 3–4" pots once they have true leaves.</span></span></li>
        )}
        <li><span className="ss-when tabular">{fmtDate(addDays(plantOut, -7))}</span><span><b>Harden off</b><span className="muted small block">A week of gradually longer days outside.</span></span></li>
        <li><span className="ss-when tabular">{fmtDate(plantOut)}</span><span><b>Plant out</b><span className="muted small block">{when}{plant.frost === 'tender' ? '; Today warns you if frost is forecast.' : '.'}</span></span></li>
      </ol>
      {sown && Math.abs(age - weeks) >= 2 && <Status tone="info">They’ll be {age} weeks old on plant-out day (usually {weeks}).</Status>}
      <div className="row gap wrap">
        {sown
          ? <span className="small">Sown {fmtDate(sown)} · {weeksOld(pl.sownIndoorsOn!, today)} weeks old</span>
          : <button className="primary small" onClick={() => onSown(todayIso)}>Sown today</button>}
        <label className="row gap small">Sown on <input type="date" value={pl.sownIndoorsOn ?? ''} onChange={(e) => onSown(e.target.value || undefined)} /></label>
      </div>
    </div>
  );
}
