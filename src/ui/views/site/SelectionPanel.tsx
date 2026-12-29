// Details of whatever is selected, to read or change: beside the map, or in a sheet on a phone.
import type { ReactNode } from 'react';
import { BottomSheet } from '../../components/Overlay.tsx';
import { PhotoMeasure } from '../PhotoMeasure.tsx';
import { BedEditor } from './BedEditor.tsx';
import { ObstacleEditor } from './ObstacleEditor.tsx';
import { PointInspector } from './PointInspector.tsx';
import type { SiteEditor } from './useSiteEditor.ts';

function selection(editor: SiteEditor): { name: string; body: ReactNode } | null {
  const { bed, obstacle } = editor;
  if (bed) return { name: bed.name, body: <BedEditor bed={bed} editor={editor} /> };
  if (!obstacle) return null;
  const { id } = obstacle;
  return {
    name: obstacle.name,
    body: (
      <div className="col gap">
        <ObstacleEditor o={obstacle} onChange={(fn) => editor.updateObstacle(id, fn)} onMove={(dx, dy) => editor.move({ type: 'obstacle', id }, dx, dy)} />
        <button className="danger small align-start" onClick={editor.removeSelected}>Delete</button>
      </div>
    ),
  };
}

export function SelectionPanel({ editor }: { editor: SiteEditor }) {
  const chosen = selection(editor);
  if (!chosen) return null;
  return (
    <section className="section site-sel-panel" aria-label="Selected">
      <div className="row between">
        <h3>{chosen.name}</h3>
        <button className="link" onClick={() => editor.select(null)} aria-label="Close">✕</button>
      </div>
      {chosen.body}
    </section>
  );
}

export function PhotoPanel({ editor }: { editor: SiteEditor }) {
  return (
    <PhotoMeasure
      selId={editor.obstacle?.id ?? null}
      onSelect={(id) => editor.select({ type: 'obstacle', id })}
      setMapPick={editor.setMapPick}
      setMarkers={editor.setMarkers}
      onClose={() => editor.setPhotoOpen(false)}
    />
  );
}

/** The same on a phone: one sheet at a time over the map. */
export function SelectionSheets({ editor }: { editor: SiteEditor }) {
  const { inspect, setInspect, photoOpen, setPhotoOpen } = editor;
  const chosen = selection(editor);
  return (
    <>
      <BottomSheet open={!!chosen} onClose={() => editor.select(null)} title={chosen?.name ?? ''}>{chosen?.body}</BottomSheet>
      <BottomSheet open={!!inspect} onClose={() => setInspect(null)} title={inspect ? `Sun at (${inspect.x.toFixed(0)}, ${inspect.y.toFixed(0)}) ft` : ''}>
        {inspect && <PointInspector x={inspect.x} y={inspect.y} onClose={() => setInspect(null)} inSheet />}
      </BottomSheet>
      <BottomSheet open={photoOpen} onClose={() => setPhotoOpen(false)} title="Measure from photo">
        {photoOpen && <PhotoPanel editor={editor} />}
      </BottomSheet>
    </>
  );
}
