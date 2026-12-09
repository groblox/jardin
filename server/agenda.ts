// Server-side daily agenda: notifications (digest + frost alerts) through a Home Assistant
// notify service, and Jardin sensors published into Home Assistant.
import type { Garden } from '../src/core/types.ts';
import { buildAgenda, agendaDigest, type AgendaItem } from '../src/core/today.ts';
import { evaluateBed } from '../src/core/water.ts';
import { mmToIn } from '../src/core/util.ts';
import { getForecast, getSeasonWeather } from './weather.ts';
import { callService, entityLite, getStates, haMode, readSensor, setState } from './ha.ts';
import { irrigationState } from './irrigation.ts';
import { sendPushover } from './pushover.ts';
import { checkReading, freshValues, sensorEntityIds, type EntityReading } from '../src/core/sensors.ts';
import { discoverSoilProbes, plantingProbeIds, type SoilProbe } from '../src/core/soilprobes.ts';
import { applyMarks } from '../src/core/agendamarks.ts';
import { appLink, notificationTarget, type LinkTarget } from '../src/core/links.ts';
import { readJson, writeJson } from './store.ts';

interface NotifyState {
  lastDigest?: string;
  lastFrost?: string;
  lastPublish?: string;
  lastError?: string;
  /** After a failed send, notifications wait until then (hourly retries, not every tick). */
  retryAfter?: string;
  sent: { at: string; title: string; message: string; url?: string }[];
}

let st: NotifyState = { sent: [] };
let getGarden: () => Garden;

export async function initAgenda(gardenGetter: () => Garden) {
  getGarden = gardenGetter;
  st = { ...st, ...(await readJson<NotifyState>('notify.json', st)) };
  setInterval(() => tick().catch((e) => (st.lastError = String(e?.message ?? e))), 5 * 60000);
  setTimeout(() => tick().catch((e) => (st.lastError = String(e?.message ?? e))), 15000);
}

export function notifyStatus() {
  return { ...st, sent: st.sent.slice(-10), mode: haMode() };
}

/** A bed's moisture value, or null when there is none to act on (no sensor, unavailable, stale). */
const bedReading = async (entity: string | undefined) => checkReading(await readSensor(entity).catch(() => undefined), Date.now()).value;

export async function computeAgenda(): Promise<{ items: AgendaItem[]; today: string; utcOffsetSeconds: number }> {
  const g = getGarden();
  const weather = await getForecast(g.site.lat, g.site.lon);
  let season;
  try {
    season = await getSeasonWeather(g.site.lat, g.site.lon);
  } catch {
    season = undefined;
  }
  // A sensor that stopped reporting must not raise (or hide) a watering item from its last value.
  const readings: Record<string, number | null> = {};
  for (const b of g.beds) readings[b.id] = await bedReading(b.irrigation.moistureEntity);
  const raw: Record<string, EntityReading> = {};
  // Probes sitting in plantings count too: their readings feed the planting alerts.
  for (const id of new Set([...sensorEntityIds(g.sensors), ...plantingProbeIds(g)])) {
    const r = await readSensor(id).catch(() => undefined);
    if (r) raw[id] = r;
  }
  const sensorValues = freshValues(raw, Date.now());
  // The probes' #numbers for the alerts (only looked up when a planting has a probe).
  let soilProbes: SoilProbe[] | undefined;
  if (plantingProbeIds(g).length) soilProbes = discoverSoilProbes((await getStates().catch(() => [])).map(entityLite));
  const irr = irrigationState();
  // What you marked done / snoozed / skipped on Today stays out of the digest and alerts too.
  const items = applyMarks(
    buildAgenda({ garden: g, weather, season, events: irr.events, readings, activeRuns: irr.active.map((r) => r.bedId), sensorValues, soilProbes }),
    g.agendaMarks,
    weather.today,
  );
  return { items, today: weather.today, utcOffsetSeconds: weather.utcOffsetSeconds };
}

/**
 * Send a notification. `target` is the page it is about; with an address for the app (Settings, or the
 * JARDIN_URL environment variable) the notification links to it. The Home Assistant companion app takes
 * a tap-through URL in the notification data; other notify services just get the address in the text.
 */
async function send(title: string, message: string, target?: LinkTarget) {
  const n = getGarden().notify;
  const svc = n.service?.trim();
  const url = target ? appLink(n.appUrl?.trim() || process.env.JARDIN_URL, target) : undefined;
  if (n.via === 'pushover') {
    await sendPushover(title, message, 0, url ? { url, title: 'Open Jardin' } : undefined);
  } else if (!svc) {
    // Fall back to a persistent notification in the HA UI.
    await callService('persistent_notification', 'create', { title, message: url ? `${message}

[Open Jardin](${url})` : message, notification_id: 'jardin_digest' });
  } else {
    const [domain, service] = svc.includes('.') ? svc.split('.', 2) : ['notify', svc];
    const companion = service.startsWith('mobile_app_');
    await callService(domain, service, {
      title,
      message: url && !companion ? `${message}
${url}` : message,
      ...(url && companion ? { data: { url, clickAction: url } } : {}),
    });
  }
  st.sent.push({ at: new Date().toISOString(), title, message, ...(url ? { url } : {}) });
  st.sent = st.sent.slice(-50);
}

export async function sendDigestNow() {
  const { items } = await computeAgenda();
  const d = agendaDigest(items);
  await send(d.title, d.message, notificationTarget(d.shown, getGarden()));
  await writeJson('notify.json', st);
  return { title: d.title, message: d.message };
}

async function tick() {
  const g = getGarden();
  const { items, today, utcOffsetSeconds } = await computeAgenda();
  const hour = new Date(Date.now() + utcOffsetSeconds * 1000).getUTCHours();

  const errors: string[] = [];
  const attempt = async (what: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e: any) {
      errors.push(`${what}: ${e?.message ?? e}`);
    }
  };
  const canSend = !st.retryAfter || Date.now() >= Date.parse(st.retryAfter);
  if (canSend && g.notify.dailyDigest && hour >= g.notify.digestHour && st.lastDigest !== today)
    await attempt('Daily digest', async () => {
      const d = agendaDigest(items);
      await send(d.title, d.message, notificationTarget(d.shown, g));
      st.lastDigest = today;
    });
  // Frost tonight or tomorrow night for crops in the ground — not the "wait to plant out" holds.
  const frost = items.find((i) => i.category === 'frost' && i.id.startsWith('frost-'));
  if (canSend && g.notify.frostAlerts && frost && hour >= 15 && st.lastFrost !== today)
    await attempt('Frost alert', async () => {
      await send(`🥶 ${frost.title}`, frost.detail ?? '', { tab: 'today' });
      st.lastFrost = today;
    });
  if (errors.length) st.retryAfter = new Date(Date.now() + 60 * 60000).toISOString();
  else if (canSend) st.retryAfter = undefined;
  if (g.notify.publishSensors && haMode() !== 'demo') await attempt('Publishing sensors', () => publish(g, items));
  st.lastError = errors.length ? errors.join(' · ') : undefined;
  await writeJson('notify.json', st);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'bed';

export async function publish(g: Garden, items: AgendaItem[]) {
  const weather = await getForecast(g.site.lat, g.site.lon);
  const irr = irrigationState();
  for (const bed of g.beds) {
    const reading = await bedReading(bed.irrigation.moistureEntity);
    const ev = evaluateBed(bed, weather, irr.events, reading);
    const day = ev.sim.days.find((d) => d.date === weather.today) ?? ev.sim.days[ev.sim.days.length - 1];
    await setState(`sensor.jardin_${slug(bed.name)}_soil_water`, Math.round((day?.available ?? 0) * 100), {
      unit_of_measurement: '%', friendly_name: `${bed.name} soil water (Jardin)`, icon: 'mdi:water-percent', state_class: 'measurement',
      recommendation: ev.rec.action, message: ev.rec.message, water_in: +mmToIn(ev.rec.depthMm).toFixed(2), gallons: +ev.rec.gallons.toFixed(1),
      minutes: Math.round(ev.rec.minutes), next_watering: ev.rec.date ?? (ev.rec.action === 'water-now' ? weather.today : null),
    });
  }
  const urgent = items.filter((i) => i.priority <= 1);
  await setState('sensor.jardin_todo_today', urgent.length, {
    friendly_name: 'Garden to-dos today (Jardin)', icon: 'mdi:sprout', items: urgent.map((i) => i.title), all: items.slice(0, 20).map((i) => i.title),
  });
  st.lastPublish = new Date().toISOString();
}
