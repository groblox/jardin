// The bed as a whole: its plan, size and soil.
import { withBed } from './beds.ts';
import { ChecksCard } from './ChecksCard.tsx';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Bed, BedPlanting, NutrientLevel, SoilType } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { bedSummary, plantingsOutside, warningLines } from '../../../core/planning/bed.ts';
import { copySeasonPlan } from '../../../core/planning/succession.ts';
import { plantingInterval } from '../../../core/planning/occupancy.ts';
import { bedFillMix, compostNeeded, soilAdvice } from '../../../core/crops/soil.ts';
import { SOILS } from '../../../core/water/soilwater.ts';
import { addDays, uid, fmtDate } from '../../../core/shared/util.ts';
import { Field, NumberInput, Status } from '../../components/Field.tsx';
import { Meter } from '../../components/Chart.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';

export function BedPanel({ bed, season, view, summary, updateBed, onCopyPlan, collapsible = false, checks, seasonStrip }: {
  bed: Bed; season: number; view: Date; summary: ReturnType<typeof bedSummary>; updateBed: (fn: (b: Bed) => Bed) => void;
  onCopyPlan: (plantings: BedPlanting[], to: number, text: string) => void;
  collapsible?: boolean;
  checks?: ReturnType<typeof warningLines>;
  seasonStrip?: ReactNode;
}) {
  const { garden, setSelectedBedId, removeWithUndo, todayIso, todayDate } = useGarden();
  const [copy, setCopy] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => setCopy(null), [season]);
  const copyPreview = useMemo(() => (copy ? copySeasonPlan(bed, garden.site, copy.from, copy.to, () => uid('pl')) : null), [copy, bed, garden.site]);
  const annuals = (y: number) => bed.plantings.filter((p) => p.season === y && PLANT_BY_ID[p.plantId] && !PLANT_BY_ID[p.plantId].perennial).length;
  const hereCount = annuals(season);
  const prevCount = annuals(season - 1);
  const soil = soilAdvice(bed, garden.site, season);
  const compost = compostNeeded(bed, 1);
  const fill = bed.heightFt > 0 || bed.soil === 'raised-mix' ? bedFillMix(bed) : null;
  const outside = plantingsOutside(bed);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [ph, setPh] = useState(soil.test?.ph ?? 6.5);
  const [om, setOm] = useState<number | undefined>(soil.test?.organicMatterPct);
  const [npk, setNpk] = useState<{ n?: NutrientLevel; p?: NutrientLevel; k?: NutrientLevel }>({ n: soil.test?.n, p: soil.test?.p, k: soil.test?.k });
  const [adding, setAdding] = useState(false);
  const due = bed.plantings.filter((p) => PLANT_BY_ID[p.plantId] && !p.plantedOn && p.season === season && plantingInterval(p, garden.site).start <= addDays(todayDate, 3));
  const lvl = (k: 'n' | 'p' | 'k', label: string) => (
    <Field label={label}>
      <select value={npk[k] ?? ''} onChange={(e) => setNpk({ ...npk, [k]: (e.target.value || undefined) as NutrientLevel | undefined })}>
        <option value="">—</option>
        {(['low', 'medium', 'high', 'very-high'] as const).map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </Field>
  );

  const planBody = (
    <>
      <div className="row between small muted tabular">
        <span>{summary.used}/{summary.area} sq in use on {fmtDate(view)}</span>
        {summary.expectedLb > 0 && <span>~{summary.expectedLb.toFixed(0)} lb expected</span>}
      </div>
      <Meter value={summary.used} max={summary.area} label="Squares in use" />
      {summary.counts.size > 0 ? (
        <ul className="counts">
          {[...summary.counts].map(([id, n]) => (
            <li key={id}><PlantIcon id={id} /> {PLANT_BY_ID[id].name} <b className="tabular">{n}</b></li>
          ))}
        </ul>
      ) : <p className="muted small">Nothing planned yet.</p>}
      <div className="row gap wrap">
        {due.length > 0 && (
          <button className="primary small" onClick={() => updateBed((b) => ({ ...b, plantings: b.plantings.map((p) => (due.some((d) => d.id === p.id) ? { ...p, plantedOn: todayIso } : p)) }))}>
            Mark {due.length} due planted
          </button>
        )}
        {!copy && hereCount === 0 && prevCount > 0 && (
          <button className="primary small" onClick={() => setCopy({ from: season - 1, to: season })} title={`Redraw the ${season - 1} plan for ${season}`}>Start from {season - 1}…</button>
        )}
        {!copy && hereCount > 0 && (
          <button className="small" onClick={() => setCopy({ from: season, to: season + 1 })} title={`Redraw this plan for ${season + 1}`}>Copy to {season + 1}…</button>
        )}
        {bed.plantings.some((p) => p.season === season) && (
          <button className="danger small" onClick={() => removeWithUndo(`Cleared the ${season} plan from ${bed.name} (${bed.plantings.filter((p) => p.season === season).length} plantings)`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => p.season !== season) })))}>Clear {season}</button>
        )}
      </div>
      {copy && copyPreview && (
        <div className="inset-note copy-plan" role="group" aria-label={`Copy the ${copy.from} plan to ${copy.to}`}>
          <b>Copy {copy.from} plan to {copy.to}</b>
          {copyPreview.plantings.length > 0 ? (
            <>
              <span className="small">{copyPreview.plantings.length} planting{copyPreview.plantings.length > 1 ? 's' : ''} copied as planned.{copyPreview.skipped > 0 ? ` ${copyPreview.skipped} skipped (busy or outside bed).` : ''}</span>
              {copyPreview.repeatCount > 0 ? (
                <Status tone="warning">
                  {copyPreview.repeatCount} repeat a crop family too soon: {copyPreview.repeats.map((r) => `${r.label} (${r.n}, wait ${r.years}y)`).join(', ')}. Marked ! on the grid.
                </Status>
              ) : <Status tone="good">No crop family repeats too soon.</Status>}
            </>
          ) : (
            <span className="small">Nothing to copy: {copyPreview.skipped > 0 ? `squares are taken in ${copy.to}.` : `${copy.from} has no annual crops.`}</span>
          )}
          <div className="row gap wrap">
            {copyPreview.plantings.length > 0 && (
              <button className="primary small" onClick={() => {
                const n = copyPreview.plantings.length;
                onCopyPlan(copyPreview.plantings, copy.to, `Copied ${n} planting${n > 1 ? 's' : ''} from ${copy.from} to ${copy.to} in ${bed.name}${copyPreview.repeatCount ? ` · ${copyPreview.repeatCount} to rotate` : ''}`);
                setCopy(null);
              }}>Copy {copyPreview.plantings.length}</button>
            )}
            <button className="small" onClick={() => setCopy(null)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );

  const planSummaryText = summary.counts.size > 0
    ? `${summary.counts.size} crop${summary.counts.size === 1 ? '' : 's'}${summary.expectedLb > 0 ? ` · ~${summary.expectedLb.toFixed(0)} lb` : ''}`
    : `${summary.used}/${summary.area} sq`;
  const hasCriticalWarn = !!checks?.some((c) => c.level === 'bad');
  const nWarnings = checks?.filter((c) => c.level !== 'good').length ?? 0;

  return (
    <div className="bed-panel-stack">
      {collapsible ? (
        <details className="hairline-disclosure" open={!!copy || due.length > 0}>
          <summary>
            <span>{season} plan</span>
            <span className="muted small tabular">{planSummaryText}</span>
          </summary>
          <div className="hd-body">{planBody}</div>
        </details>
      ) : (
        <section className="section">
          <div className="section-head">
            <h3>{bed.name} · {season} plan</h3>
          </div>
          {planBody}
        </section>
      )}

      {collapsible && seasonStrip && (
        <details className="hairline-disclosure">
          <summary>
            <span>{bed.name} through {season}</span>
            <span className="muted small">timeline</span>
          </summary>
          <div className="hd-body">{seasonStrip}</div>
        </details>
      )}

      {collapsible && checks && checks.length > 0 && (
        <details className="hairline-disclosure" open={hasCriticalWarn}>
          <summary>
            <span>Checks for {season}</span>
            {nWarnings ? <Status tone={hasCriticalWarn ? 'critical' : 'warning'}>{nWarnings} warning{nWarnings === 1 ? '' : 's'}</Status> : <Status tone="good">All good</Status>}
          </summary>
          <div className="hd-body">
            <ChecksCard season={season} lines={checks} embedded />
          </div>
        </details>
      )}

      <details className="hairline-disclosure" open={detailsOpen || outside.length > 0} onToggle={(e) => setDetailsOpen(e.currentTarget.open)}>
        <summary>
          <span>Bed details</span>
          <span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} · {(SOILS[bed.soil]?.label ?? bed.soil).split(' (')[0]}</span>
        </summary>
        <div className="hd-body">
          <div className="grid2">
            <Field label="Name"><input value={bed.name} onChange={(e) => updateBed((b) => ({ ...b, name: e.target.value }))} /></Field>
            <Field label="Soil depth"><NumberInput value={bed.soilDepthIn} min={4} max={36} suffix="in" onChange={(v) => updateBed((b) => ({ ...b, soilDepthIn: v }))} /></Field>
            <Field label="Width"><NumberInput value={bed.widthFt} min={1} max={20} suffix="ft" onChange={(v) => updateBed((b) => ({ ...b, widthFt: Math.round(v) }))} /></Field>
            <Field label="Length"><NumberInput value={bed.lengthFt} min={1} max={40} suffix="ft" onChange={(v) => updateBed((b) => ({ ...b, lengthFt: Math.round(v) }))} /></Field>
          </div>
          {outside.length > 0 && (
            <div className="inset-note">
              <Status tone="critical">{outside.length} planting{outside.length > 1 ? 's' : ''} no longer fit this {Math.round(bed.widthFt)}×{Math.round(bed.lengthFt)} ft bed.</Status>
              <div className="row gap wrap">
                <button className="small danger" onClick={() => removeWithUndo(`Removed ${outside.length} planting${outside.length > 1 ? 's' : ''} that didn’t fit ${bed.name}`, withBed(bed.id, (b) => ({ ...b, plantings: b.plantings.filter((p) => !outside.some((o) => o.id === p.id)) })))}>Remove them</button>
                <span className="muted small">or make the bed bigger again to keep them.</span>
              </div>
            </div>
          )}
          <Field label="Soil">
            <select value={bed.soil} onChange={(e) => updateBed((b) => ({ ...b, soil: e.target.value as SoilType }))}>
              {Object.entries(SOILS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </select>
          </Field>
          <label className="row gap"><input type="checkbox" checked={bed.mulched} onChange={(e) => updateBed((b) => ({ ...b, mulched: e.target.checked }))} /> Mulched</label>
          {bed.analysis && <p className="small muted" style={{ margin: 0 }}>Season sun: <b>{bed.analysis.sunHours.toFixed(1)} h/day</b> · DLI {bed.analysis.dli.toFixed(0)} mol/m²</p>}
          <button className="danger small" style={{ alignSelf: 'flex-start' }} onClick={() => {
            removeWithUndo(`Deleted ${bed.name} and everything planned in it`, (g) => ({ ...g, beds: g.beds.filter((b) => b.id !== bed.id) }));
            setSelectedBedId(null);
          }}>Delete bed</button>
        </div>
      </details>

      <details className="hairline-disclosure" open={!!soil.amendment || adding}>
        <summary>
          <span>Soil</span>
          <span className="muted small tabular">{soil.test ? `pH ${soil.test.ph}` : 'no test yet'}</span>
        </summary>
        <div className="hd-body">
          {soil.test && <p className="small" style={{ margin: 0 }}>Last test {fmtDate(soil.test.date, { month: 'short', day: 'numeric', year: 'numeric' })}: pH <b>{soil.test.ph}</b>{soil.test.organicMatterPct != null ? ` · OM ${soil.test.organicMatterPct}%` : ''}{soil.test.n ? ` · N ${soil.test.n}` : ''}{soil.test.p ? ` · P ${soil.test.p}` : ''}{soil.test.k ? ` · K ${soil.test.k}` : ''}</p>}
          <ul className="warnings">
            {soil.advice.map((a, i) => <li key={i}><Status tone={a.level === 'good' ? 'good' : a.level === 'warn' ? 'warning' : 'info'}>{a.message}</Status></li>)}
          </ul>
          {soil.amendment && (
            <p className="small" style={{ margin: 0 }}><b>{soil.amendment.product === 'lime' ? 'Raise' : 'Lower'} pH to {soil.target?.target}:</b> {soil.amendment.lbTotal.toFixed(1)} lb {soil.amendment.product} ({soil.amendment.lbPer100SqFt.toFixed(1)} lb/100 sq ft). {soil.amendment.note}</p>
          )}
          <p className="small muted" style={{ margin: 0 }}>1" compost top-dressing: {compost.cuft.toFixed(1)} cu ft (≈ {compost.bags} bags).</p>
          {fill && fill.cuft > 0 && (
            <p className="small muted" style={{ margin: 0 }}>New fill ({bed.soilDepthIn}" Mel’s mix): {fill.cuft.toFixed(1)} cu ft — {fill.each.toFixed(1)} cu ft each of compost (≈ {fill.compostBags} bags), peat/coir, and vermiculite (≈ {fill.vermiculiteBags} bag{fill.vermiculiteBags > 1 ? 's' : ''}).</p>
          )}
          {!adding ? <button className="small" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>Record soil test</button> : (
            <div className="inset-note">
              <div className="grid2">
                <Field label="pH"><NumberInput value={ph} step={0.1} min={3} max={10} onChange={setPh} /></Field>
                <Field label="Organic matter"><NumberInput value={om ?? NaN} step={0.5} min={0} max={80} suffix="%" onChange={setOm} /></Field>
                {lvl('n', 'Nitrogen')}
                {lvl('p', 'Phosphorus')}
                {lvl('k', 'Potassium')}
              </div>
              <div className="row gap">
                <button className="primary small" onClick={() => { updateBed((b) => ({ ...b, soilTests: [...(b.soilTests ?? []), { date: todayIso, ph, organicMatterPct: om, ...npk }] })); setAdding(false); }}>Save test</button>
                <button className="small" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
