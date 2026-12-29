// One line on where the season stands, and the setup still to do.
import { useGarden } from '../../state/garden.tsx';
import { inWords, nextFrosts, planCoverage } from '../../../core/today/seasonstrip.ts';
import { frostDatesStale } from '../../../core/weather/weather.ts';
import { firstOpenStep, hasSampleData, setupSteps } from '../../../core/gardenfile/setup.ts';
import { fmtDate } from '../../../core/shared/util.ts';
import { useFrostEstimate } from '../../frost.ts';
import { Status } from '../../components/Field.tsx';
import { Icon } from '../../components/Icon.tsx';

/** Compact relative span for the 1-line Season bar ("4 mo", "3 wk", "5 d", "today"). */
export function shortSpan(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 14) return `${days} d`;
  if (days < 56) return `${Math.round(days / 7)} wk`;
  return `${Math.round(days / 30)} mo`;
}

/**
 * Compact 1-line hairline summary of the next frost date and season plan coverage.
 * Expands automatically only when frost dates are stale and need estimation.
 */
export function SeasonStrip({ todayIso }: { todayIso: string }) {
  const { garden, setTab, setSelectedBedId, setUrlSeason } = useGarden();
  const frost = useFrostEstimate();
  const stale = frostDatesStale(garden.site);
  const frosts = nextFrosts(garden.site, todayIso);
  const nextFrost = frosts[0];
  const cov = planCoverage(garden, todayIso);
  const unplanned = cov ? cov.beds - cov.bedsPlanned : 0;
  const plan = () => {
    if (!cov) return;
    if (cov.firstUnplannedBedId) setSelectedBedId(cov.firstUnplannedBedId);
    setUrlSeason(cov.year);
    setTab('beds');
  };
  const frostTitle = frosts.map((f) => `${f.kind === 'first' ? 'First' : 'Last'} frost ~${fmtDate(f.date)} (${inWords(f.days)})`).join(' · ');
  return (
    <section className="season-bar" aria-label="The season">
      <div className="season-bar-row">
        <span className="season-bar-text small" title={frostTitle}>
          {nextFrost && (
            <>
              <span className="season-bar-item">
                <b>{nextFrost.kind === 'first' ? 'First frost' : 'Last frost'}</b> ~{fmtDate(nextFrost.date)} <span className="muted tabular">({shortSpan(nextFrost.days)})</span>
              </span>
              {frosts[1] && (
                <span className="season-bar-second muted"> · {frosts[1].kind === 'first' ? 'First' : 'Last'} ~{fmtDate(frosts[1].date)}</span>
              )}
            </>
          )}
          {cov && (
            <>
              {nextFrost && <span className="muted"> · </span>}
              {cov.plantings === 0 ? (
                <span><b>{cov.year}</b>: nothing planned</span>
              ) : (
                <span><b>{cov.year}</b>: <span className="tabular">{cov.plantings}</span><span className="season-bar-word"> planting{cov.plantings === 1 ? '' : 's'}</span> in <span className="tabular">{cov.bedsPlanned}/{cov.beds}</span> bed{cov.beds === 1 ? '' : 's'}</span>
              )}
            </>
          )}
        </span>
        {cov && unplanned > 0 && (
          <button className="link small season-bar-cta" onClick={plan}>
            Plan →
          </button>
        )}
      </div>
      {frost.msg ? (
        <div className="strip-frostcheck"><Status tone={frost.msg.tone}>{frost.msg.tone === 'good' ? 'Frost dates updated. ' : ''}{frost.msg.text}</Status></div>
      ) : stale ? (
        <div className="strip-frostcheck">
          <Status tone="warning">Frost dates aren’t set for this location yet.</Status>
          <button className="small primary" disabled={frost.busy} onClick={() => frost.run(garden.site.lat, garden.site.lon)}>{frost.busy ? 'Reading 10 years of weather…' : 'Estimate from local weather'}</button>
        </div>
      ) : null}
    </section>
  );
}

/** Slim 1-line setup banner; opens Site & sun directly at the next step. */
export function SetupBanner() {
  const { garden, openSiteStep } = useGarden();
  const steps = setupSteps(garden);
  const done = steps.filter((s) => s.done).length;
  const sample = hasSampleData(garden);
  if (done === steps.length && !sample) return null;
  const next = steps.find((s) => s.id === firstOpenStep(steps))!;
  return (
    <section className="setup-banner" aria-label="Yard setup">
      <button className="setup-banner-main" onClick={() => openSiteStep(sample ? 'yard' : next.id)}>
        <span className="setup-banner-label">
          <b>{sample ? 'Sample garden' : 'Finish setup'}</b>
          <span className="muted"> · {sample ? 'Set up my yard' : `Next: ${next.title}`} </span>
          <span className="muted tabular">({done}/{steps.length})</span>
        </span>
        <span className="setup-banner-cta small">
          {sample ? 'Start' : 'Continue'} <Icon name="arrow" size={14} />
        </span>
      </button>
    </section>
  );
}
