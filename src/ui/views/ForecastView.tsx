import { useMemo, useState } from 'react';
import { useGarden } from '../state/garden.tsx';
import { WEATHER_CODES } from '../../core/weather/weather.ts';
import { gdd, simulateGrowth } from '../../core/crops/growth.ts';
import { daySamples } from '../../core/sun/samples.ts';
import { pointDay } from '../../core/sun/spot.ts';
import { cToF, fmtDate, mmToIn, parseIso } from '../../core/shared/util.ts';
import { useMediaQuery } from '../hooks.ts';
import { Chart } from '../components/Chart.tsx';
import { Status } from '../components/Field.tsx';
import { HelpTip, PageHeader } from '../components/Page.tsx';
import { rampCss, DLI_SCALE_MAX } from '../sunColors.ts';
import { PlantIcon } from '../components/PlantIcon.tsx';

/** Daily-detail rows shown before "Show all": the coming week. */
const WEEK = 7;

export function ForecastView() {
  const { garden, weather, weatherError, refreshWeather, shadeSite: site } = useGarden();
  const isCompact = useMediaQuery('(max-width: 700px)');

  const forecast = useMemo(() => (weather ? weather.daily.filter((d) => d.date >= weather.today) : []), [weather]);
  const [allDays, setAllDays] = useState(false);
  const [chartTab, setChartTab] = useState<'temp' | 'water'>('temp');

  const alerts = useMemo(() => {
    if (!weather) return [];
    const out: { date: string; level: 'warn' | 'bad'; message: string }[] = [];
    for (const bed of garden.beds)
      for (const pl of bed.plantings) {
        if (!pl.plantedOn) continue;
        const r = simulateGrowth(pl, weather.daily, { today: weather.today, sunHours: bed.analysis?.sunHours, horizonDays: 16 });
        r?.warnings.forEach((w) => out.push({ date: w.date, level: w.level, message: `${bed.name}: ${w.message}` }));
      }
    const seen = new Set<string>();
    return out.filter((a) => (seen.has(a.date + a.message) ? false : (seen.add(a.date + a.message), true))).sort((a, b) => a.date.localeCompare(b.date));
  }, [garden.beds, weather]);

  const bedLight = useMemo(() => {
    const days = forecast.slice(0, 7);
    return garden.beds.map((bed) => ({
      bed,
      days: days.map((d) => {
        const date = parseIso(d.date);
        const clearMJ = daySamples(site, date, 15).reduce((s, x) => s + (x.dni * x.sinEl + x.dhi) * x.dtH * 3600, 0) / 1e6;
        const clearness = d.radiationMJ != null && clearMJ > 0 ? Math.min(1.1, Math.max(0.05, d.radiationMJ / clearMJ)) : 1;
        const p = pointDay(site, bed.x + bed.widthFt / 2, bed.y + bed.lengthFt / 2, bed.heightFt, date, 15);
        const sunFrac = d.sunshineH != null && p.daylightH ? Math.min(1, d.sunshineH / p.daylightH) : clearness;
        return { date: d.date, dli: p.dli * clearness, sun: p.sunHours * sunFrac };
      }),
    }));
  }, [garden.beds, forecast, site]);

  if (weatherError) return <div className="view"><PageHeader title="Weather" /><section className="section"><Status tone="critical">Couldn’t load the weather: {weatherError}</Status> <button className="small" onClick={refreshWeather}>Try again</button></section></div>;
  if (!weather) return <div className="view"><p className="muted">Loading forecast…</p></div>;

  const frostDays = forecast.filter((d) => d.tMinC <= 0);
  const labels = forecast.map((d) => fmtDate(d.date, { weekday: 'short', day: 'numeric' }));
  const shownDays = allDays ? forecast : forecast.slice(0, WEEK);
  const updatedAt = new Date(weather.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="view forecast-view">
      <PageHeader
        title="Weather"
        sub={<>{site.name} · Updated {updatedAt}</>}
        actions={<button className="small" onClick={refreshWeather}>Refresh</button>}
      />

      {(alerts.length > 0 || frostDays.length > 0) && (
        <section className="section fc-alerts" aria-label="Weather alerts">
          <ul className="warnings">
            {frostDays.length > 0 && <li><Status tone="critical">Frost forecast on {frostDays.map((d) => fmtDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' })).join(', ')} (low {cToF(Math.min(...frostDays.map((d) => d.tMinC))).toFixed(0)}°F)</Status></li>}
            {alerts.slice(0, 12).map((a, i) => <li key={i}><Status tone={a.level === 'bad' ? 'critical' : 'warning'}>{fmtDate(a.date, { weekday: 'short', month: 'short', day: 'numeric' })} — {a.message}</Status></li>)}
          </ul>
        </section>
      )}

      <section className="section fc-charts">
        <div className="section-head">
          <h3>16-day outlook</h3>
          {isCompact && (
            <div className="segmented small" role="tablist" aria-label="Forecast chart">
              <button role="tab" aria-selected={chartTab === 'temp'} className={chartTab === 'temp' ? 'active' : ''} onClick={() => setChartTab('temp')}>Temperature</button>
              <button role="tab" aria-selected={chartTab === 'water'} className={chartTab === 'water' ? 'active' : ''} onClick={() => setChartTab('water')}>Rain &amp; ET₀</button>
            </div>
          )}
        </div>
        {(!isCompact || chartTab === 'temp') && (
          <Chart
            ariaLabel="Forecast high and low temperatures"
            title="Temperature, °F"
            labels={labels}
            formatLabel={(_, i) => fmtDate(forecast[i].date, { weekday: 'long', month: 'short', day: 'numeric' })}
            series={[
              { id: 'hi', label: 'High', color: 'var(--series-2)', kind: 'line', values: forecast.map((d) => cToF(d.tMaxC)) },
              { id: 'lo', label: 'Low', color: 'var(--series-1)', kind: 'line', values: forecast.map((d) => cToF(d.tMinC)) },
            ]}
            refLines={[{ y: 32, label: 'Frost 32°F' }]}
            format={(v) => `${v.toFixed(0)}°`}
            height={185}
          />
        )}
        {(!isCompact || chartTab === 'water') && (
          <Chart
            ariaLabel="Forecast rain and water loss (evapotranspiration)"
            title="Rain vs. water loss (ET₀), inches"
            labels={labels}
            formatLabel={(_, i) => fmtDate(forecast[i].date, { weekday: 'long', month: 'short', day: 'numeric' })}
            series={[
              { id: 'rain', label: 'Rain', color: 'var(--series-1)', kind: 'bar', values: forecast.map((d) => mmToIn(d.precipMm)) },
              { id: 'et0', label: 'Water loss (ET₀)', color: 'var(--series-2)', kind: 'bar', values: forecast.map((d) => mmToIn(d.et0Mm)) },
            ]}
            format={(v) => `${v.toFixed(2)}"`}
            height={170}
          />
        )}
      </section>

      <section className="section fc-daily">
        <div className="section-head">
          <h3>Daily detail</h3>
          {forecast.length > WEEK && (
            <button className="link small" onClick={() => setAllDays((v) => !v)}>{allDays ? 'Show 7 days' : `Show all ${forecast.length} days`}</button>
          )}
        </div>

        {isCompact ? (
          <ul className="hairline-list fc-day-list">
            {shownDays.map((d) => {
              const wc = WEATHER_CODES[d.weatherCode ?? -1];
              const isFrost = d.tMinC <= 0;
              const isRain = d.precipMm >= 6;
              const rainStr = d.precipMm >= 0.25
                ? `${mmToIn(d.precipMm).toFixed(2)}"${d.precipProb != null && d.precipProb >= 10 ? ` (${d.precipProb}%)` : ''}`
                : d.precipProb != null && d.precipProb >= 10
                  ? `${d.precipProb}%`
                  : '—';
              return (
                <li key={d.date} className={`fc-day-row ${isFrost ? 'row-frost' : isRain ? 'row-rain' : ''}`}>
                  <div className="fc-day-top">
                    <span className="fc-day-name">
                      <b>{d.date === weather.today ? 'Today' : fmtDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' })}</b>
                      {wc && <span className="muted small"> · <span aria-hidden="true">{wc[1]}</span> {wc[0]}</span>}
                    </span>
                    <span className="fc-day-temps tabular">
                      {isFrost && <Status tone="critical">frost</Status>}
                      <b>{cToF(d.tMaxC).toFixed(0)}°</b><span className="muted"> / {cToF(d.tMinC).toFixed(0)}°</span>
                    </span>
                  </div>
                  <div className="fc-day-metrics small muted tabular">
                    <span className={isRain ? 'fc-rain-hi' : undefined}>Rain {rainStr}</span>
                    <span>ET₀ {mmToIn(d.et0Mm).toFixed(2)}"</span>
                    <span>{d.sunshineH != null ? `${d.sunshineH.toFixed(1)}h sun` : '— sun'}</span>
                    <span>{(gdd(d) * 1.8).toFixed(0)} GDD</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Day</th><th>Sky</th><th>High / Low</th><th>Rain</th><th title="Reference evapotranspiration (ET₀): how much water a lawn-like crop would lose that day">Water loss</th><th>Sunshine</th><th title="Growing degree-days above 50°F: how much warmth warm-season crops got">Warmth (GDD)</th></tr></thead>
              <tbody>
                {shownDays.map((d) => {
                  const wc = WEATHER_CODES[d.weatherCode ?? -1];
                  return (
                    <tr key={d.date} className={d.tMinC <= 0 ? 'row-frost' : d.precipMm >= 6 ? 'row-rain' : undefined}>
                      <td className="tabular">{d.date === weather.today ? <b>Today</b> : fmtDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                      <td>{wc ? <><span aria-hidden="true">{wc[1]}</span> {wc[0]}</> : '—'}</td>
                      <td className="tabular">{cToF(d.tMaxC).toFixed(0)}° / {cToF(d.tMinC).toFixed(0)}° {d.tMinC <= 0 && <Status tone="critical">frost</Status>}</td>
                      <td className="tabular">{d.precipMm >= 0.25 ? <>{mmToIn(d.precipMm).toFixed(2)}"</> : <span className="muted">—</span>}{d.precipProb != null && d.precipProb >= 10 ? <span className="muted"> · {d.precipProb}%</span> : ''}</td>
                      <td className="tabular">{mmToIn(d.et0Mm).toFixed(2)}"</td>
                      <td className="tabular">{d.sunshineH != null ? `${d.sunshineH.toFixed(1)} h` : '—'}</td>
                      <td className="tabular">{(gdd(d) * 1.8).toFixed(0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {bedLight.length > 0 && (
        <section className="section fc-light">
          <div className="section-head">
            <div className="row gap">
              <h3>Sunlight forecast by bed</h3>
              <HelpTip label="About sunlight forecast">
                <p>Each bed’s modelled shading for that date, scaled by forecast cloudiness. Top number is daily light integral (mol/m²/day); bottom is direct-sun hours.</p>
              </HelpTip>
            </div>
          </div>
          <table className="table heat heat-compact">
            <thead>
              <tr>
                <th>Bed</th>
                {bedLight[0].days.map((d) => {
                  const dt = parseIso(d.date);
                  const wd = dt.toLocaleDateString(undefined, { weekday: 'short' });
                  const dom = dt.getDate();
                  return (
                    <th key={d.date}>
                      <span className="heat-day-full">{wd} {dom}</span>
                      <span className="heat-day-short" aria-hidden="true">{wd[0]}<span className="block muted">{dom}</span></span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {bedLight.map(({ bed, days }) => (
                <tr key={bed.id}>
                  <td>
                    <span className="heat-bed-name">{bed.name}</span>
                    <div className="heat-bed-icons muted small">{[...new Set(bed.plantings.map((p) => p.plantId))].map((id) => <PlantIcon key={id} id={id} />)}</div>
                  </td>
                  {days.map((d) => (
                    <td key={d.date} style={{ background: rampCss(d.dli / DLI_SCALE_MAX) }} className="tabular">
                      <b>{d.dli.toFixed(0)}</b>
                      <div className="heat-sub">{d.sun.toFixed(1)}h</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
