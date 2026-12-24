// Import trees (canopy-height map) and buildings (OpenStreetMap) around the lot as a draft drawn
// over the aerial photo, review it, then add the chosen ones to the map.
import { useEffect, useMemo, useState } from 'react';
import type { Obstacle } from '../../core/model/types.ts';
import { useGarden } from '../state/garden.tsx';
import { api } from '../api.ts';
import { siteAnchor, surveyArea } from '../../core/site/geo.ts';
import { buildDraft, canopyToTrees, osmToBuildings, type CanopyFetch, type DraftItem, type OsmFetch } from '../../core/site/survey.ts';
import { uid } from '../../core/shared/util.ts';
import { NumberInput, Status } from '../components/Field.tsx';

type Override = { selected?: boolean; heightFt?: number; deciduous?: boolean };

function decode(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function SurveyPanel({ onDraft, focusId, setFocusId }: {
  onDraft: (items: DraftItem[] | null) => void;
  focusId: string | null;
  setFocusId: (id: string | null) => void;
}) {
  const { garden, update, server } = useGarden();
  const site = garden.site;
  const anchor = siteAnchor(site);
  const [marginFt, setMarginFt] = useState(100);
  const [canopy, setCanopy] = useState<CanopyFetch | null>(null);
  const [osm, setOsm] = useState<OsmFetch | null>(null);
  const [busy, setBusy] = useState<{ canopy?: boolean; osm?: boolean }>({});
  const [errors, setErrors] = useState<{ canopy?: string; osm?: string }>({});
  const [over, setOver] = useState<Record<string, Override>>({});
  const [done, setDone] = useState<string | null>(null);

  const heights = useMemo(() => (canopy ? decode(canopy.heights) : null), [canopy]);

  const items = useMemo<DraftItem[] | null>(() => {
    if (!canopy && !osm) return null;
    const imported: Obstacle[] = [];
    if (osm) imported.push(...osmToBuildings(site, osm.buildings, anchor));
    if (canopy && heights) imported.push(...canopyToTrees(site, { ...canopy, heights }, anchor, osm?.trees ?? []));
    return buildDraft(site, imported, marginFt).map((it) => {
      const o = over[it.obstacle.id];
      if (!o) return it;
      let ob = it.obstacle;
      if (o.heightFt != null) ob = { ...ob, heightFt: o.heightFt, review: undefined } as Obstacle;
      if (o.deciduous != null && ob.kind === 'tree') ob = { ...ob, deciduous: o.deciduous };
      if (ob.kind === 'tree' && o.heightFt != null) ob = { ...ob, trunkHeightFt: Math.min(ob.trunkHeightFt, o.heightFt - 2) };
      return { ...it, obstacle: ob, selected: o.selected ?? it.selected };
    });
  }, [canopy, osm, heights, site, anchor.lat, anchor.lon, anchor.x, anchor.y, marginFt, over]);

  useEffect(() => onDraft(items), [items]);
  useEffect(() => () => onDraft(null), []);

  const fetchAll = async () => {
    const area = surveyArea(site, marginFt);
    setErrors({});
    setDone(null);
    setOver({});
    setBusy({ canopy: true, osm: true });
    await Promise.all([
      api.surveyCanopy(area.lat, area.lon, area.radiusM).then(setCanopy, (e) => setErrors((x) => ({ ...x, canopy: String(e.message ?? e) }))).finally(() => setBusy((b) => ({ ...b, canopy: false }))),
      api.surveyOsm(area.lat, area.lon, area.radiusM).then(setOsm, (e) => setErrors((x) => ({ ...x, osm: String(e.message ?? e) }))).finally(() => setBusy((b) => ({ ...b, osm: false }))),
    ]);
  };

  const setSel = (id: string, selected: boolean) => setOver((o) => ({ ...o, [id]: { ...o[id], selected } }));
  const selectWhere = (pred: (it: DraftItem) => boolean) => items && setOver((o) => Object.fromEntries([...Object.entries(o), ...items.map((it) => [it.obstacle.id, { ...o[it.obstacle.id], selected: pred(it) }])]));

  const accept = () => {
    if (!items) return;
    const chosen = items.filter((i) => i.selected).map((i) => ({ ...i.obstacle, id: uid(i.obstacle.kind === 'tree' ? 'tree' : 'bld') }) as Obstacle);
    update((g) => ({ ...g, site: { ...g.site, geo: siteAnchor(g.site), obstacles: [...g.site.obstacles, ...chosen] } }));
    setDone(`Added ${chosen.length}. Their heights are estimates — the next step is checking them.`);
    setCanopy(null);
    setOsm(null);
    setOver({});
  };

  const trees = items?.filter((i) => i.obstacle.kind === 'tree') ?? [];
  const blds = items?.filter((i) => i.obstacle.kind === 'building') ?? [];
  const nSel = items?.filter((i) => i.selected).length ?? 0;
  const loading = busy.canopy || busy.osm;

  return (
    <div className="survey">
      {!server && <Status tone="warning">Importing needs the Jardin server (the data is fetched server-side). Run <code>npm start</code>, or draw them instead.</Status>}
      {!items && (
        <>
          <div className="row gap wrap">
            <button className="primary" disabled={!server || loading} onClick={fetchAll}>{loading ? 'Looking…' : 'Find trees & buildings'}</button>
            <label className="row gap small">within
              <NumberInput value={marginFt} min={0} max={400} step={10} suffix="ft" onChange={(v) => setMarginFt(Math.max(0, Math.min(400, Math.round(v))))} />
              of the lot
            </label>
          </div>
          {busy.canopy && <p className="small muted">Reading the tree-height map…</p>}
          {busy.osm && <p className="small muted">Asking OpenStreetMap for buildings (can take ~30 s)…</p>}
        </>
      )}
      {errors.canopy && <Status tone="critical">Trees: {errors.canopy}</Status>}
      {errors.osm && <Status tone="critical">Buildings: {errors.osm}</Status>}
      {canopy && canopy.missingTiles.length > 0 && <Status tone="warning">No tree-height data for this area.</Status>}

      {items && (
        <>
          <p className="small">
            Found <b>{trees.length}</b> tree{trees.length === 1 ? '' : 's'} and <b>{blds.length}</b> building{blds.length === 1 ? '' : 's'} — shown in <b className="draft-ink">blue</b> on the photo. Untick any that are wrong.
          </p>
          <p className="small">
            Select: <button className="link" onClick={() => selectWhere((i) => !i.duplicateOf)}>all new</button> · <button className="link" onClick={() => selectWhere((i) => i.onSite && !i.duplicateOf)}>on my lot</button> · <button className="link" onClick={() => selectWhere(() => false)}>none</button>
          </p>
          <ul className="survey-list">
            {[...blds, ...trees].map((it) => {
              const o = it.obstacle;
              const id = o.id;
              return (
                <li key={id} className={focusId === id ? 'focus' : ''} onMouseEnter={() => setFocusId(id)} onMouseLeave={() => setFocusId(null)}>
                  <label className="row gap grow">
                    <input type="checkbox" checked={it.selected} onChange={(e) => setSel(id, e.target.checked)} />
                    <span className="grow">
                      {o.name}
                      <span className="muted small">
                        {o.kind === 'tree' ? ` · ${Math.round(o.canopyRadiusFt * 2)} ft wide` : ''}
                        {it.onSite ? '' : ' · neighbour'}
                        {it.duplicateOf ? ` · already have “${it.duplicateOf}”` : ''}
                        {o.review && /unknown/.test(o.review) ? ' · height guessed' : ''}
                      </span>
                    </span>
                  </label>
                  <span className="row gap">
                    {o.kind === 'tree' && (
                      <select value={o.deciduous ? 'd' : 'e'} aria-label={`${o.name} leaf type`} onChange={(e) => setOver((x) => ({ ...x, [id]: { ...x[id], deciduous: e.target.value === 'd' } }))}>
                        <option value="d">Deciduous</option>
                        <option value="e">Evergreen</option>
                      </select>
                    )}
                    <NumberInput value={o.heightFt} min={1} step={1} suffix="ft" onChange={(v) => setOver((x) => ({ ...x, [id]: { ...x[id], heightFt: v } }))} />
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="row gap wrap">
            <button className="primary" disabled={!nSel} onClick={accept}>Add {nSel} to the map</button>
            <button onClick={() => { setCanopy(null); setOsm(null); setOver({}); }}>Discard</button>
          </div>
          <p className="muted small">{[canopy?.attribution, osm?.attribution].filter(Boolean).join(' · ')}</p>
        </>
      )}
      {done && <Status tone="good">{done}</Status>}
    </div>
  );
}
