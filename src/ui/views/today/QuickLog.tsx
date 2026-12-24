// Jot a note without leaving the page.
import { useState } from 'react';
import type { JournalEntry } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { fmtDate, uid } from '../../../core/shared/util.ts';
import { JOURNAL_KINDS, defaultJournalKind } from '../../../core/planning/journal.ts';
import { loadLastKind, saveLastKind } from '../../prefs.ts';

export function QuickLog({ date }: { date: string }) {
  const { garden, update, setTab } = useGarden();
  // The type used last (never a harvest here: that needs an amount, see the Journal).
  const [kind, setKind] = useState<JournalEntry['kind']>(() => defaultJournalKind(garden, date, loadLastKind(), false));
  const [bedId, setBedId] = useState('');
  const [text, setText] = useState('');
  // One line until it is used: the type and bed pickers and the recent notes appear once the box has focus,
  // and fold away again when focus leaves with nothing typed. The input itself never moves.
  const [open, setOpen] = useState(false);
  const recent = [...garden.journal].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  return (
    <section className={`section quicknote ${open ? 'open' : 'idle'}`} aria-label="Quick note"
      onFocus={() => setOpen(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !text.trim()) setOpen(false); }}>
      <form className="quicklog" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        update((g) => ({ ...g, journal: [...g.journal, { id: uid('j'), date, kind, bedId: bedId || undefined, text: text.trim() }] }));
        setText('');
      }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={open ? 'Aphids on kale, ladybugs arrived, mulched paths…' : '+ Jot a garden note…'} aria-label="Quick note" />
        {open && (
          <>
            <select value={kind} onChange={(e) => { const k = e.target.value as JournalEntry['kind']; saveLastKind(k); setKind(k); }} aria-label="Entry type">
              {JOURNAL_KINDS.filter((k) => k.id !== 'harvest').map((k) => <option key={k.id} value={k.id}>{k.icon} {k.label}</option>)}
            </select>
            <select value={bedId} onChange={(e) => setBedId(e.target.value)} aria-label="Bed">
              <option value="">Whole garden</option>
              {garden.beds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <button type="submit" className="primary" disabled={!text.trim()}>Add</button>
          </>
        )}
      </form>
      {open && recent.length > 0 && (
        <>
          <ul className="journal-mini">
            {recent.map((e) => (
              <li key={e.id}><span className="muted small tabular">{fmtDate(e.date)}</span> {JOURNAL_KINDS.find((k) => k.id === e.kind)?.icon} {e.kind === 'harvest' ? `${e.qty} ${e.unit} ${PLANT_BY_ID[e.plantId ?? '']?.name ?? ''}` : e.text}</li>
            ))}
          </ul>
          <button className="link small" onClick={() => setTab('journal')}>Open journal</button>
        </>
      )}
    </section>
  );
}
