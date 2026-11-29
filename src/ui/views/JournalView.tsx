import { useEffect, useMemo, useRef, useState } from 'react';
import type { JournalEntry } from '../../core/types.ts';
import { useGarden } from '../store.tsx';
import { JOURNAL_KINDS, seasonYields, harvestLb, defaultJournalKind } from '../../core/journal.ts';
import { loadLastKind, saveLastKind } from '../prefs.ts';
import { planningYear } from '../../core/schedule.ts';
import { seasonOfDate } from '../../core/succession.ts';
import { PLANTS, PLANT_BY_ID } from '../../core/plants.ts';
import { fmtDate, isoDate, parseIso, uid } from '../../core/util.ts';
import { Stat } from '../components/Chart.tsx';
import { Field, NumberInput } from '../components/Field.tsx';
import { PageHeader, SeasonPicker } from '../components/Page.tsx';
import { Icon } from '../components/Icon.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

type Draft = Omit<JournalEntry, 'id'>;
const UNITS = ['lb', 'oz', 'kg', 'g', 'count', 'bunch'] as const;
/** A harvest needs a crop and an amount; anything else needs a note or a crop. */
const entryValid = (d: Draft) => !!d.date && (d.kind === 'harvest' ? !!d.plantId && (d.qty ?? 0) > 0 : !!d.text?.trim() || !!d.plantId);

/** The fields of a journal entry: the same form adds a new entry and edits an existing one in place. */
function EntryFields<T extends Draft>({ value, onChange, crops, onKind }: { value: T; onChange: (v: T) => void; crops: string[]; onKind?: (k: JournalEntry['kind']) => void }) {
  const { garden } = useGarden();
  // The crops in the plan, plus this entry's own crop if it has since left the plan.
  const ids = crops.length ? (value.plantId && !crops.includes(value.plantId) ? [...crops, value.plantId] : crops) : PLANTS.map((p) => p.id);
  return (
    <>
      <div className="grid3">
        <Field label="Date"><input type="date" value={value.date} onChange={(e) => e.target.value && onChange({ ...value, date: e.target.value })} /></Field>
        <Field label="Type">
          <select value={value.kind} onChange={(e) => {
            const kind = e.target.value as JournalEntry['kind'];
            onKind?.(kind);
            onChange({ ...value, kind, ...(kind === 'harvest' ? { qty: value.qty ?? 1, unit: value.unit ?? 'lb' } : {}) });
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
        {value.kind === 'harvest' && (
          <Field label="Amount">
            <span className="row gap">
              <NumberInput value={value.qty ?? 0} min={0} step={0.25} onChange={(v) => onChange({ ...value, qty: v })} />
              <select value={value.unit ?? 'lb'} onChange={(e) => onChange({ ...value, unit: e.target.value as JournalEntry['unit'] })} aria-label="Unit">
                {UNITS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </span>
          </Field>
        )}
      </div>
      <Field label="Notes"><input value={value.text ?? ''} onChange={(e) => onChange({ ...value, text: e.target.value })} placeholder="What you saw or did" /></Field>
    </>
  );
}

export function JournalView() {
  const { garden, update, removeWithUndo, urlSeason, urlSeasonRef, todayDate: today } = useGarden();
  const maxYear = planningYear(garden.site, today);
  const [season, setSeason] = useState(() => (urlSeason != null && urlSeason <= maxYear ? urlSeason : seasonOfDate(garden.site, today)));
  // A season chosen elsewhere since this page was last shown (Plan's "View in Journal", or just browsing
  // Beds and Plan) is shown here too, when the journal has that season. The page stays mounted between
  // visits, so this can't be left to the first render; and it never writes the address, so nothing loops.
  const seenUrl = useRef(urlSeasonRef.current);
  useEffect(() => {
    const now = urlSeasonRef.current;
    if (now === seenUrl.current) return;
    seenUrl.current = now;
    if (now != null && now <= maxYear) setSeason(now);
  }, [urlSeason]); // eslint-disable-line react-hooks/exhaustive-deps
  const [filterKind, setFilterKind] = useState<string>('');
  const [filterBed, setFilterBed] = useState<string>('');
  const [search, setSearch] = useState('');
  // A new entry starts as the type you used last; before that a harvest while something is growing, else a note.
  const [draft, setDraft] = useState<Draft>(() => ({ date: isoDate(today), kind: defaultJournalKind(garden, isoDate(today), loadLastKind()), qty: 1, unit: 'lb' }));
  /** The entry being changed in place in the list (a working copy; nothing is saved until Save changes). */
  const [editing, setEditing] = useState<JournalEntry | null>(null);

  const yields = useMemo(() => seasonYields(garden, season).filter((y) => y.expectedLb > 0 || y.harvestedLb > 0), [garden, season]);
  // A long column of "0.0 / 45 lb" says little: crops with a harvest first, the top few, the rest on request.
  const [allYields, setAllYields] = useState(false);
  const YIELD_ROWS = 8;
  const shownYields = useMemo(() => {
    const ordered = [...yields].sort((a, b) => Number(b.harvestedLb > 0 || !!b.harvestedCount) - Number(a.harvestedLb > 0 || !!a.harvestedCount));
    return allYields ? ordered : ordered.slice(0, YIELD_ROWS);
  }, [yields, allYields]);
  // A search spans every season ("when did I last see squash bugs?"); without one, show the chosen season.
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
  const area = garden.beds.reduce((s, b) => s + b.widthFt * b.lengthFt, 0);
  const crops = [...new Set(garden.beds.flatMap((b) => b.plantings.map((p) => p.plantId)))];

  const save = () => {
    const e: JournalEntry = { id: uid('j'), ...draft, text: draft.text?.trim() || undefined };
    if (e.kind !== 'harvest') {
      delete e.qty;
      delete e.unit;
    }
    update((g) => ({ ...g, journal: [...g.journal, e] }));
    setDraft({ ...draft, text: '' });
  };
  const saveEdit = () => {
    if (!editing) return;
    const e: JournalEntry = { ...editing, text: editing.text?.trim() || undefined };
    if (e.kind !== 'harvest') {
      delete e.qty;
      delete e.unit;
    } else e.unit = e.unit ?? 'lb';
    // A harvest logged from a square stays tied to that planting only while it is still the same crop and bed.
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

  return (
    <div className="view journal-view">
      <PageHeader title="Journal" sub="Harvests, sightings, treatments and notes"
        actions={<>
          <SeasonPicker year={season} onChange={setSeason} max={planningYear(garden.site, today)} />
          <button className="with-icon" onClick={exportCsv}><Icon name="download" size={16} /> Export CSV</button>
        </>} />

      <div className="journal-layout">
        <div className="col">
          <section className="card">
            <h3>New entry</h3>
            <EntryFields value={draft} onChange={setDraft} crops={crops} onKind={saveLastKind} />
            <button className="primary" onClick={save} disabled={!entryValid(draft)}>Add entry</button>
          </section>

          <section className="card">
            <div className="row between wrap gap">
              <h3>{words.length ? `${entries.length} match${entries.length === 1 ? '' : 'es'} in all seasons` : 'Entries'}</h3>
              <span className="row gap wrap">
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search notes, crops, beds…" aria-label="Search the journal" />
                <select value={filterKind} onChange={(e) => setFilterKind(e.target.value)} aria-label="Filter type">
                  <option value="">All types</option>
                  {JOURNAL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
                <select value={filterBed} onChange={(e) => setFilterBed(e.target.value)} aria-label="Filter bed">
                  <option value="">All beds</option>
                  {garden.beds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </span>
            </div>
            {entries.length === 0 && <p className="muted">{words.length ? 'Nothing in the journal matches.' : `No entries yet for ${season}. Harvests logged from Today or Beds show up here.`}</p>}
            <ul className="journal-list">
              {entries.map((e) => {
                const k = JOURNAL_KINDS.find((x) => x.id === e.kind);
                if (editing?.id === e.id) {
                  return (
                    <li key={e.id} className="editing">
                      <div className="journal-edit" role="group" aria-label={`Edit ${k?.label.toLowerCase() ?? 'journal'} entry from ${fmtDate(e.date)}`}>
                        <EntryFields value={editing} onChange={setEditing} crops={crops} />
                        <div className="row gap wrap">
                          <button className="primary" onClick={saveEdit} disabled={!entryValid(editing)}>Save changes</button>
                          <button onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={e.id}>
                    <span className="tabular muted">{fmtDate(e.date, words.length ? { month: 'short', day: 'numeric', year: 'numeric' } : undefined)}</span>
                    <span aria-hidden="true">{k?.icon}</span>
                    <span className="grow">
                      <b>{k?.label}</b>
                      {e.plantId && <> · {PLANT_BY_ID[e.plantId]?.name}</>}
                      {e.bedId && <span className="muted"> · {garden.beds.find((b) => b.id === e.bedId)?.name}</span>}
                      {e.kind === 'harvest' && e.qty != null && <> · <b className="tabular">{e.qty} {e.unit}</b></>}
                      {e.text && <span className="block small">{e.text}</span>}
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
          <section className="card">
            <h3>Harvest {season}</h3>
            <div className="stats">
              <Stat label="Harvested" value={`${totalLb.toFixed(1)} lb`} sub={area ? `${(totalLb / area).toFixed(2)} lb per sq ft of bed` : undefined} />
              <Stat label="Plan expects" value={`${yields.reduce((s, y) => s + y.expectedLb, 0).toFixed(0)} lb`} sub="typical home-garden yields" />
            </div>
            {yields.length > 0 && (
              <ul className="yield-list" aria-label="Harvested versus expected by crop">
                {shownYields.map((y) => {
                  const p = PLANT_BY_ID[y.plantId];
                  const max = Math.max(y.expectedLb, y.harvestedLb, 0.01);
                  return (
                    <li key={y.plantId}>
                      <div className="row between small"><span><PlantIcon id={p?.id} /> {p?.name}</span><span className="tabular">{y.harvestedLb.toFixed(1)}{y.harvestedCount ? ` lb + ${y.harvestedCount} ct` : ''} / {y.expectedLb.toFixed(1)} lb</span></div>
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
            <p className="muted small">Bars show harvested weight against the plan’s typical yield. Counts and bunches are listed but not weighed.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
