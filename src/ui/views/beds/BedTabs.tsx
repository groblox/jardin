// One button per bed.
import { useEffect, useRef } from 'react';
import { newBed } from '../../../core/gardenfile/defaults.ts';
import { Icon } from '../../components/Icon.tsx';
import { useGarden } from '../../state/garden.tsx';
import type { BedEditor } from './useBedEditor.ts';

export function useAddBed() {
  const { garden, update, setSelectedBedId } = useGarden();
  return () => {
    const bed = newBed({ name: `Bed ${garden.beds.length + 1}`, x: 2, y: 2 });
    update((g) => ({ ...g, beds: [...g.beds, bed] }));
    setSelectedBedId(bed.id);
  };
}

export function BedTabs({ ed }: { ed: BedEditor }) {
  const { garden, setSelectedBedId } = useGarden();
  const addBed = useAddBed();
  const { bed, isMobile } = ed;
  // On a phone the buttons are one row to swipe; bring the open bed's into view.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = box.current;
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    if (tab.offsetLeft < row.scrollLeft || tab.offsetLeft + tab.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = tab.offsetLeft - 16;
  }, [bed.id]);
  const sun = bed.analysis?.sunHours;
  return (
    <div className="bed-tabs-row">
      <div className="bed-tabs" role="tablist" aria-label="Beds" ref={box}>
        {garden.beds.map((b) => (
          <button key={b.id} role="tab" aria-selected={b.id === bed.id} className={b.id === bed.id ? 'active' : ''} onClick={() => { setSelectedBedId(b.id); ed.setSel(null); }}>
            <span>{b.name}</span> <span className="muted small tabular">{b.widthFt}×{b.lengthFt}</span>
          </button>
        ))}
        {!isMobile && <button className="add-bed with-icon" onClick={addBed}><Icon name="plus" size={15} /> Bed</button>}
      </div>
      {isMobile && sun != null && <span className="bed-sun-meta muted small tabular">{sun.toFixed(1)}h sun</span>}
    </div>
  );
}
