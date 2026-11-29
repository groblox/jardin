import { useMemo, useState } from 'react';
import type { SeedPacket } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { NEED_LABEL, SEED_LIFE_YEARS, isSeedOld, seedNeeds, shoppingListText, type SeedNeed } from '../../core/seeds.ts';
import { PLANTS, PLANT_BY_ID } from '../../core/plants.ts';
import { fmtDate, uid } from '../../core/util.ts';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { PlanSection } from '../components/Page.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

const STATUS: Record<SeedNeed['status'], { tone: 'good' | 'warning' | 'critical' | 'info'; label: string }> = {
  have: { tone: 'good', label: 'In seed box' },
  old: { tone: 'warning', label: 'Old seed' },
  need: { tone: 'critical', label: 'Need seed' },
  buy: { tone: 'info', label: 'Buy' },
};

const AMOUNTS: NonNullable<SeedPacket['amount']>[] = ['full', 'half', 'low', 'empty'];

/** Plan: what the season needs (seeds to sow or start, plants and sets to buy), checked against the seed box. */
export function SeedsPanel({ year }: { year: number }) {
  const { garden, update, removeWithUndo } = useGarden();
  const needs = useMemo(() => seedNeeds(garden, year), [garden, year]);
  const [copied, setCopied] = useState(false);
  const [adding, setAddingState] = useState<Partial<SeedPacket> | null>(null);
  const [boxOpen, setBoxOpen] = useState(false);
  const setAdding = (a: Partial<SeedPacket> | null) => {
    setAddingState(a);
    if (a) setBoxOpen(true);
  };
  const seeds = garden.seeds ?? [];

  const copy = async () => {
    const text = shoppingListText(needs, year);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      prompt('Copy the list:', text);
    }
  };
  const short = needs.filter((n) => n.status !== 'have').length;
  const cropCount = new Set(needs.map((n) => n.plantId)).size;
  const summary = needs.length
    ? `${cropCount} crop${cropCount === 1 ? '' : 's'}, ${short ? `${short} to buy` : 'all in seed box'}`
    : 'All sown or in the ground';

  return (
    <PlanSection id="seeds" title={`Seeds & plants for ${year}`} summary={summary} className="seeds-panel">
      {!needs.length ? (
        <p className="muted small">Everything planned for {year} is sown or in the ground already.</p>
      ) : (
        <>
          <div className="row between wrap gap">
            <p className="muted small grow" style={{ margin: 0 }}>
              Enough for the planned squares plus spares, allowing for typical germination and the age of your seed. {short ? `${short} item${short > 1 ? 's' : ''} to buy or check.` : 'Your seed box covers everything.'}
            </p>
            <button className="small no-print" onClick={copy} disabled={!needs.length}>{copied ? 'Copied ✓' : 'Copy shopping list'}</button>
          </div>
          <div className="table-scroll">
            <table className="table stack seeds-table">
              <thead>
                <tr><th>Crop</th><th>How</th><th className="num">Plants</th><th className="num">Seeds</th><th>Have by</th><th>Seed box</th></tr>
              </thead>
              <tbody>
                {needs.map((n) => {
                  const p = PLANT_BY_ID[n.plantId];
                  const st = STATUS[n.status];
                  const pk = n.packets[0];
                  return (
                    <tr key={n.plantId + n.how}>
                      <td className="st-title"><PlantIcon id={n.plantId} /> {p?.name}</td>
                      <td className="st-aside nowrap">{NEED_LABEL[n.how]}</td>
                      <td className="num tabular" data-label="Plants">{n.plants}</td>
                      <td className="num tabular" data-label="Seeds">{n.seeds != null ? `${n.seeds}${n.cells ? ` · ${n.cells} cells` : ''}` : '—'}</td>
                      <td className="tabular nowrap" data-label="By">{fmtDate(n.by)}</td>
                      <td className="st-wide">
                        <Status tone={st.tone}>{st.label}{pk && n.status !== 'buy' ? ` · ${pk.variety ? pk.variety + ' ' : ''}${pk.year ?? ''}` : ''}</Status>
                        {n.note && <span className="muted small block">{n.note}</span>}
                        {(n.status === 'need' || n.status === 'old') && (
                          <button className="link small no-print" onClick={() => setAdding({ plantId: n.plantId, year, amount: 'full' })}>+ Add packet</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <details className="sub-details seed-box" open={boxOpen} onToggle={(e) => setBoxOpen(e.currentTarget.open)}>
        <summary className="small">Seed box ({seeds.filter((s) => s.amount !== 'empty').length} packet{seeds.filter((s) => s.amount !== 'empty').length === 1 ? '' : 's'})</summary>
        {seeds.length > 0 && (
          <ul className="packet-list">
            {[...seeds]
              .sort((a, b) => (PLANT_BY_ID[a.plantId]?.name ?? '').localeCompare(PLANT_BY_ID[b.plantId]?.name ?? '') || (b.year ?? 0) - (a.year ?? 0))
              .map((s) => {
                const p = PLANT_BY_ID[s.plantId];
                const old = isSeedOld(s, year);
                return (
                  <li key={s.id} className={s.amount === 'empty' ? 'empty' : ''}>
                    <PlantIcon id={s.plantId} />
                    <span className="grow">
                      {p?.name ?? s.plantId}{s.variety ? ` · ${s.variety}` : ''} <span className="muted small">{s.year ?? 'year?'}</span>
                      {old && <span className="small"> <Status tone="warning">past its {SEED_LIFE_YEARS[s.plantId] ?? 3}-year life</Status></span>}
                    </span>
                    <select value={s.amount ?? 'full'} aria-label={`Amount left of ${p?.name ?? s.plantId}`} onChange={(e) => update((g) => ({ ...g, seeds: (g.seeds ?? []).map((x) => (x.id === s.id ? { ...x, amount: e.target.value as SeedPacket['amount'] } : x)) }))}>
                      {AMOUNTS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                    <button className="link small no-print" aria-label={`Edit ${p?.name ?? s.plantId} packet`} onClick={() => setAdding({ ...s })}>Edit</button>
                    <button className="link small no-print" aria-label={`Remove ${p?.name ?? s.plantId} packet`} onClick={() => removeWithUndo(`Removed ${p?.name ?? s.plantId}${s.variety ? ` (${s.variety})` : ''} seed packet`, (g) => ({ ...g, seeds: (g.seeds ?? []).filter((x) => x.id !== s.id) }))}>✕</button>
                  </li>
                );
              })}
          </ul>
        )}
        {adding ? (
          <div className="inset-note no-print" role="group" aria-label={adding.id ? 'Edit seed packet' : 'Add a seed packet'}>
            {adding.id && <b className="small">Edit packet</b>}
            <div className="grid2">
              <Field label="Crop">
                <select value={adding.plantId ?? ''} onChange={(e) => setAdding({ ...adding, plantId: e.target.value })}>
                  <option value="">Choose…</option>
                  {[...PLANTS].sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.icon} {p.name}</option>)}
                </select>
              </Field>
              <Field label="Variety"><input value={adding.variety ?? ''} placeholder="e.g. Sungold" onChange={(e) => setAdding({ ...adding, variety: e.target.value })} /></Field>
              <Field label="Packed for (year)"><NumberInput value={adding.year ?? year} min={1990} max={year + 1} onChange={(v) => setAdding({ ...adding, year: Math.round(v) })} /></Field>
              <Field label="Amount">
                <select value={adding.amount ?? 'full'} onChange={(e) => setAdding({ ...adding, amount: e.target.value as SeedPacket['amount'] })}>
                  {AMOUNTS.filter((a) => adding.id || a !== 'empty').map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </Field>
            </div>
            <div className="row gap">
              <button className="primary" disabled={!adding.plantId} onClick={() => {
                // With an id it is a packet from the box being corrected (crop, variety, year or amount); otherwise a new one.
                const pk: SeedPacket = { ...adding, id: adding.id ?? uid('seed'), plantId: adding.plantId!, variety: adding.variety?.trim() || undefined, year: adding.year ?? year, amount: adding.amount ?? 'full' };
                update((g) => ({ ...g, seeds: adding.id ? (g.seeds ?? []).map((x) => (x.id === pk.id ? pk : x)) : [...(g.seeds ?? []), pk] }));
                setAdding(null);
              }}>{adding.id ? 'Save packet' : 'Add packet'}</button>
              <button onClick={() => setAdding(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="small no-print" onClick={() => setAdding({ year, amount: 'full' })}>+ Add a seed packet</button>
        )}
      </details>
    </PlanSection>
  );
}
