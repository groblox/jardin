import type { SiteEditor } from './useSiteEditor.ts';

export function ViewSwitch({ editor: { flat, setFlat, setTool } }: { editor: SiteEditor }) {
  const show = (next: boolean) => {
    setTool('select');
    setFlat(next);
  };
  return (
    <div className="map-float view-switch segmented" role="radiogroup" aria-label="How to show the yard">
      <button role="radio" aria-checked={flat} className={flat ? 'active' : ''} onClick={() => show(true)}>Map</button>
      <button role="radio" aria-checked={!flat} className={flat ? '' : 'active'} onClick={() => show(false)}>3D</button>
    </div>
  );
}
