// Each bed’s crops and soil water, with its probe beside it.
import type { LinkedSensor, WeatherBundle } from '../../../core/model/types.ts';
import { useGarden } from '../../state/garden.tsx';
import { evaluateBed } from '../../../core/water/balance.ts';
import { occupancyAt } from '../../../core/planning/occupancy.ts';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { sensorEntityIds } from '../../../core/water/sensors.ts';
import { parseIso } from '../../../core/shared/util.ts';
import { Meter } from '../../components/Chart.tsx';
import { Status } from '../../components/Field.tsx';
import { describeLinkedSensor, type SensorReading } from '../../sensors.tsx';
import { PlantIcon } from '../../components/PlantIcon.tsx';

/** Unified Beds & sensors hairline section: folds each bed's linked moisture sensor into its bed row to eliminate duplication. */
export function BedsAndSensors({
  weather,
  sensorValues,
  sensorError,
  sensorLoaded,
}: {
  weather: WeatherBundle;
  sensorValues: Record<string, SensorReading>;
  sensorError: string | null;
  sensorLoaded: boolean;
}) {
  const { garden, irrigation, readings, server, setSelectedBedId, setTab, openSiteStep } = useGarden();
  const linked = garden.sensors ?? [];
  const nowTs = Date.now();
  const judge = sensorLoaded && !sensorError;
  const noReadings = !!sensorError && linked.length > 0 && sensorEntityIds(linked).every((id) => sensorValues[id]?.value == null);

  // Map each linked sensor to its matching bed (by moisture entity) so soil probes aren't repeated in two boxes.
  const usedSensorIds = new Set<string>();
  const bedSensorMap = new Map<string, LinkedSensor>();
  for (const bed of garden.beds) {
    if (!bed.irrigation.moistureEntity) continue;
    const match = linked.find((s) => s.moisture === bed.irrigation.moistureEntity);
    if (match) {
      bedSensorMap.set(bed.id, match);
      usedSensorIds.add(match.id);
    }
  }
  const extraSensors = linked.filter((s) => !usedSensorIds.has(s.id));

  if (!garden.beds.length && !linked.length) {
    return (
      <section className="section">
        <div className="section-head"><h3>Beds</h3></div>
        <p className="small muted">No beds yet. Once you add one, its crops and soil water show here.</p>
        <div className="row gap wrap">
          <button onClick={() => openSiteStep('beds')}>Find a sunny spot</button>
          <button className="link small" onClick={() => setTab('beds')}>Add a bed directly</button>
        </div>
      </section>
    );
  }

  const now = parseIso(weather.today);
  const withCrops = garden.beds.map((bed) => {
    const occ = occupancyAt(bed, garden.site, now);
    return { bed, occ, growing: [...new Set(occ.filter(Boolean).map((id) => bed.plantings.find((p) => p.id === id)!.plantId))] };
  });
  const activeBeds = withCrops.filter((x) => x.growing.length > 0);
  const emptyBeds = withCrops.filter((x) => x.growing.length === 0);

  return (
    <section className="section beds-sensors">
      <div className="section-head">
        <h3>{linked.length > 0 ? 'Beds & sensors' : 'Beds'}</h3>
        {(server || linked.length > 0) && <button className="link small" onClick={() => setTab('settings')}>Manage</button>}
      </div>
      {sensorError && <Status tone="warning">Couldn’t read Home Assistant: {sensorError}</Status>}
      {noReadings && <p className="muted small">{linked.length} linked sensor{linked.length > 1 ? 's' : ''} will show once Home Assistant answers.</p>}

      <ul className="hairline-list bs-list">
        {activeBeds.map(({ bed, occ, growing }) => {
          const ev = evaluateBed(bed, weather, irrigation?.events ?? [], readings[bed.id]);
          const day = ev.sim.days.find((d) => d.date === weather.today);
          const avail = day?.available ?? (ev.sensorFraction != null ? Math.min(1, ev.sensorFraction) : null);
          const refill = ev.sim.taw > 0 ? 1 - ev.sim.raw / ev.sim.taw : undefined;
          const tone = ev.rec.action === 'water-now' ? 'critical' : ev.rec.action === 'water-soon' ? 'warning' : ev.rec.action === 'rain-expected' ? 'info' : 'good';
          const linkedSensor = bedSensorMap.get(bed.id);
          const sd = linkedSensor && !noReadings ? describeLinkedSensor(garden, linkedSensor, sensorValues, judge, nowTs) : null;
          return (
            <li key={bed.id} className="bs-row">
              <button className="bs-bed-btn" onClick={() => { setSelectedBedId(bed.id); setTab('beds'); }}>
                <div className="row between gap">
                  <span><b>{bed.name}</b> <span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} · {occ.filter(Boolean).length}/{occ.length}</span></span>
                  {avail != null && (
                    <span className="small tabular">
                      <b>{Math.round(avail * 100)}%</b>
                      {sd?.moistureText ? <span className={`muted ${sd.moistureStale ? 'sn-stale' : ''}`}> · probe {sd.moistureText}</span> : ev.sensorFraction != null ? <span className="muted"> · sensor</span> : null}
                    </span>
                  )}
                </div>
                <div className="bs-bed-meta">
                  <span className="bed-card-icons" aria-label="Growing now">{growing.map((id) => <span key={id} title={PLANT_BY_ID[id].name}><PlantIcon id={id} /></span>)}</span>
                  {avail != null && (
                    <span className="bs-meter-wrap">
                      <Meter value={avail} tone={tone} refMark={refill} label={`${bed.name} soil water`} />
                    </span>
                  )}
                </div>
              </button>
              <SensorProblems problems={sd?.problems} />
            </li>
          );
        })}

        {emptyBeds.map(({ bed }) => {
          const linkedSensor = bedSensorMap.get(bed.id);
          const sd = linkedSensor && !noReadings ? describeLinkedSensor(garden, linkedSensor, sensorValues, judge, nowTs) : null;
          return (
            <li key={bed.id} className="bs-row bs-empty-row">
              <button className="bs-bed-btn" onClick={() => { setSelectedBedId(bed.id); setTab('beds'); }}>
                <div className="row between gap">
                  <span><b>{bed.name}</b> <span className="muted small tabular">{bed.widthFt}×{bed.lengthFt} · empty</span></span>
                  {sd?.moistureText && (
                    <span className={`small tabular muted ${sd.moistureStale ? 'sn-stale' : ''}`}>probe {sd.moistureText}</span>
                  )}
                </div>
              </button>
              <SensorProblems problems={sd?.problems} />
            </li>
          );
        })}

        {!noReadings && extraSensors.map((s) => {
          const sd = describeLinkedSensor(garden, s, sensorValues, judge, nowTs);
          const vals = [
            sd.moistureText && { k: 'm', text: sd.moistureText, stale: sd.moistureStale },
            sd.tempText && { k: 't', text: sd.tempText, stale: sd.tempStale },
            sd.humidityText && { k: 'h', text: sd.humidityText, stale: sd.humidityStale },
          ].filter(Boolean) as { k: string; text: string; stale: boolean }[];
          return (
            <li key={s.id} className={`bs-row bs-sensor-row ${sd.dry ? 'dry' : ''}`}>
              <div className="row between gap">
                <span className="sn-name small">{s.name}</span>
                <span className="sn-vals tabular small">
                  {vals.map((v) => <span key={v.k} className={v.stale ? 'sn-stale' : undefined}>{v.text}</span>)}
                </span>
              </div>
              <SensorProblems problems={sd.problems} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SensorProblems({ problems = [] }: { problems?: { id: string; text: string }[] }) {
  const { setTab } = useGarden();
  if (!problems.length) return null;
  return (
    <div className="sn-problem small">
      {problems.map((p) => <span key={p.id} className="block">{p.text}</span>)}
      <button className="link small" onClick={() => setTab('settings')}>Check in Settings</button>
    </div>
  );
}
