// Settings status lines (7.3) and the Today hero's weather/season wash (9.9).
import { describe, it, expect } from 'vitest';
import { heroMood, seasonOf } from '../src/core/today/heromood.ts';
import { claudeCardStatus, haCardStatus, notifyCardStatus, sensorsCardStatus } from '../src/ui/settingsStatus.ts';
import type { DailyWeather, NotifySettings } from '../src/core/model/types.ts';

const day = (over: Partial<DailyWeather>): DailyWeather => ({ date: '2026-11-10', tMaxC: 18, tMinC: 8, precipMm: 0, et0Mm: 2, forecast: false, ...over });

describe('heroMood', () => {
  it('frost wins: a freezing night or snow', () => {
    expect(heroMood(day({ tMinC: -1, weatherCode: 0 }), 10, 33)).toBe('frost');
    expect(heroMood(day({ weatherCode: 73 }), 0, 33)).toBe('frost');
  });
  it('rain from the weather code or a likely chance of rain', () => {
    expect(heroMood(day({ weatherCode: 61 }), 6, 33)).toBe('rain');
    expect(heroMood(day({ weatherCode: 95 }), 6, 33)).toBe('rain');
    expect(heroMood(day({ weatherCode: 3, precipProb: 70 }), 6, 33)).toBe('rain');
  });
  it('a clear sky', () => {
    expect(heroMood(day({ weatherCode: 0 }), 6, 33)).toBe('clear');
    expect(heroMood(day({ weatherCode: 1 }), 6, 33)).toBe('clear');
  });
  it('otherwise the season, hemisphere-aware', () => {
    expect(heroMood(day({ weatherCode: 3 }), 10, 33)).toBe('autumn');
    expect(heroMood(undefined, 3, 33)).toBe('spring');
    expect(heroMood(undefined, 6, 33)).toBe('summer');
    expect(heroMood(undefined, 0, 33)).toBe('winter');
    expect(seasonOf(0, -34)).toBe('summer');
    expect(seasonOf(6, -34)).toBe('winter');
  });
});

describe('Settings card status lines', () => {
  it('Home Assistant', () => {
    expect(haCardStatus(false, null)).toMatchObject({ attention: false, text: 'needs the Jardin server' });
    expect(haCardStatus(true, null).attention).toBeNull();
    expect(haCardStatus(true, { mode: 'demo', ok: true })).toMatchObject({ attention: false, text: 'demo mode' });
    expect(haCardStatus(true, { mode: 'manual', ok: false, error: 'x' })).toMatchObject({ attention: true, tone: 'critical' });
    expect(haCardStatus(true, { mode: 'manual', ok: true, version: '2026.11.1' })).toMatchObject({ attention: false, text: 'connected · HA 2026.11.1' });
  });
  it('Sensors', () => {
    expect(sensorsCardStatus(3, null, true)).toMatchObject({ text: '3 linked', attention: false });
    expect(sensorsCardStatus(0, null, false).attention).toBeNull();
    expect(sensorsCardStatus(0, null, true)).toMatchObject({ text: 'none linked', attention: true });
    expect(sensorsCardStatus(2, 'down', true).attention).toBe(true);
  });
  it('Notifications', () => {
    const n: NotifySettings = { via: 'pushover', dailyDigest: true, digestHour: 7, frostAlerts: true, publishSensors: false };
    expect(notifyCardStatus(n, {})).toMatchObject({ text: 'Pushover · digest 7:00, frost alerts', attention: false });
    expect(notifyCardStatus(n, null).attention).toBeNull();
    expect(notifyCardStatus({ ...n, via: 'ha', service: 'notify.mobile_app_pixel' }, {}).text).toBe('mobile_app_pixel · digest 7:00, frost alerts');
    expect(notifyCardStatus({ ...n, dailyDigest: false, frostAlerts: false }, {}).text).toBe('off');
    expect(notifyCardStatus(n, { lastError: 'boom' })).toMatchObject({ attention: true, tone: 'critical' });
  });
  it('Claude', () => {
    expect(claudeCardStatus(true, { available: true, model: 'sonnet', message: '' }, null)).toMatchObject({ text: 'signed in', attention: false });
    expect(claudeCardStatus(true, { available: false, reason: 'not-signed-in', model: 'sonnet', message: '' }, null)).toMatchObject({ text: 'not signed in', attention: true });
    expect(claudeCardStatus(true, null, 'x').attention).toBe(true);
    expect(claudeCardStatus(false, null, null).attention).toBe(false);
  });
});
