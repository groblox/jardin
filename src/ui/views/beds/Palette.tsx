// The list of crops to plant from: search, filter, and how new plantings start.
import { useMemo, useState } from 'react';
import { PLANTS, type PlantType } from '../../../core/crops/plants.ts';
import { getPlantGuide } from '../../../core/crops/plantguides.ts';
import { plantNow } from '../../../core/planning/schedule.ts';
import { HOW_LABEL } from '../../../core/planning/seedstart.ts';
import { PlantIcon } from '../../components/PlantIcon.tsx';
import { useGarden } from '../../state/garden.tsx';
import type { BedEditor } from './useBedEditor.ts';

type Filter = 'all' | 'now' | 'sun' | 'cool' | 'warm';
const FILTERS: { id: Filter; label: string; title: string }[] = [
  { id: 'all', label: 'All', title: 'Every crop' },
  { id: 'now', label: 'Plant now', title: 'In a sowing, seed-starting or planting window today' },
  { id: 'sun', label: 'Fits sun', title: 'Gets enough sun in this bed' },
  { id: 'cool', label: 'Cool', title: 'Cool-season crops' },
  { id: 'warm', label: 'Warm', title: 'Warm-season crops' },
];

/** What is typed and filtered, kept while the phone's sheet is closed. */
export function usePalette() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  return { query, setQuery, filter, setFilter };
}

function matches(plant: PlantType, query: string) {
  const guide = getPlantGuide(plant.id);
  return [plant.name, plant.family, guide?.botanical, guide?.familyCommon].some((s) => s?.toLowerCase().includes(query.toLowerCase()));
}

export function Palette({ ed, palette: { query, setQuery, filter, setFilter } }: { ed: BedEditor; palette: ReturnType<typeof usePalette> }) {
  const { garden: { site }, todayDate } = useGarden();
  const { bed, brush, method, isMobile } = ed;
  const inWindow = useMemo(() => new Set(plantNow(site, todayDate).map((x) => x.plant.id)), [site, todayDate]);
  const sunHours = bed.analysis?.sunHours;
  const enoughSun = (p: PlantType) => sunHours == null || sunHours >= p.minSunHours;
  const keep: Record<Filter, (p: PlantType) => boolean> = {
    all: () => true,
    now: (p) => inWindow.has(p.id),
    sun: enoughSun,
    cool: (p) => p.season === 'cool',
    warm: (p) => p.season === 'warm',
  };
  const shown = PLANTS.filter((p) => (!query || matches(p, query)) && keep[filter](p));
  const pick = (plant: PlantType, active: boolean) => {
    ed.setSel(null);
    ed.pickBrush(active ? null : { kind: 'plant', plant });
    if (isMobile) ed.setPickerOpen(false);
  };
  return (
    <>
      <div className="palette-top">
        <input type="search" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search plants" />
        <label className="start-pill small" title="How to start new plantings">
          <span className="muted">Start:</span>
          <select value={method} onChange={(e) => ed.setMethod(e.target.value as typeof method)} aria-label="Start new plantings">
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
          <button type="button" className={`chip erase-chip ${brush?.kind === 'erase' ? 'active' : ''}`} aria-pressed={brush?.kind === 'erase'}
            onClick={() => ed.pickBrush(brush?.kind === 'erase' ? null : { kind: 'erase' })}>⌫ Eraser</button>
        )}
      </div>
      <div className={isMobile ? 'picker-list hairline-list' : 'palette-list'}>
        {!shown.length && <p className="muted small">{filter === 'now' ? 'Nothing is in its planting window today.' : 'No plants match.'}</p>}
        {shown.map((p) => {
          const active = brush?.kind === 'plant' && brush.plant.id === p.id;
          return (
            <button key={p.id} className={`palette-item ${active ? 'active' : ''}`} aria-pressed={active} title={p.notes} onClick={() => pick(p, active)}>
              <PlantIcon className="pi-icon" id={p.id} />
              <span className="grow">
                <span className="pi-name">{p.name}</span>
                <span className="muted small block">{p.span > 1 ? `${p.span}×${p.span} sq` : `${p.perSquare}/sq`} · {p.minSunHours}h+ sun · {p.daysToMaturity}d</span>
              </span>
              {!enoughSun(p) && <span className="status-dot critical" title="This bed gets less sun than this plant needs">!</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
