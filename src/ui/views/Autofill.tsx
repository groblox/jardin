// Auto-fill: pick vegetables, and Jardin (with Claude, when it is linked) works out how many of each,
// places them in the empty squares where they do best, and fills what's left with other crops that suit
// the beds. Optionally it then plans cool-season crops to follow the summer ones in the same squares.
// Nothing changes until "Add to plan"; that is one undo step.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGarden } from '../state/garden.tsx';
import { api, type ClaudeStatusInfo } from '../api.ts';
import { PLANTS, PLANT_BY_ID } from '../../core/crops/plants.ts';
import { applyPlan, canPlaceAnywhere, planFill } from '../../core/planning/autofill/plan.ts';
import { bedSunAt, emptySquares, type FillBed, type FillOptions, type FillPlan, type Role } from '../../core/planning/autofill/model.ts';
import { followRoom, springRoom } from '../../core/planning/autofill/shoulders.ts';
import { baselineAdvice, buildAdviceRequest, clampHousehold, quantitiesFor, type Advice, type AdviceRequest, type Quantities } from '../../core/planning/advice.ts';
import { warningLines } from '../../core/planning/bed.ts';
import { cellsOf } from '../../core/planning/occupancy.ts';
import { plantNow, seasonFor } from '../../core/planning/schedule.ts';
import { addDays, fmtDate } from '../../core/shared/util.ts';
import type { Bed } from '../../core/model/types.ts';
import { NumberInput, Status } from '../components/Field.tsx';
import { Icon } from '../components/Icon.tsx';
import { PlantIcon } from '../components/PlantIcon.tsx';

type Step = 'pick' | 'planning' | 'review';
type Filter = 'all' | 'now' | 'cool' | 'warm';
const plantsWord = (n: number) => (n === 1 ? 'plant' : 'plants');
const TAGS: Record<Role, string> = { pick: 'your pick', suggested: 'suggested', before: 'spring crop', follow: 'fall crop' };
// CSS class for a role. Not "follow": the Beds page already has a global `.follow` list style.
const roleClass = (r: 'old' | Role) => (r === 'follow' ? 'fall' : r === 'before' ? 'spring' : r);
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'now', label: 'Plant now' },
  { id: 'cool', label: 'Cool' },
  { id: 'warm', label: 'Warm' },
];
interface Choice {
  id: string;
  /** A number of plants the gardener typed (absent = Claude / the estimate decides). */
  fixed?: number;
}
interface Result {
  req: AdviceRequest;
  advice: Advice;
  fillBeds: FillBed[];
  /** Whether early-spring crops were asked for (fixed when the plan was made). */
  beforeOn: boolean;
  /** Whether fall crops were asked for (fixed when the plan was made). */
  followOn: boolean;
}

export function AutofillDialog({ season, bedId, onClose }: { season: number; bedId: string; onClose: () => void }) {
  const { garden, update, sun, server, removeWithUndo, todayDate: today } = useGarden();
  const site = garden.site;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const over = today > addDays(seasonFor(site, season).firstFrost, 45);
  const opts: FillOptions = useMemo(() => ({ site, season, notBefore: over ? undefined : today }), [site, season, over, today]);
  const household = clampHousehold(garden.household ?? 2);

  const [step, setStep] = useState<Step>('pick');
  const [beforeOn, setBeforeOn] = useState(false);
  const [followOn, setFollowOn] = useState(true);
  const [bedIds, setBedIds] = useState<string[]>(() => garden.beds.filter((b) => emptySquares(b, season) > 0 || followRoom(b, { site, season }) > 0 || springRoom(b, opts) > 0).map((b) => b.id));
  const [picks, setPicks] = useState<Choice[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [result, setResult] = useState<Result | null>(null);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  /** Counts set in the review for suggested, early-spring and fall crops, keyed `${role}:${plantId}` (see FillRequest.amounts). */
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  const runId = useRef(0);

  // Is Claude linked? (Only the server can ask it.)
  const [claude, setClaude] = useState<ClaudeStatusInfo | null | 'checking'>(server ? 'checking' : null);
  useEffect(() => {
    if (!server) return;
    let live = true;
    api.claudeStatus().then((s) => live && setClaude(s)).catch(() => live && setClaude(null));
    return () => {
      live = false;
    };
  }, [server]);

  // Per bed: squares nothing is planned in, squares with room for an early-spring crop before a summer one, and squares whose crop is out in time for a fall crop.
  const rooms = useMemo(() => new Map(garden.beds.map((b) => [b.id, { free: emptySquares(b, season), spring: springRoom(b, opts), fall: followRoom(b, { site, season }) }])), [garden.beds, site, season, opts]);
  const usable = useMemo(() => new Set(garden.beds.filter((b) => { const r = rooms.get(b.id); return !!r && (r.free > 0 || (beforeOn && r.spring > 0) || (followOn && r.fall > 0)); }).map((b) => b.id)), [garden.beds, rooms, beforeOn, followOn]);
  const chosenBeds = useMemo(() => garden.beds.filter((b) => bedIds.includes(b.id) && usable.has(b.id)), [garden.beds, bedIds, usable]);
  const fillBeds: FillBed[] = useMemo(() => chosenBeds.map((bed) => ({ bed, sunAt: bedSunAt(bed, sun.season) })), [chosenBeds, sun.season]);
  const freeTotal = chosenBeds.reduce((n, b) => n + (rooms.get(b.id)?.free ?? 0), 0);
  const springTotal = beforeOn ? chosenBeds.reduce((n, b) => n + (rooms.get(b.id)?.spring ?? 0), 0) : 0;
  const fallTotal = followOn ? chosenBeds.reduce((n, b) => n + (rooms.get(b.id)?.fall ?? 0), 0) : 0;
  // Why a crop can't be placed anywhere in the chosen beds (sun, planting window…), or null.
  const blocked = useMemo(() => {
    const m = new Map<string, string | null>();
    if (!fillBeds.length) return m;
    for (const p of PLANTS) {
      const r = canPlaceAnywhere(fillBeds, opts, p.id);
      m.set(p.id, r.ok ? null : r.reason);
    }
    return m;
  }, [fillBeds, opts]);
  const nowIds = useMemo(() => new Set(plantNow(site, today).map((x) => x.plant.id)), [site, today]);

  // Picks the chosen beds can't take are dropped when the beds change.
  useEffect(() => {
    setPicks((ps) => ps.filter((p) => !blocked.get(p.id)));
  }, [blocked]);

  const q = query.trim().toLowerCase();
  const visible = PLANTS.filter((p) => (!q || p.name.toLowerCase().includes(q) || p.family.toLowerCase().includes(q)) && (filter === 'all' || (filter === 'now' ? nowIds.has(p.id) : p.season === filter)));

  const togglePick = (id: string) => setPicks((ps) => (ps.some((p) => p.id === id) ? ps.filter((p) => p.id !== id) : [...ps, { id }]));
  const setFixed = (id: string, v: string) => {
    const n = Math.round(Number(v));
    setPicks((ps) => ps.map((p) => (p.id === id ? { id, ...(v !== '' && Number.isFinite(n) && n >= 1 ? { fixed: Math.min(500, n) } : {}) } : p)));
  };

  const plan = async () => {
    const id = ++runId.current;
    setStep('planning');
    setOverrides({});
    setAmounts({});
    setLeftOut(new Set());
    const req = buildAdviceRequest(fillBeds, picks.map((p) => ({ plantId: p.id, fixed: p.fixed })), opts, household, today);
    let advice: Advice;
    // No picks = spring/fall succession crops only: nothing for Claude to size, so no request is made.
    if (!picks.length) advice = baselineAdvice(req, 'You picked no crops, so Jardin chose the cool-season crops for the squares that free up.');
    else if (server && claude && claude !== 'checking' && claude.available) {
      try {
        advice = await api.advise(req);
      } catch (e: any) {
        advice = baselineAdvice(req, `Claude didn’t answer (${e?.message ?? 'no reason given'}), so these are rough built-in estimates.`);
      }
    } else advice = baselineAdvice(req);
    if (id !== runId.current) return; // cancelled meanwhile
    setResult({ req, advice, fillBeds, beforeOn, followOn });
    setStep('review');
  };
  const close = () => {
    runId.current++;
    onClose();
  };

  // The plan: recomputed (locally, instantly) whenever a number is changed in the review.
  const review = useMemo(() => {
    if (!result) return null;
    const quantities = quantitiesFor(result.advice, result.req, overrides);
    // With nothing picked the plan is spring/fall crops only, so the empty squares aren't filled with summer filler.
    return { quantities, plan: planFill(result.fillBeds, { picks: quantities.picks, suggestions: quantities.suggestions, fillRest: result.req.picks.length > 0, beforeOn: result.beforeOn, followOn: result.followOn, amounts }, opts) };
  }, [result, overrides, amounts, opts]);

  const linked = server && claude && claude !== 'checking' && claude.available;

  return (
    <dialog ref={ref} className="autofill" aria-labelledby="af-title" onClose={close} onCancel={() => runId.current++}>
      <div className="af-head">
        <h2 id="af-title"><Icon name="sparkle" size={18} /> Auto-fill beds <span className="muted small">· {season} season</span></h2>
        <button className="small" onClick={() => ref.current?.close()} aria-label="Close">Close</button>
      </div>

      {step === 'pick' && (
        <>
          <div className="af-body">
            <p className="small">
              Pick the vegetables you want. Jardin works out how many of each to plant, puts them in the empty squares where they’ll do best
              (sun, tall crops on the shady side, good neighbours, rotation, planting dates), then fills what’s left with other crops that suit the beds.
              It can also plan cool-season crops to follow the summer ones. Nothing is added until you’ve seen the plan.
            </p>
            <p className="small af-claude">
              {claude === 'checking' ? <span className="muted">Checking whether Claude is linked…</span> : linked ? (
                <Status tone="good">Claude will decide how many of each to plant and what else would suit.</Status>
              ) : server && claude ? (
                <Status tone="info">Claude isn’t linked, so Jardin uses rough built-in amounts. Link it under Settings → Claude.</Status>
              ) : (
                <Status tone="info">Claude is reached through the Jardin server, so Jardin uses rough built-in amounts here.</Status>
              )}
            </p>
            {over && <Status tone="warning">The {season} season is over. Pick a later season on the Beds page first.</Status>}

            <fieldset className="af-beds">
              <legend>Beds to fill</legend>
              {garden.beds.map((b) => {
                const free = rooms.get(b.id)?.free ?? 0;
                const fall = followOn ? (rooms.get(b.id)?.fall ?? 0) : 0;
                const sunH = b.analysis?.sunHours;
                const ok = usable.has(b.id);
                return (
                  <label key={b.id} className={ok ? '' : 'muted'}>
                    <input type="checkbox" disabled={!ok} checked={bedIds.includes(b.id) && ok} onChange={(e) => setBedIds((ids) => (e.target.checked ? [...ids, b.id] : ids.filter((i) => i !== b.id)))} />
                    <b>{b.name}</b> <span className="muted small">{b.widthFt}×{b.lengthFt} ft · {free ? `${free} of ${Math.round(b.widthFt) * Math.round(b.lengthFt)} squares empty` : 'nothing empty'}{fall ? ` · ${fall} free up for fall crops` : ''}{sunH != null ? ` · ${sunH.toFixed(1)} h sun` : ''}</span>
                  </label>
                );
              })}
              {!garden.beds.length && <p className="muted small">There are no beds yet.</p>}
            </fieldset>

            <div className="af-household">
              <label className="row gap">
                <span>People to feed</span>
                <NumberInput value={household} min={1} max={12} onChange={(v) => update((g) => ({ ...g, household: clampHousehold(v) }))} />
              </label>
              <span className="muted small">Sets how much of each crop is worth growing.</span>
            </div>

            <label className="af-follow">
              <input type="checkbox" checked={beforeOn} onChange={(e) => setBeforeOn(e.target.checked)} />
              <span>
                <b>Also plan early-spring crops before the summer ones</b>
                <span className="muted small block">Fast cool-season crops (radishes, spinach, tender greens) go into squares that sit empty until warm-season crops go out after frost.</span>
              </span>
            </label>

            <label className="af-follow">
              <input type="checkbox" checked={followOn} onChange={(e) => setFollowOn(e.target.checked)} />
              <span>
                <b>Also plan fall crops</b>
                <span className="muted small block">Cool-season crops (greens, roots, brassicas, peas) go into squares where the summer crop will be out in time, sown from late summer on. Pick no crops to plan only these.</span>
              </span>
            </label>
            {!freeTotal && (springTotal > 0 || fallTotal > 0) && (
              <p className="small af-claude"><Status tone="info">These beds have no empty squares, so there’s nothing to pick. Auto-fill will slot cool-season crops around the summer ones.</Status></p>
            )}

            <div className="af-picker">
              <div className="row gap wrap">
                <input type="search" placeholder="Search vegetables…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search vegetables" />
                <div className="chips" role="group" aria-label="Filter vegetables">
                  {FILTERS.map((f) => (
                    <button key={f.id} className={`chip ${filter === f.id ? 'active' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
                  ))}
                </div>
              </div>
              <ul className="af-crops" aria-label="Vegetables">
                {visible.map((p) => {
                  const pick = picks.find((x) => x.id === p.id);
                  const why = blocked.get(p.id);
                  return (
                    <li key={p.id} className={`${pick ? 'on' : ''} ${why ? 'off' : ''}`}>
                      <label>
                        <input type="checkbox" checked={!!pick} disabled={!!why || !chosenBeds.length} onChange={() => togglePick(p.id)} />
                        <PlantIcon className="pi-icon" id={p.id} />
                        <span className="grow">
                          {p.name}
                          <span className="muted small block">{why ?? `${p.span > 1 ? `${p.span}×${p.span} squares each` : `${p.perSquare} per square`} · ${p.minSunHours}h+ sun · ${p.daysToMaturity} days`}</span>
                        </span>
                      </label>
                      {pick && (
                        <label className="af-qty small">
                          <input type="number" min={1} max={500} inputMode="numeric" placeholder="auto" value={pick.fixed ?? ''} onChange={(e) => setFixed(p.id, e.target.value)} aria-label={`Plants of ${p.name} (blank: let ${linked ? 'Claude' : 'Jardin'} decide)`} />
                          plants
                        </label>
                      )}
                    </li>
                  );
                })}
                {!visible.length && <li className="muted small">No vegetables match.</li>}
              </ul>
            </div>
          </div>
          <div className="af-foot">
            <span className="muted small tabular grow">{freeTotal} empty squares{springTotal ? ` · ${springTotal} open in early spring` : ''}{fallTotal ? ` · ${fallTotal} free up for fall crops` : ''}</span>
            <button className="primary with-icon" disabled={(!picks.length && !springTotal && !fallTotal) || !chosenBeds.length || over} onClick={plan}>
              {picks.length ? <>Plan {picks.length} {picks.length === 1 ? 'crop' : 'crops'}</> : springTotal && fallTotal ? 'Plan spring & fall crops' : springTotal ? 'Plan spring crops' : 'Plan fall crops'} <Icon name="arrow" size={16} />
            </button>
          </div>
        </>
      )}

      {step === 'planning' && (
        <div className="af-body af-wait" role="status">
          <span className="af-spinner" aria-hidden="true" />
          <p><b>{linked ? 'Asking Claude…' : 'Working out the plan…'}</b></p>
          <p className="muted small">{linked ? 'Deciding how many of each to plant and what else would suit. This usually takes 10–20 seconds.' : 'Placing each crop where it will do best.'}</p>
          <button onClick={() => { runId.current++; setStep('pick'); }}>Cancel</button>
        </div>
      )}

      {step === 'review' && result && review && (
        <Review
          result={result} review={review} overrides={overrides} setOverrides={setOverrides} amounts={amounts} setAmounts={setAmounts} leftOut={leftOut} setLeftOut={setLeftOut}
          onBack={() => setStep('pick')}
          onApply={(skip, count, where) => {
            removeWithUndo(`Auto-fill added ${count} planting${count === 1 ? '' : 's'} to ${where}`, (g) => applyPlan(g, review.plan, skip));
            ref.current?.close();
          }}
        />
      )}
    </dialog>
  );
}

function Review({ result, review, overrides, setOverrides, amounts, setAmounts, leftOut, setLeftOut, onBack, onApply }: {
  result: Result; review: { quantities: Quantities; plan: FillPlan }; overrides: Record<string, number>; setOverrides: (o: Record<string, number>) => void;
  amounts: Record<string, number>; setAmounts: (a: Record<string, number>) => void;
  leftOut: Set<string>; setLeftOut: (s: Set<string>) => void; onBack: () => void; onApply: (skip: Set<string>, count: number, where: string) => void;
}) {
  const { advice } = result;
  const { plan, quantities } = review;
  // Rows keep the place they first appeared in: a crop whose number is set by hand is planned earlier (it
  // gets its squares first), and without this its row would jump up the list under the pointer.
  const order = useRef<string[]>([]);
  for (const c of plan.crops) if (!order.current.includes(`${c.role}:${c.plantId}`)) order.current.push(`${c.role}:${c.plantId}`);
  const rows = [...plan.crops].sort((a, b) => order.current.indexOf(`${a.role}:${a.plantId}`) - order.current.indexOf(`${b.role}:${b.plantId}`));
  // Setting one suggested or fall crop's number fixes the others at what they show now, so they don't
  // reshuffle around it: each keeps its number while there is room (and says so when there isn't), and
  // only squares that are freed get something new.
  const setAmount = (key: string, v: number) => {
    const next: Record<string, number> = {};
    for (const r of rows) {
      if (r.role === 'pick') continue;
      const k = `${r.role}:${r.plantId}`;
      const n = k === key ? v : (amounts[k] ?? r.placed);
      if (n >= 1) next[k] = n;
    }
    setAmounts(next);
  };
  const bedName = (id: string) => result.fillBeds.find((b) => b.bed.id === id)?.bed.name ?? 'bed';
  // A crop can be in the plan twice (a spring suggestion and a fall follow-on), so "left out" is per crop and role.
  const skip = new Set(plan.proposals.filter((p) => leftOut.has(`${p.role}:${p.planting.plantId}`)).map((p) => p.planting.id));
  const kept = plan.proposals.filter((p) => !skip.has(p.planting.id));
  const bedsUsed = [...new Set(kept.map((p) => p.bedId))];
  const picksCount = plan.crops.filter((c) => c.role === 'pick').length;
  const beforeCrops = plan.crops.filter((c) => c.role === 'before').length;
  const followCrops = plan.crops.filter((c) => c.role === 'follow').length;
  const emptyLeft = Object.values(plan.emptyLeft).reduce((a, b) => a + b, 0);
  const lines = warningLines(plan.newWarnings.map((w) => w.warning));
  const problems = plan.crops.filter((c) => c.shortfall);
  const claudeOk = advice.source === 'claude';

  return (
    <>
      <div className="af-body">
        <div className={`af-who ${claudeOk ? 'claude' : ''}`}>
          <Icon name={claudeOk ? 'sparkle' : 'sprout'} size={16} />
          <div className="grow">
            <b>{claudeOk ? 'Claude’s plan' : 'Built-in plan'}</b>
            {advice.summary && <p className="small">{advice.summary}</p>}
            {!claudeOk && <p className="small muted">{advice.note ?? 'Claude isn’t linked, so the amounts are rough estimates from typical yields.'}</p>}
            {claudeOk && advice.note && <p className="small muted">{advice.note}</p>}
          </div>
        </div>

        <p className="small">
          <b>{kept.length}</b> planting{kept.length === 1 ? '' : 's'} in {bedsUsed.length} bed{bedsUsed.length === 1 ? '' : 's'}
          {picksCount ? <> · your {picksCount} pick{picksCount === 1 ? '' : 's'} first, then {plan.crops.filter((c) => c.role === 'suggested').length} suggested crops</> : null}
          {beforeCrops ? <> · {beforeCrops} early-spring crop{beforeCrops === 1 ? '' : 's'} ahead of the summer ones</> : null}
          {followCrops ? <> · {picksCount || beforeCrops ? 'then ' : ''}{followCrops} cool-season crop{followCrops === 1 ? '' : 's'} to follow the summer ones</> : null}
          {emptyLeft ? <> · <span className="muted">{emptyLeft} square{emptyLeft === 1 ? '' : 's'} left empty (nothing else suits them)</span></> : null}
        </p>

        {(quantities.trimmed.length > 0 || quantities.dropped.length > 0 || problems.length > 0) && (
          <ul className="af-problems small">
            {quantities.dropped.map((id) => <li key={id}><Status tone="warning"><b>{PLANT_BY_ID[id].name}</b> left out: there wasn’t room for it after the crops above it in your list.</Status></li>)}
            {quantities.trimmed.map((t) => <li key={t.plantId}><Status tone="info"><b>{PLANT_BY_ID[t.plantId].name}</b> cut from {t.from} to {t.to} plants to fit the space.</Status></li>)}
            {problems.map((c) => <li key={c.plantId}><Status tone="warning"><b>{PLANT_BY_ID[c.plantId].name}:</b> {c.shortfall}</Status></li>)}
          </ul>
        )}

        <ul className="af-plan" aria-label="Crops in the plan">
          {rows.map((c) => {
            const plant = PLANT_BY_ID[c.plantId];
            const key = `${c.role}:${c.plantId}`;
            // Your picks are sized before planning (and cut to fit); suggested and fall crops by a count set here.
            const shown = c.role === 'pick' ? overrides[c.plantId] ?? c.wanted : amounts[key] ?? c.placed;
            const mine = plan.proposals.filter((p) => p.planting.plantId === c.plantId && p.role === c.role);
            const beds = [...new Set(mine.map((p) => bedName(p.bedId)))];
            const first = mine.map((p) => p.planting.plannedOn!).sort()[0];
            const on = !leftOut.has(key);
            return (
              <li key={key} className={on ? '' : 'out'}>
                <label className="af-include">
                  <input type="checkbox" checked={on} onChange={() => { const s = new Set(leftOut); if (on) s.add(key); else s.delete(key); setLeftOut(s); }} aria-label={`Include ${plant.name}${c.role === 'follow' ? ' (fall crop)' : c.role === 'before' ? ' (spring crop)' : ''}`} />
                </label>
                <PlantIcon className="pi-icon" id={c.plantId} />
                <div className="grow">
                  <div><b>{plant.name}</b> <span className={`af-tag ${roleClass(c.role)}`}>{TAGS[c.role]}</span></div>
                  <div className="small muted">
                    {c.placed === 0
                      ? <span className="af-notplanted">{c.shortfall ?? 'Not planted'}</span>
                      : <>{c.squares} square{c.squares === 1 ? '' : 's'}{beds.length ? ` in ${beds.join(', ')}` : ''}{first ? ` · from ${fmtDate(first)}` : ''}</>}
                  </div>
                  {c.reason && <div className="small">{c.reason}</div>}
                </div>
                <label className="af-qty small">
                  {c.role === 'pick' ? (
                    <NumberInput value={shown} min={1} max={500} label={`Plants of ${plant.name}`} onChange={(v) => setOverrides({ ...overrides, [c.plantId]: Math.round(v) })} />
                  ) : (
                    <NumberInput value={shown} min={1} max={500} label={`Plants of ${plant.name}${c.role === 'follow' ? ' (fall crop)' : c.role === 'before' ? ' (spring crop)' : ''}`} onChange={(v) => setAmount(key, Math.round(v))} />
                  )}
                  {plantsWord(shown)}
                </label>
              </li>
            );
          })}
          {!plan.crops.length && <li className="muted small">Nothing could be placed. {problems.length ? '' : 'Try other beds or crops.'}</li>}
        </ul>

        {lines.length > 0 && (
          <div className="af-checks">
            <b className="small">Heads-up on the Beds page</b>
            <ul className="small">{lines.slice(0, 5).map((l, i) => <li key={i}><Status tone={l.level === 'bad' ? 'critical' : l.level === 'warn' ? 'warning' : 'info'}>{l.message}{l.count > 1 ? ` (${l.count} squares)` : ''}</Status></li>)}</ul>
          </div>
        )}

        <div className="af-previews">
          {result.fillBeds.filter((fb) => plan.proposals.some((p) => p.bedId === fb.bed.id)).map((fb) => (
            <MiniBed key={fb.bed.id} bed={fb.bed} season={result.req.season} plan={plan} skip={skip} />
          ))}
        </div>
        <p className="muted small af-legend"><span className="af-swatch pick" /> your picks <span className="af-swatch suggested" /> suggested <span className="af-swatch old" /> already planned for {result.req.season}{followCrops > 0 && <> <span className="af-swatch fall" /> a fall crop follows it (small picture in the corner)</>}</p>
        <p className="muted small">Change any number to plant more or fewer of a crop. The other suggested{followCrops > 0 ? ' and fall' : ''} crops keep their numbers while there is room; one that no longer fits says so, and squares that are freed are filled with something else.</p>
        <p className="muted small">The squares on the Beds grid show a planted crop’s picture from its start date; use the date slider there to see them grow in. Everything added here can be moved, changed or removed like any other planting.</p>
      </div>
      <div className="af-foot">
        <button onClick={onBack}>Back</button>
        <span className="grow" />
        <button className="primary" disabled={!kept.length} onClick={() => onApply(skip, kept.length, bedsUsed.map(bedName).join(', '))}>
          Add {kept.length} planting{kept.length === 1 ? '' : 's'} to the plan
        </button>
      </div>
    </>
  );
}

/** A small picture of one bed after the plan: what's already planned this season, and what would be added. */
function MiniBed({ bed, season, plan, skip }: { bed: Bed; season: number; plan: FillPlan; skip: Set<string> }) {
  const w = Math.round(bed.widthFt);
  const h = Math.round(bed.lengthFt);
  const size = Math.max(10, Math.min(30, Math.floor(300 / Math.max(1, w))));
  // `first` = an early-spring crop planned ahead of the main crop; `then` = a fall crop planned after it.
  const cells = new Map<number, { plantId: string; kind: 'old' | Role; anchor: boolean; first?: string; then?: string }>();
  for (const pl of bed.plantings) if (pl.season === season && PLANT_BY_ID[pl.plantId]) for (const [c, r] of cellsOf(pl)) if (c < w && r < h) cells.set(r * w + c, { plantId: pl.plantId, kind: 'old', anchor: pl.col === c && pl.row === r });
  let added = 0;
  // Summer-side crops first, so early-spring and fall crops always land on top of what they share a square with.
  const mine = plan.proposals.filter((p) => p.bedId === bed.id && !skip.has(p.planting.id));
  for (const p of [...mine.filter((q) => q.role !== 'follow' && q.role !== 'before'), ...mine.filter((q) => q.role === 'before'), ...mine.filter((q) => q.role === 'follow')]) {
    added++;
    for (const [c, r] of cellsOf(p.planting)) {
      const i = r * w + c;
      const prev = cells.get(i);
      if (p.role === 'before' && prev) cells.set(i, { ...prev, first: p.planting.plantId, then: prev.then ?? p.planting.plantId });
      else if (p.role === 'follow' && prev) cells.set(i, { ...prev, then: p.planting.plantId });
      else cells.set(i, { plantId: p.planting.plantId, kind: p.role, anchor: p.planting.col === c && p.planting.row === r });
    }
  }
  return (
    <figure className="af-mini">
      <figcaption className="small"><b>{bed.name}</b> <span className="muted">+{added}</span></figcaption>
      <div className="af-mini-grid" role="img" aria-label={`${bed.name} after auto-fill: ${cells.size} of ${w * h} squares planted`} style={{ gridTemplateColumns: `repeat(${w}, ${size}px)`, ['--cell' as string]: `${size}px` }}>
        {Array.from({ length: w * h }, (_, i) => {
          const c = cells.get(i);
          return (
            <span key={i} className={`af-cell ${c ? roleClass(c.kind) : 'empty'}${c?.then ? ' has-then' : ''}`} title={c ? `${c.first ? `${PLANT_BY_ID[c.first].name} in spring, then ` : ''}${PLANT_BY_ID[c.plantId].name}${c.kind === 'old' ? ' (already planned)' : ''}${c.then && c.then !== c.first ? `, then ${PLANT_BY_ID[c.then].name} in the fall` : ''}` : 'Empty'}>
              {c && c.anchor && size >= 16 && <PlantIcon id={c.plantId} />}
              {c?.then && size >= 16 && <span className="af-then"><PlantIcon id={c.then} /></span>}
            </span>
          );
        })}
      </div>
    </figure>
  );
}
