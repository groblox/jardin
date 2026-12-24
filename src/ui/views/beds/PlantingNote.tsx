// The gardener’s own note on a planting.
import { useEffect, useRef, useState } from 'react';
import { cleanPlantingNote, PLANTING_NOTE_MAX } from '../../../core/model/plantingnote.ts';

/** A small note on a planting; toggled from the quick action strip or shown inline when present. */
export function PlantingNote({ value, onSave, open, setOpen }: { value?: string; onSave: (note: string | undefined) => void; open: boolean; setOpen: (v: boolean) => void }) {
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
