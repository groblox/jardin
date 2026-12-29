import { useEffect, useMemo, useRef, useState } from 'react';
import type { GerminationTest, SeedPacket } from '../../core/model/types.ts';
import { useGarden } from '../state/garden.tsx';
import { GERM_REPLACE_BELOW, GERM_TEST_MONTHS, NEED_LABEL, SEED_LIFE_YEARS, currentTest, germinationError, germinationLabel, loggedTest, packetCondition, packetsToReplace, seedNeeds, shoppingListText, sowingAsOf, type SeedNeed } from '../../core/planning/seeds.ts';
import { PLANTS, PLANT_BY_ID } from '../../core/crops/plants.ts';
import { fmtDate, isoDate, uid } from '../../core/shared/util.ts';
import { Field, NumberInput, Status } from '../components/Field.tsx';
import { PlanSection } from '../components/Page.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';
import { PlantGuideDisclosure } from '../components/PlantGuide.tsx';

const STATUS: Record<SeedNeed['status'], { tone: 'good' | 'warning' | 'critical' | 'info'; label: string }> = {
  have: { tone: 'good', label: 'In seed box' },
  old: { tone: 'warning', label: 'Old seed' },
  replace: { tone: 'critical', label: 'Replace seed' },
  need: { tone: 'critical', label: 'Need seed' },
  buy: { tone: 'info', label: 'Buy' },
};

const AMOUNTS: NonNullable<SeedPacket['amount']>[] = ['full', 'half', 'low', 'empty'];

/** The test fields as typed, so an impossible value is shown and refused rather than silently adjusted. */
interface TestDraft {
  date: string;
  tested: string;
  sprouted: string;
}

const count = (text: string) => (text.trim() === '' ? NaN : Number(text));
const toTest = (d: TestDraft): GerminationTest => ({ date: d.date, tested: count(d.tested), sprouted: count(d.sprouted) });

/** Plan: what the season needs (seeds to sow or start, plants and sets to buy), checked against the seed box. */
export function SeedsPanel({ year }: { year: number }) {
  const { garden, update, removeWithUndo, todayDate } = useGarden();
  const needs = useMemo(() => seedNeeds(garden, year, todayDate), [garden, year, todayDate]);
  const replace = useMemo(() => packetsToReplace(garden, needs, year, todayDate), [garden, needs, year, todayDate]);
  const [copied, setCopied] = useState(false);
  const [adding, setAddingState] = useState<Partial<SeedPacket> | null>(null);
  const [boxOpen, setBoxOpen] = useState(false);
  const [testDraft, setTestDraft] = useState<TestDraft | null>(null);
  // The form can open far from the button that asked for it (a row of the table above): bring it into
  // view with the focus on the field to fill, and put the focus back when it closes.
  const formRef = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [formSeq, setFormSeq] = useState(0);
  const focusField = useRef<'crop' | 'test'>('crop');
  useEffect(() => {
    const form = formRef.current;
    if (!formSeq || !form) return;
    form.scrollIntoView({ block: 'nearest' });
    form.querySelector<HTMLElement>(`[data-field='${focusField.current}'] :is(select, input)`)?.focus({ preventScroll: true });
  }, [formSeq]);
  const closeForm = () => {
    setAddingState(null);
    requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : addButton.current)?.focus({ preventScroll: true }));
  };
  const setAdding = (a: Partial<SeedPacket> | null) => {
    setAddingState(a);
    if (a) setBoxOpen(true);
  };
  const blankTest = (): TestDraft => ({ date: isoDate(todayDate), tested: '10', sprouted: '' });
  /** Open the packet form; `withTest` starts a germination test if the packet has none. */
  const openPacket = (a: Partial<SeedPacket>, withTest = false) => {
    opener.current = document.activeElement as HTMLElement | null;
    focusField.current = withTest ? 'test' : 'crop';
    setFormSeq((n) => n + 1);
    const t = a.germination;
    setTestDraft(t ? { date: t.date, tested: String(t.tested), sprouted: String(t.sprouted) } : withTest ? blankTest() : null);
    setAdding(a);
  };
  const testError = testDraft && germinationError(toTest(testDraft), todayDate);
  const seeds = garden.seeds ?? [];

  const copy = async () => {
    const text = shoppingListText(needs, year, replace, todayDate);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      prompt('Copy the list:', text);
    }
  };
  const short = needs.filter((n) => n.status !== 'have').length + replace.length;
  const cropCount = new Set(needs.map((n) => n.plantId)).size;
  const summary = needs.length
    ? `${cropCount} crop${cropCount === 1 ? '' : 's'}, ${short ? `${short} to buy` : 'all in seed box'}`
    : replace.length
      ? `${replace.length} packet${replace.length === 1 ? '' : 's'} to replace`
      : 'All sown or in the ground';
  const copyButton = <button className="small no-print" onClick={copy}>{copied ? 'Copied ✓' : 'Copy shopping list'}</button>;

  return (
    <PlanSection id="seeds" title={`Seeds & plants for ${year}`} summary={summary} className="seeds-panel">
      {!needs.length ? (
        <p className="muted small">Everything planned for {year} is sown or in the ground already.</p>
      ) : (
        <>
          <div className="row between wrap gap">
            <p className="muted small grow" style={{ margin: 0 }}>
              Enough for the planned squares plus spares, allowing for typical germination and the age of your seed, or your germination test. {short ? `${short} item${short > 1 ? 's' : ''} to buy or check.` : 'Your seed box covers everything.'}
            </p>
            {copyButton}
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
                        {(n.status === 'need' || n.status === 'old' || n.status === 'replace') && (
                          <button className="link small no-print" onClick={() => openPacket({ plantId: n.plantId, year, amount: 'full' })}>+ Add packet</button>
                        )}
                        {n.status === 'old' && pk && (
                          <button className="link small no-print" onClick={() => openPacket({ ...pk }, true)}>Log test</button>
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

      {replace.length > 0 && (
        <div className="row between wrap gap">
          <p className="small grow" style={{ margin: 0 }}>
            <Status tone="critical">Replace</Status>
            {replace.map((pk) => `${PLANT_BY_ID[pk.plantId]?.name ?? pk.plantId}${pk.variety ? ` (${pk.variety})` : ''}, tested ${germinationLabel(loggedTest(pk)!, todayDate)}`).join('; ')}
          </p>
          {!needs.length && copyButton}
        </div>
      )}

      <details className="sub-details seed-box" open={boxOpen} onToggle={(e) => setBoxOpen(e.currentTarget.open)}>
        <summary className="small">Seed box ({seeds.filter((s) => s.amount !== 'empty').length} packet{seeds.filter((s) => s.amount !== 'empty').length === 1 ? '' : 's'})</summary>
        {seeds.length > 0 && (
          <ul className="packet-list">
            {[...seeds]
              .sort((a, b) => (PLANT_BY_ID[a.plantId]?.name ?? '').localeCompare(PLANT_BY_ID[b.plantId]?.name ?? '') || (b.year ?? 0) - (a.year ?? 0))
              .map((s) => {
                const p = PLANT_BY_ID[s.plantId];
                // Judge a test as of the day this crop's seed goes in, like the table above.
                const asOf = sowingAsOf(needs.find((n) => n.seeds != null && n.plantId === s.plantId)?.by, todayDate);
                const condition = s.amount === 'empty' ? 'ok' : packetCondition(s, year, asOf);
                const test = loggedTest(s);
                return (
                  <li key={s.id} className={s.amount === 'empty' ? 'empty' : ''}>
                    <PlantIcon id={s.plantId} />
                    <span className="grow">
                      {p?.name ?? s.plantId}{s.variety ? ` · ${s.variety}` : ''} <span className="muted small">{s.year ?? 'year?'}</span>
                      {condition === 'old' && <span className="small"> <Status tone="warning">past its {SEED_LIFE_YEARS[s.plantId] ?? 3}-year life</Status></span>}
                      {condition === 'replace' && <span className="small"> <Status tone="critical">replace</Status></span>}
                      {test && (
                        <span className="muted small block">
                          Germination {germinationLabel(test, todayDate)}{currentTest(s, asOf) ? '' : ` — over ${GERM_TEST_MONTHS} months old by sowing time, not counted`}
                        </span>
                      )}
                    </span>
                    <select value={s.amount ?? 'full'} aria-label={`Amount left of ${p?.name ?? s.plantId}`} onChange={(e) => update((g) => ({ ...g, seeds: (g.seeds ?? []).map((x) => (x.id === s.id ? { ...x, amount: e.target.value as SeedPacket['amount'] } : x)) }))}>
                      {AMOUNTS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                    <button className="link small no-print" aria-label={`Edit ${p?.name ?? s.plantId} packet`} onClick={() => openPacket({ ...s })}>Edit</button>
                    <button className="link small no-print" aria-label={`Remove ${p?.name ?? s.plantId} packet`} onClick={() => removeWithUndo(`Removed ${p?.name ?? s.plantId}${s.variety ? ` (${s.variety})` : ''} seed packet`, (g) => ({ ...g, seeds: (g.seeds ?? []).filter((x) => x.id !== s.id) }))}>✕</button>
                  </li>
                );
              })}
          </ul>
        )}
        {adding ? (
          <div
            ref={formRef}
            className="inset-note no-print"
            role="group"
            aria-label={adding.id ? 'Edit seed packet' : 'Add a seed packet'}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeForm(); } }}
          >
            {adding.id && <b className="small">Edit packet</b>}
            <div className="grid2">
              <div data-field="crop"><Field label="Crop">
                <select value={adding.plantId ?? ''} onChange={(e) => setAdding({ ...adding, plantId: e.target.value })}>
                  <option value="">Choose…</option>
                  {[...PLANTS].sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.icon} {p.name}</option>)}
                </select>
              </Field></div>
              <Field label="Variety"><input value={adding.variety ?? ''} placeholder="e.g. Sungold" onChange={(e) => setAdding({ ...adding, variety: e.target.value })} /></Field>
              <Field label="Packed for (year)"><NumberInput value={adding.year ?? year} min={1990} max={year + 1} onChange={(v) => setAdding({ ...adding, year: Math.round(v) })} /></Field>
              <Field label="Amount">
                <select value={adding.amount ?? 'full'} onChange={(e) => setAdding({ ...adding, amount: e.target.value as SeedPacket['amount'] })}>
                  {AMOUNTS.filter((a) => adding.id || a !== 'empty').map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </Field>
            </div>
            {testDraft ? (
              <div role="group" aria-label="Germination test">
                <b className="small">Germination test</b>
                <div className="grid2 stack-phone">
                  <Field label="Tested on"><input type="date" value={testDraft.date} max={isoDate(todayDate)} onChange={(e) => setTestDraft({ ...testDraft, date: e.target.value })} /></Field>
                  <Field label="Seeds tested"><input type="number" inputMode="numeric" min={1} step={1} value={testDraft.tested} onChange={(e) => setTestDraft({ ...testDraft, tested: e.target.value })} /></Field>
                  <div data-field="test"><Field label="Seeds sprouted"><input type="number" inputMode="numeric" min={0} step={1} value={testDraft.sprouted} onChange={(e) => setTestDraft({ ...testDraft, sprouted: e.target.value })} /></Field></div>
                </div>
                <p className="small" role="status" style={{ margin: '6px 0' }}>
                  {testError ?? `${germinationLabel(toTest(testDraft), todayDate)}: ${Math.round((count(testDraft.sprouted) / count(testDraft.tested)) * 100)}% sprouted.`}
                </p>
                <p className="muted small" style={{ margin: 0 }}>
                  Used for seed counts for {GERM_TEST_MONTHS} months. Under {GERM_REPLACE_BELOW * 100}% the packet is listed for replacement.
                </p>
                <button className="link small" onClick={() => setTestDraft(null)}>Clear test</button>
              </div>
            ) : (
              <div><button className="link small" onClick={() => setTestDraft(blankTest())}>+ Add germination test</button></div>
            )}
            {adding.plantId && PLANT_BY_ID[adding.plantId] && (
              <PlantGuideDisclosure
                plant={PLANT_BY_ID[adding.plantId]}
                summary={`Growing guide for ${PLANT_BY_ID[adding.plantId].name}`}
              />
            )}
            <div className="row gap">
              <button className="primary" disabled={!adding.plantId || !!testError} onClick={() => {
                // With an id it is a packet from the box being corrected (crop, variety, year, amount or test); otherwise a new one.
                const pk: SeedPacket = { ...adding, id: adding.id ?? uid('seed'), plantId: adding.plantId!, variety: adding.variety?.trim() || undefined, year: adding.year ?? year, amount: adding.amount ?? 'full', germination: testDraft ? toTest(testDraft) : undefined };
                update((g) => ({ ...g, seeds: adding.id ? (g.seeds ?? []).map((x) => (x.id === pk.id ? pk : x)) : [...(g.seeds ?? []), pk] }));
                closeForm();
              }}>{adding.id ? 'Save packet' : 'Add packet'}</button>
              <button onClick={closeForm}>Cancel</button>
            </div>
          </div>
        ) : (
          <button ref={addButton} className="small no-print" onClick={() => openPacket({ year, amount: 'full' })}>+ Add a seed packet</button>
        )}
      </details>
    </PlanSection>
  );
}
