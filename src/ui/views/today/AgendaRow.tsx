// One thing to do, with its button, and the menu to put it off.
import { useState, type ReactNode } from 'react';
import { HARVEST_UNITS, usualUnit, type HarvestUnit } from '../../../core/planning/journal.ts';
import type { AgendaMark } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { type AgendaItem } from '../../../core/today/today.ts';
import { SNOOZE_CHOICES } from '../../../core/today/agendamarks.ts';
import { NumberInput, Status } from '../../components/Field.tsx';
import { ActionMenu, type ActionMenuEntry } from '../../components/Overlay.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';

/** Trim generic instructional filler from inline agenda details while keeping dates & facts. */
function conciseDetail(detail?: string): string | undefined {
  if (!detail) return undefined;
  const cleaned = detail.replace(/\s*Regular picking keeps plants producing\.?/i, '').trim();
  return cleaned || undefined;
}

type OnHarvest = (plantingId: string, bedId: string, qty: number, unit: HarvestUnit) => void;
type OnMark = (kind: AgendaMark['kind'], days?: number) => void;

function buildOverflowItems({
  bedId,
  onOpenBed,
  onMark,
  includeDone,
}: {
  bedId?: string;
  onOpenBed?: () => void;
  onMark: OnMark;
  includeDone: boolean;
}): ActionMenuEntry[] {
  const items: ActionMenuEntry[] = [];
  if (bedId && onOpenBed) items.push({ id: 'open-bed', label: 'Open bed', onSelect: onOpenBed });
  if (includeDone) items.push({ id: 'done', label: 'Done', onSelect: () => onMark('done'), title: 'Hide this for today' });
  items.push({
    kind: 'chips',
    id: 'snooze',
    label: 'Snooze',
    choices: SNOOZE_CHOICES.map((c) => ({ id: `snooze-${c.days}`, label: c.label, onSelect: () => onMark('snooze', c.days) })),
  });
  items.push({ kind: 'divider', id: 'div-skip' });
  items.push({ id: 'skip', label: 'Not this year', onSelect: () => onMark('skip'), title: 'Hide this until next year' });
  return items;
}

/**
 * A finished item (Done, Mark planted, Snooze…) gets a short check-off — a tick, a green wash, then it
 * slides out — before it leaves the list. Skipped when the system asks for reduced motion.
 */
function useCheckOff(): [boolean, (fn: () => void) => void] {
  const [leaving, setLeaving] = useState(false);
  const leave = (fn: () => void) => {
    if (leaving) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return fn();
    setLeaving(true);
    setTimeout(() => {
      fn();
      // If the item is still listed (nothing changed after all), show it again.
      setTimeout(() => setLeaving(false), 400);
    }, 260);
  };
  return [leaving, leave];
}

export function HarvestGroup({ bedId, items, onHarvest, onOpenBed, onMark }: {
  bedId: string; items: AgendaItem[];
  onHarvest: OnHarvest;
  onOpenBed: () => void; onMark: OnMark;
}) {
  const { garden } = useGarden();
  const bed = garden.beds.find((b) => b.id === bedId);
  const [leaving, leave] = useCheckOff();
  const menuItems = buildOverflowItems({
    bedId,
    onOpenBed,
    onMark: (k, d) => leave(() => onMark(k, d)),
    includeDone: true,
  });
  return (
    <li className={`agenda-item c-harvest ${leaving ? 'leaving' : ''}`}>
      <span className="agenda-icon" aria-hidden="true">🧺</span>
      <div className="grow">
        <div className="agenda-head">
          <div className="agenda-title grow">Ready to pick in {bed?.name ?? 'a bed'}</div>
          <ActionMenu label={`More actions for Ready to pick in ${bed?.name ?? 'bed'}`} items={menuItems} />
        </div>
        <ul className="harvest-list">
          {items.map((it) => <HarvestLine key={it.id} it={it} onHarvest={onHarvest} />)}
        </ul>
      </div>
    </li>
  );
}

/** How much was picked. */
function HarvestForm({ plantId, onSave, children }: { plantId?: string; onSave: (qty: number, unit: HarvestUnit) => void; children?: ReactNode }) {
  const [qty, setQty] = useState(1);
  const { garden } = useGarden();
  const [unit, setUnit] = useState<HarvestUnit>(() => usualUnit(garden, plantId));
  return (
    <>
      <NumberInput value={qty} min={0} step={0.25} label="Harvest amount" onChange={setQty} />
      <select value={unit} onChange={(e) => setUnit(e.target.value as HarvestUnit)} aria-label="Unit">
        {HARVEST_UNITS.map((u) => <option key={u}>{u}</option>)}
      </select>
      <button className="small primary" onClick={() => onSave(qty, unit)}>Save</button>
      {children}
    </>
  );
}

function HarvestLine({ it, onHarvest }: { it: AgendaItem; onHarvest: OnHarvest }) {
  const a = it.action as Extract<NonNullable<AgendaItem['action']>, { kind: 'harvest' }>;
  const [step, setStep] = useState<'closed' | 'open' | 'logged'>('closed');
  // "Harvest Kale in Bed 2" → "Kale"; the detail carries the dates.
  const name = it.title.replace(/^Harvest\s+/, '').replace(/\s+in\s+.*$/, '');
  const when = it.detail?.split('. ')[0];
  return (
    <li>
      {it.plantId ? <PlantIcon className="hl-icon" id={it.plantId} /> : <span className="hl-icon" aria-hidden="true">{it.icon}</span>}
      <span className="grow"><b>{name}</b> <span className="muted small">{when}</span></span>
      {step === 'logged' && <Status tone="good">Logged</Status>}
      {step === 'closed' && <button className="small" onClick={() => setStep('open')}>Log…</button>}
      {step === 'open' && <span className="row gap"><HarvestForm plantId={it.plantId} onSave={(qty, unit) => { onHarvest(a.plantingId, a.bedId, qty, unit); setStep('logged'); }} /></span>}
    </li>
  );
}

export function AgendaRow({ it, busy, server, onMark, onWater, onPlanted, onSown, onHarvest, onLog, onOpenBed }: {
  it: AgendaItem; busy: boolean; server: boolean;
  onMark: OnMark; onWater: (bedId: string, minutes: number) => void; onPlanted: (ids: string[]) => void; onSown: (ids: string[]) => void;
  onHarvest: OnHarvest;
  onLog: (a: Extract<NonNullable<AgendaItem['action']>, { kind: 'log' }>) => void; onOpenBed: (bedId: string) => void;
}) {
  const [logged, setLogged] = useState(false);
  const [open, setOpen] = useState(false);
  const [leaving, leave] = useCheckOff();
  const a = it.action;
  const detail = conciseDetail(it.detail);
  const hasDedicatedPrimary = a?.kind === 'water' || a?.kind === 'planted' || a?.kind === 'sown-indoors' || a?.kind === 'harvest' || a?.kind === 'log';
  const menuItems = buildOverflowItems({
    bedId: it.bedId,
    onOpenBed: it.bedId ? () => onOpenBed(it.bedId!) : undefined,
    onMark: (k, d) => leave(() => onMark(k, d)),
    includeDone: a?.kind === 'water' || a?.kind === 'harvest',
  });
  return (
    <li className={`agenda-item p${it.priority} c-${it.category} ${leaving ? 'leaving' : ''}`}>
      {it.plantId ? <PlantIcon className="agenda-icon" id={it.plantId} /> : <span className="agenda-icon" aria-hidden="true">{it.icon}</span>}
      <div className="grow">
        <div className="agenda-row-main">
          <div className="grow">
            <div className="agenda-title">{it.priority === 0 && <Status tone="critical">Urgent</Status>}{it.title}</div>
            {detail && <div className="muted small">{detail}</div>}
          </div>
          <div className="agenda-cta">
            {a?.kind === 'water' && <button className="primary small" disabled={!server || busy} onClick={() => onWater(a.bedId, a.minutes)}>{busy ? 'Starting…' : `Water ${a.minutes} min`}</button>}
            {a?.kind === 'planted' && <button className="primary small" onClick={() => leave(() => onPlanted(a.plantingIds))}>Mark planted</button>}
            {a?.kind === 'sown-indoors' && <button className="primary small" onClick={() => leave(() => onSown(a.plantingIds))}>Sown today</button>}
            {a?.kind === 'harvest' && (logged ? <Status tone="good">Logged</Status> : !open ? (
              <button className="small" onClick={() => setOpen(true)}>Log…</button>
            ) : null)}
            {a?.kind === 'log' && <button className="small" onClick={() => leave(() => onLog(a))}>Done</button>}
            {!hasDedicatedPrimary && <button className="small" onClick={() => leave(() => onMark('done'))}>Done</button>}
            <ActionMenu label={`More actions for ${it.title}`} items={menuItems} />
          </div>
        </div>
        {a?.kind === 'harvest' && open && !logged && (
          <div className="row gap wrap agenda-inline-form">
            <HarvestForm plantId={it.plantId} onSave={(qty, unit) => { onHarvest(a.plantingId, a.bedId, qty, unit); setLogged(true); }}>
              <button className="small link" onClick={() => setOpen(false)}>Cancel</button>
            </HarvestForm>
          </div>
        )}
      </div>
    </li>
  );
}
