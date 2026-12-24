// Everything on the site by name: the way to what is on the map without a mouse.
import { siteThings, type Thing } from '../../../core/site/edit.ts';
import { useGarden } from '../../state/garden.tsx';
import type { SiteEditor } from './useSiteEditor.ts';

const KIND: Record<Thing['kind'], string> = { bed: 'bed', tree: 'tree', building: 'building', fence: 'fence' };

export function ThingList({ editor: { selected, select, setFocusId } }: { editor: SiteEditor }) {
  const things = siteThings(useGarden().garden);
  if (!things.length) return null;
  return (
    <details className="sub-details thing-list">
      <summary>Things on the site ({things.length})</summary>
      <ul className="height-list" aria-label="Things on the site">
        {things.map((t) => (
          <li key={t.id} className={selected?.id === t.id ? 'focus' : ''} onMouseEnter={() => setFocusId(t.id)} onMouseLeave={() => setFocusId(null)}>
            <button className="link grow name" aria-pressed={selected?.id === t.id} onClick={() => select({ type: t.type, id: t.id })}>{t.name}</button>
            <span className="small muted tabular">{KIND[t.kind]} · {t.heightFt} ft</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
