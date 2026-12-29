// The quick actions for one planting, opened by pressing and holding (or right-clicking) its square.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { BedPlanting } from '../../../core/model/types.ts';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { plantCount } from '../../../core/planning/bed.ts';
import { plantingInterval, sharesCell, cellsOf, sowingOf, squareSequence } from '../../../core/planning/occupancy.ts';
import { followOns } from '../../../core/planning/succession.ts';
import { fmtDate, isoDate, uid } from '../../../core/shared/util.ts';
import { Icon, type IconName } from '../../components/Icon.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';
import { useGarden } from '../../state/garden.tsx';
import { sqName, type MenuAt } from './beds.ts';
import type { BedEditor } from './useBedEditor.ts';

const EDGE = 8;
const GAP = 6;

/**
 * Where a menu goes: below the square when it fits, else above, else beside it — never over the square
 * when there's anywhere else to go — and always on screen.
 */
function placeBeside(menu: HTMLElement, r: MenuAt['rect']): { left: number; top: number; maxHeight?: number } {
  const { width } = menu.getBoundingClientRect();
  const height = menu.scrollHeight; // its full height, even while a max-height is scrolling it
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const left = Math.max(EDGE, Math.min(r.left, vw - EDGE - width));
  const level = Math.max(EDGE, Math.min(r.top, vh - EDGE - height));
  const below = vh - EDGE - (r.bottom + GAP);
  const above = r.top - GAP - EDGE;
  if (height <= below) return { left, top: r.bottom + GAP };
  if (height <= above) return { left, top: r.top - GAP - height };
  if (r.right + GAP + width <= vw - EDGE) return { left: r.right + GAP, top: level };
  if (r.left - GAP - width >= EDGE) return { left: r.left - GAP - width, top: level };
  // A phone: the roomier side of the square, scrolling inside if it must.
  if (Math.max(below, above) >= 220) return below >= above ? { left, top: r.bottom + GAP, maxHeight: below } : { left, top: EDGE, maxHeight: above };
  return { left, top: Math.max(EDGE, vh - EDGE - height) };
}

/** Close on a press or a scroll elsewhere, or when the window changes size. */
function useDismiss(ref: RefObject<HTMLElement | null>, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const elsewhere = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) latest.current();
    };
    const resize = () => latest.current();
    document.addEventListener('pointerdown', elsewhere, true);
    window.addEventListener('scroll', elsewhere, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', elsewhere, true);
      window.removeEventListener('scroll', elsewhere, true);
      window.removeEventListener('resize', resize);
    };
  }, [ref]);
}

function Item({ icon, onClick, className = '', title, children }: { icon?: IconName; onClick: () => void; className?: string; title?: string; children: ReactNode }) {
  return <button className={`pm-item ${className}`} title={title} onClick={onClick}>{icon && <><Icon name={icon} size={16} /> </>}{children}</button>;
}

export function PlantMenu({ ed, at }: { ed: BedEditor; at: MenuAt }) {
  const { garden: { site }, todayIso } = useGarden();
  const { bed, dates: { season } } = ed;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<ReturnType<typeof placeBeside> | null>(null);
  const pl = bed.plantings.find((p) => p.id === at.plantingId);
  const plant = pl && PLANT_BY_ID[pl.plantId];
  const iv = pl && plantingInterval(pl, site);
  // "Then plant" only when nothing is planned after it in its squares yet.
  const follow = useMemo(() => {
    if (!pl || pl.removedOn) return [];
    const { end } = plantingInterval(pl, site);
    const taken = bed.plantings.some((o) => o.id !== pl.id && o.season === pl.season && PLANT_BY_ID[o.plantId] && sharesCell(cellsOf(o), cellsOf(pl)) && plantingInterval(o, site).start >= end);
    return taken ? [] : followOns(bed, site, pl, 3);
  }, [bed, site, pl]);
  // A crop painted across several squares is one planting per square. "All N" applies planted, pulled,
  // count and remove to every square of that sowing; each menu opens on just the square pressed.
  const group = useMemo(() => (pl ? sowingOf(bed, site, pl) : []), [bed, site, pl]);
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [at.plantingId]);

  useLayoutEffect(() => {
    if (ref.current) setPos(placeBeside(ref.current, at.rect));
  }, [at.rect, at.plantingId, follow.length, group.length > 1]);
  const placed = !!pos; // a hidden element can't take focus
  useEffect(() => {
    if (placed) ref.current?.querySelector<HTMLElement>('.pm-item:not(.pm-scope)')?.focus({ preventScroll: true });
  }, [at.plantingId, placed]);
  const close = (refocus = false) => {
    if (refocus) at.el?.focus();
    ed.setMenu(null);
  };
  useDismiss(ref, close);

  if (!pl || !plant || !iv) return null;
  const { span } = plant;
  const where = span > 1 ? `${sqName(pl.col, pl.row)}–${sqName(pl.col + span - 1, pl.row + span - 1)}` : sqName(pl.col, pl.row);
  const status = pl.removedOn ? `pulled ${fmtDate(pl.removedOn)}` : pl.plantedOn ? `in since ${fmtDate(pl.plantedOn)}` : 'planned';
  const unit = span > 1 ? 'spots' : 'squares';
  const scope = all && group.length > 1 ? group : [pl];
  const toPlant = scope.filter((p) => !p.plantedOn);
  const toPull = scope.filter((p) => p.plantedOn && !p.removedOn);
  const count = plantCount(pl, plant);
  const others = squareSequence(bed, site, at.col, at.row, season);

  const change = (pls: BedPlanting[], fn: (p: BedPlanting) => BedPlanting) => {
    const ids = new Set(pls.map((p) => p.id));
    ed.updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (ids.has(p.id) ? fn(p) : p)) }));
  };
  const then = (act: () => void) => () => {
    close(true);
    act();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    if (e.key === 'Tab') return close(); // focus moves on past the grid as usual
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('.pm-item') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to == null || !items.length) return;
    e.preventDefault();
    items[to].focus();
  };

  return (
    <div ref={ref} className="plant-menu" role="dialog" aria-label={`${plant.name} in ${where} — quick actions`}
      style={pos ?? { left: 0, top: 0, visibility: 'hidden' }} onKeyDown={onKeyDown}>
      <div className="pm-head">
        <PlantIcon id={plant.id} />
        <span className="grow">
          <b>{plant.name}</b> <span className="muted small">{where}</span>
          <span className="muted small block tabular">{fmtDate(iv.start)} – {plant.perennial && !pl.removedOn ? 'perennial' : fmtDate(iv.end)} · {status}</span>
        </span>
        <button className="link" aria-label="Close" onClick={() => close(true)}>✕</button>
      </div>
      {others.length > 1 && (
        <div className="pm-others" role="group" aria-label={`Crops in ${sqName(at.col, at.row)} this season`}>
          {others.map((o) => (
            <button key={o.pl.id} className={`chip ${o.pl.id === pl.id ? 'active' : ''}`} aria-pressed={o.pl.id === pl.id}
              title={`${o.plant.name} ${fmtDate(o.iv.start)} – ${fmtDate(o.iv.end)}`} onClick={() => ed.setMenu({ ...at, plantingId: o.pl.id })}>
              <PlantIcon id={o.plant.id} /> {fmtDate(o.iv.start)}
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
          <Item icon="check" onClick={then(() => {
            change(toPlant, (p) => ({ ...p, plantedOn: todayIso }));
            ed.say(`${plant.name} in ${toPlant.length > 1 ? `${toPlant.length} ${unit}` : where} marked planted today`);
          })}>Planted today{scope.length > 1 ? ` · ${toPlant.length} ${unit}` : ''}</Item>
        )}
        {toPull.length > 0 && (
          <Item icon="check" onClick={then(() => {
            change(toPull, (p) => ({ ...p, removedOn: todayIso }));
            ed.say(toPull.length > 1 ? `${plant.name} pulled today — ${toPull.length} ${unit} are free for what’s next` : `${plant.name} pulled today — ${where} is free for what’s next`);
          })}>Pulled today{scope.length > 1 ? ` · ${toPull.length} ${unit}` : ''}</Item>
        )}
        <Item icon="arrow" onClick={then(() => ed.pickMoving(pl.id))}>Move to another square…</Item>
        <Item icon="plus" onClick={then(() => ed.pickBrush({ kind: 'plant', plant }))}>Plant more {plant.name}…</Item>
        {!plant.perennial && <Item icon="plan" onClick={then(() => ed.addSuccession(pl))}>Another sowing {plant.successionDays ?? 14} days later</Item>}
        {span === 1 && (
          <div className="pm-count" role="group" aria-label={scope.length > 1 ? 'Plants in each square' : 'Plants in this square'}>
            <span className="grow">{scope.length > 1 ? 'Plants in each square' : 'Plants in the square'}</span>
            <button className="small" aria-label="One fewer" disabled={count <= 1} onClick={() => change(scope, (p) => ({ ...p, count: count - 1 }))}>−</button>
            <b className="tabular" aria-live="polite">{count}</b>
            <button className="small" aria-label="One more" disabled={count >= 32} onClick={() => change(scope, (p) => ({ ...p, count: count + 1 }))}>+</button>
          </div>
        )}
        {follow.length > 0 && <div className="pm-label small muted">Then plant, after {fmtDate(iv.end)}</div>}
        {follow.map((f) => (
          <Item key={f.plant.id} title={f.why} onClick={then(() => ed.addPlanting(
            { id: uid('pl'), plantId: f.plant.id, col: pl.col, row: pl.row, method: f.method, season: pl.season, plannedOn: isoDate(f.start) },
            `${f.plant.name} planned for ${fmtDate(f.start)} after ${plant.name}`,
          ))}>
            <PlantIcon id={f.plant.id} /> <span className="grow">{f.plant.name}</span> <span className="muted small tabular">{f.method === 'transplant' ? 'plant out' : 'sow'} {fmtDate(f.start)}</span>
          </Item>
        ))}
        <Item icon="journal" onClick={() => {
          close();
          ed.setSel({ col: at.col, row: at.row, plantingId: pl.id });
        }}>Dates, harvest &amp; details…</Item>
        <Item className="danger" onClick={then(() => ed.removePlantings(scope))}>✕ {scope.length > 1 ? `Remove all ${scope.length} ${unit}` : 'Remove from the bed'}</Item>
      </div>
    </div>
  );
}
