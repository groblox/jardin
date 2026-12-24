// One message a day and a warning before frost, by Home Assistant or Pushover; and Jardin's own sensors.
import { agendaDigest } from '../../src/core/today/today.ts';
import { appLink, notificationTarget, type LinkTarget } from '../../src/core/model/links.ts';
import { messageOf } from '../http/errors.ts';
import type { HaMode, HomeAssistant } from '../integrations/home-assistant/index.ts';
import type { Pushover } from '../integrations/pushover.ts';
import type { Irrigation } from '../irrigation/irrigation.ts';
import type { JsonFiles } from '../storage/files.ts';
import { computeAgenda, type AgendaDeps } from './agenda.ts';
import { publishSensors } from './publisher.ts';

const FILE = 'notify.json';
const MINUTE = 60_000;
/** After a failed send, wait this long: hourly tries, not every pass. */
const RETRY_AFTER = 60 * MINUTE;
const FROST_ALERT_HOUR = 15;

interface State {
  lastDigest?: string;
  lastFrost?: string;
  lastPublish?: string;
  lastError?: string;
  retryAfter?: string;
  sent: { at: string; title: string; message: string; url?: string }[];
}

export interface NotifierDeps extends AgendaDeps {
  ha: HomeAssistant;
  irrigation: Irrigation;
  pushover: Pushover;
  files: JsonFiles;
  /** Where a phone can reach Jardin, when Settings doesn't say. */
  appUrl?: string;
}

export type Notifier = Awaited<ReturnType<typeof createNotifier>>;

export async function createNotifier(deps: NotifierDeps) {
  const { garden, ha, irrigation, pushover, files, clock } = deps;
  const state: State = { sent: [], ...(await files.read<Partial<State>>(FILE, {})) };
  const timers: (() => void)[] = [];
  const save = () => files.write(FILE, state);
  const iso = () => new Date(clock.now()).toISOString();

  /**
   * `target` is the page the message is about; with an address for the app, the message links to it. The
   * companion app takes a tap-through address in the notification's data; other services get it in the text.
   */
  async function send(title: string, message: string, target: LinkTarget) {
    const n = garden().notify;
    const url = appLink(n.appUrl?.trim() || deps.appUrl, target);
    const service = n.service?.trim();
    if (n.via === 'pushover') await pushover.send(title, message, url ? { url, title: 'Open Jardin' } : undefined);
    else if (!service) await ha.notify('persistent_notification.create', { title, message: url ? `${message}\n\n[Open Jardin](${url})` : message, notification_id: 'jardin_digest' });
    else {
      const companion = /^(notify\.)?mobile_app_/.test(service);
      await ha.notify(service, { title, message: url && !companion ? `${message}\n${url}` : message, ...(url && companion ? { data: { url, clickAction: url } } : {}) });
    }
    state.sent = [...state.sent, { at: iso(), title, message, ...(url ? { url } : {}) }].slice(-50);
  }

  async function tick() {
    const { notify } = garden();
    const { items, today, utcOffsetSeconds } = await computeAgenda(deps);
    const hour = new Date(clock.now() + utcOffsetSeconds * 1000).getUTCHours();
    const errors: string[] = [];
    const attempt = (what: string, fn: () => Promise<void>) => fn().catch((e) => void errors.push(`${what}: ${messageOf(e)}`));

    const maySend = !state.retryAfter || clock.now() >= Date.parse(state.retryAfter);
    if (maySend && notify.dailyDigest && hour >= notify.digestHour && state.lastDigest !== today)
      await attempt('Daily digest', async () => {
        const d = agendaDigest(items);
        await send(d.title, d.message, notificationTarget(d.shown, garden()));
        state.lastDigest = today;
      });
    // Frost tonight or tomorrow night for crops in the ground, not the "wait to plant out" holds.
    const frost = items.find((i) => i.category === 'frost' && i.id.startsWith('frost-'));
    if (maySend && notify.frostAlerts && frost && hour >= FROST_ALERT_HOUR && state.lastFrost !== today)
      await attempt('Frost alert', async () => {
        await send(`🥶 ${frost.title}`, frost.detail ?? '', { tab: 'today' });
        state.lastFrost = today;
      });
    if (errors.length) state.retryAfter = new Date(clock.now() + RETRY_AFTER).toISOString();
    else if (maySend) state.retryAfter = undefined;

    if (notify.publishSensors && ha.mode() !== 'demo')
      await attempt('Publishing sensors', async () => {
        await publishSensors(garden(), items, ha, irrigation);
        state.lastPublish = iso();
      });
    state.lastError = errors.length ? errors.join(' · ') : undefined;
    await save();
  }

  const quietTick = () => tick().catch((e) => void (state.lastError = messageOf(e)));

  return {
    tick,
    status: (): State & { mode: HaMode } => ({ ...state, sent: state.sent.slice(-10), mode: ha.mode() }),

    async sendDigestNow() {
      const { items } = await computeAgenda(deps);
      const d = agendaDigest(items);
      await send(d.title, d.message, notificationTarget(d.shown, garden()));
      await save();
      return { title: d.title, message: d.message };
    },

    open() {
      timers.push(clock.every(5 * MINUTE, quietTick), clock.after(15_000, quietTick));
    },
    close() {
      for (const cancel of timers) cancel();
    },
  };
}
