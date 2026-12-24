import { HARVEST_UNITS, JOURNAL_KINDS, seasonYields, harvestLb, defaultJournalKind, pickedText, usualUnit } from '../../core/planning/journal.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { JournalEntry } from '../../core/model/types.ts';
import { useGarden } from '../state/garden.tsx';
import { loadLastKind, saveLastKind } from '../prefs.ts';
import { planningYear } from '../../core/planning/schedule.ts';
import { seasonOfDate } from '../../core/planning/occupancy.ts';
import { PLANTS, PLANT_BY_ID } from '../../core/crops/plants.ts';
import { fmtDate, isoDate, parseIso, uid } from '../../core/shared/util.ts';
import { useMediaQuery } from '../hooks.ts';
import { Field, NumberInput } from '../components/Field.tsx';
import { HelpTip, PageHeader, SeasonPicker } from '../components/Page.tsx';
import { Icon } from '../components/Icon.tsx';
import { BottomSheet } from '../components/Overlay.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

type Draft = Omit<JournalEntry, 'id'>;
/** A harvest needs a crop and an amount; anything else needs a note or a crop. */
const entryValid = (d: Draft) => !!d.date && (d.kind === 'harvest' ? !!d.plantId && (d.qty ?? 0) > 0 : !!d.text?.trim() || !!d.plantId);

/** The fields of a journal entry: the same form adds a new entry and edits an existing one in place. */
function EntryFields<T extends Draft>({ value, onChange, crops, onKind }: { value: T; onChange: (v: T) => void; crops: string[]; onKind?: (k: JournalEntry['kind']) => void }) {
  const { garden } = useGarden();
  const unit = value.unit ?? usualUnit(garden, value.plantId);
  const ids = crops.length ? (value.plantId && !crops.includes(value.plantId) ? [...crops, value.plantId] : crops) : PLANTS.map((p) => p.id);
  return (
    <>
      <div className="grid2">
        <Field label="Date"><input type="date" value={value.date} onChange={(e) => e.target.value && onChange({ ...value, date: e.target.value })} /></Field>
        <Field label="Type">
          <select value={value.kind} onChange={(e) => {
            const kind = e.target.value as JournalEntry['kind'];
            onKind?.(kind);
            onChange({ ...value, kind, ...(kind === 'harvest' ? { qty: value.qty ?? 1 } : {}) });
          }}>
            {JOURNAL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.icon} {k.label}</option>)}
          </select>
        </Field>
        <Field label="Bed">
          <select value={value.bedId ?? ''} onChange={(e) => onChange({ ...value, bedId: e.target.value || undefined })}>
            <option value="">—</option>
            {garden.beds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
        <Field label="Crop">
          <select value={value.plantId ?? ''} onChange={(e) => onChange({ ...value, plantId: e.target.value || undefined })}>
            <option value="">—</option>
            {ids.map((c) => PLANT_BY_ID[c]).filter(Boolean).map((p) => <option key={p.id} value={p.id}>{p.icon} {p.name}</option>)}
          </select>
        </Field>
      </div>
      {value.kind === 'harvest' && (
        <Field label="Amount">
          <span className="row gap">
            <NumberInput value={value.qty ?? 0} min={0} step={0.25} onChange={(v) => onChange({ ...value, qty: v })} />
            <select value={unit} onChange={(e) => onChange({ ...value, unit: e.target.value as JournalEntry['unit'] })} aria-label="Unit">
              {HARVEST_UNITS.map((u) => <option key={u}>{u}</option>)}
            </select>
          </span>
        </Field>
      )}
      <Field label="Notes"><input value={value.text ?? ''} onChange={(e) => onChange({ ...value, text: e.target.value })} placeholder="What you saw or did" /></Field>
    </>
  );
}

export function JournalView() {
  const { garden, update, removeWithUndo, urlSeason, urlSeasonRef, todayDate: today } = useGarden();
  const isMobile = useMediaQuery('(max-width: 900px)');
  const maxYear = planningYear(garden.site, today);
  const [season, setSeason] = useState(() => (urlSeason != null && urlSeason <= maxYear ? urlSeason : seasonOfDate(garden.site, today)));
  const seenUrl = useRef(urlSeasonRef.current);
  useEffect(() => {
    const now = urlSeasonRef.current;
    if (now === seenUrl.current) return;
    seenUrl.current = now;
    if (now != null && now <= maxYear) setSeason(now);
  }, [urlSeason]); // eslint-disable-line react-hooks/exhaustive-deps

  const [newOpen, setNewOpen] = useState(false);
  const [filterKind, setFilterKind] = useState<string>('');
  const [filterBed, setFilterBed] = useState<string>('');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Draft>(() => ({ date: isoDate(today), kind: defaultJournalKind(garden, isoDate(today), loadLastKind()), qty: 1 }));
  const [editing, setEditing] = useState<JournalEntry | null>(null);

  const yields = useMemo(() => seasonYields(garden, season).filter((y) => y.expectedLb > 0 || pickedText(y)), [garden, season]);
  const [allYields, setAllYields] = useState(false);
  const YIELD_ROWS = 8;
  const shownYields = useMemo(() => {
    const ordered = [...yields].sort((a, b) => Number(!!pickedText(b)) - Number(!!pickedText(a)));
    return allYields ? ordered : ordered.slice(0, YIELD_ROWS);
  }, [yields, allYields]);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = (e: JournalEntry) =>
    [e.text, PLANT_BY_ID[e.plantId ?? '']?.name, garden.beds.find((b) => b.id === e.bedId)?.name, JOURNAL_KINDS.find((k) => k.id === e.kind)?.label, e.date]
      .filter(Boolean).join(' ').toLowerCase();
  const entries = garden.journal
    .filter((e) => (words.length ? words.every((w) => haystack(e).includes(w)) : seasonOfDate(garden.site, parseIso(e.date)) === season))
    .filter((e) => !filterKind || e.kind === filterKind)
    .filter((e) => !filterBed || e.bedId === filterBed)
    .sort((a, b) => b.date.localeCompare(a.date));
  const totalLb = garden.journal.filter((e) => seasonOfDate(garden.site, parseIso(e.date)) === season).reduce((s, e) => s + (harvestLb(e) ?? 0), 0);
  const expectedLb = yields.reduce((s, y) => s + y.expectedLb, 0);
  const area = garden.beds.reduce((s, b) => s + b.widthFt * b.lengthFt, 0);
  const crops = [...new Set(garden.beds.flatMap((b) => b.plantings.map((p) => p.plantId)))];

  const save = () => {
    const e: JournalEntry = { id: uid('j'), ...draft, unit: draft.unit ?? usualUnit(garden, draft.plantId), text: draft.text?.trim() || undefined };
    if (e.kind !== 'harvest') {
      delete e.qty;
      delete e.unit;
    }
    update((g) => ({ ...g, journal: [...g.journal, e] }));
    setDraft({ ...draft, unit: undefined, text: '' });
    setNewOpen(false);
  };
  const saveEdit = () => {
    if (!editing) return;
    const e: JournalEntry = { ...editing, unit: editing.unit ?? usualUnit(garden, editing.plantId), text: editing.text?.trim() || undefined };
    if (e.kind !== 'harvest') {
      delete e.qty;
      delete e.unit;
    } else e.unit = e.unit ?? 'lb';
    const was = garden.journal.find((x) => x.id === e.id);
    if (was && (was.plantId !== e.plantId || was.bedId !== e.bedId)) delete e.plantingId;
    update((g) => ({ ...g, journal: g.journal.map((x) => (x.id === e.id ? e : x)) }));
    setEditing(null);
  };

  const exportCsv = () => {
    const rows = [['date', 'kind', 'bed', 'crop', 'qty', 'unit', 'note']];
    for (const e of [...garden.journal].sort((a, b) => a.date.localeCompare(b.date)))
      rows.push([e.date, e.kind, garden.beds.find((b) => b.id === e.bedId)?.name ?? '', PLANT_BY_ID[e.plantId ?? '']?.name ?? '', e.qty?.toString() ?? '', e.unit ?? '', e.text ?? '']);
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'garden-journal.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const newEntryBody = (
    <div className="col gap">
      <EntryFields value={draft} onChange={setDraft} crops={crops} onKind={saveLastKind} />
      <div className="row gap wrap">
        <button className="primary" onClick={save} disabled={!entryValid(draft)}>Add entry</button>
        <button type="button" onClick={() => setNewOpen(false)}>Cancel</button>
      </div>
    </div>
  );

  return (
    <div className="view journal-view">
      <PageHeader
        title="Journal"
        actions={
          <>
            <SeasonPicker year={season} onChange={setSeason} label={isMobile ? '' : 'season'} max={maxYear} />
            <button className="primary small with-icon" onClick={() => setNewOpen((o) => !o)}>
              <Icon name="plus" size={15} /> New
            </button>
            <button className="small with-icon" onClick={exportCsv} title="Export journal as CSV" aria-label="Export CSV">
              <Icon name="download" size={15} /> <span className="journal-csv-label">Export CSV</span>
            </button>
          </>
        }
      />

      {isMobile ? (
        <BottomSheet open={newOpen} onClose={() => setNewOpen(false)} title="New entry">
          {newEntryBody}
        </BottomSheet>
      ) : null}

      <div className="journal-layout">
        <div className="col">
          {!isMobile && newOpen && (
            <section className="card journal-new-panel">
              <div className="card-head">
                <h3>New entry</h3>
                <button type="button" className="link small" onClick={() => setNewOpen(false)}>Close</button>
              </div>
              {newEntryBody}
            </section>
          )}

          <section className="section">
            <div className="section-head">
              <h3>{words.length ? `${entries.length} match${entries.length === 1 ? '' : 'es'} in all seasons` : `Entries · ${entries.length}`}</h3>
            </div>
            <div className="journal-filters">
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search notes, crops, beds…" aria-label="Search the journal" />
              <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} aria-label="Filter type">
                <option value="">All types</option>
                {JOURNAL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
              <select value={filterBed} onChange={(e) => setFilterBed(e.target.value)} aria-label="Filter bed">
                <option value="">All beds</option>
                {garden.beds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            {entries.length === 0 && (
              <p className="muted small">{words.length ? 'Nothing in the journal matches.' : `No entries yet for ${season}. Tap + New or log harvests from Today or Beds.`}</p>
            )}
            <ul className="journal-list hairline-list">
              {entries.map((e) => {
                const k = JOURNAL_KINDS.find((x) => x.id === e.kind);
                if (editing?.id === e.id) {
                  return (
                    <li key={e.id} className="editing">
                      <div className="journal-edit" role="group" aria-label={`Edit ${k?.label.toLowerCase() ?? 'journal'} entry from ${fmtDate(e.date)}`}>
                        <EntryFields value={editing} onChange={setEditing} crops={crops} />
                        <div className="row gap wrap">
                          <button className="primary small" onClick={saveEdit} disabled={!entryValid(editing)}>Save changes</button>
                          <button className="small" onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={e.id}>
                    <span className="tabular muted small">{fmtDate(e.date, words.length ? { month: 'short', day: 'numeric', year: 'numeric' } : undefined)}</span>
                    <span aria-hidden="true">{k?.icon}</span>
                    <span className="grow">
                      <b>{k?.label}</b>
                      {e.plantId && <> · {PLANT_BY_ID[e.plantId]?.name}</>}
                      {e.bedId && <span className="muted"> · {garden.beds.find((b) => b.id === e.bedId)?.name}</span>}
                      {e.kind === 'harvest' && e.qty != null && <> · <b className="tabular">{e.qty} {e.unit}</b></>}
                      {e.text && <span className="block small muted">{e.text}</span>}
                    </span>
                    <button className="link small" onClick={() => setEditing({ ...e })} aria-label={`Edit ${k?.label.toLowerCase() ?? 'journal'} entry from ${fmtDate(e.date)}`}>Edit</button>
                    <button className="link small" onClick={() => removeWithUndo(`Deleted ${k?.label.toLowerCase() ?? 'journal'} entry from ${fmtDate(e.date)}`, (g) => ({ ...g, journal: g.journal.filter((x) => x.id !== e.id) }))} aria-label="Delete entry">✕</button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <aside className="side-col">
          <section className="section">
            <div className="section-head">
              <div className="row gap">
                <h3>Harvest {season}</h3>
                <HelpTip label="About harvest bars">
                  <p>Bars show harvested weight against typical home-garden yields for your plan. Counts and bunches are listed alongside but not weighed.</p>
                </HelpTip>
              </div>
            </div>
            <dl className="metric-row metric-row-2">
              <div className="metric-item">
                <dt>Harvested</dt>
                <dd className="tabular">{totalLb.toFixed(1)} lb</dd>
                {area > 0 && <span className="metric-sub muted tabular">{(totalLb / area).toFixed(2)} lb/sq ft</span>}
              </div>
              <div className="metric-item">
                <dt>Plan expects</dt>
                <dd className="tabular">{expectedLb.toFixed(0)} lb</dd>
                <span className="metric-sub muted">typical yield</span>
              </div>
            </dl>
            {yields.length > 0 && (
              <ul className="yield-list" aria-label="Harvested versus expected by crop">
                {shownYields.map((y) => {
                  const p = PLANT_BY_ID[y.plantId];
                  const max = Math.max(y.expectedLb, y.harvestedLb, 0.01);
                  return (
                    <li key={y.plantId}>
                      <div className="row between small"><span><PlantIcon id={p?.id} /> {p?.name ?? y.plantId}</span><span className="tabular">{pickedText(y) || '0'} / {y.expectedLb.toFixed(1)} lb</span></div>
                      <div className="yield-track"><div className="yield-fill" style={{ width: `${Math.min(100, (y.harvestedLb / max) * 100)}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
            )}
            {yields.length > YIELD_ROWS && (
              <button className="link small" onClick={() => setAllYields((v) => !v)}>
                {allYields ? 'Show fewer' : `Show all ${yields.length} crops`}
              </button>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
