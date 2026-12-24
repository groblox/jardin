// Beds, plan, water, journal and settings on the page.
import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sample } from '../../support/gardens.ts';
import { HA_TOKEN, HA_URL } from '../../support/outside.ts';
import type { Steps, World } from '../steps.ts';
import { page, plantingsOf, saved, savedWhen } from './world.ts';

const KALE = 'kale';
const button = (w: World, name: string | RegExp) => page(w).locator('main').getByRole('button', { name });
const openCard = async (w: World, title: string) => {
  const card = page(w).locator('details.status-card').filter({ has: page(w).locator('.sc-title', { hasText: new RegExp(`^${title}$`) }) });
  if (!(await card.evaluate((d: HTMLDetailsElement) => d.open))) await card.locator('summary').first().click();
};
/** Choose a file in "Restore from a backup…". */
const restore = (w: World, name: string, text: string) => page(w).locator('input[type=file][accept="application/json"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

export const gardeningSteps = (steps: Steps) => steps
  // Beds
  .on('I plant {string} in an empty square', async (w, crop) => {
    w.before = await saved(w);
    await page(w).getByLabel('Search plants').fill(crop);
    await page(w).locator('.palette-item', { hasText: crop }).first().click();
    const square = page(w).locator('.sfg .sq:not(.filled)').last();
    w.square = (await square.getAttribute('aria-label'))!.split(':')[0];
    await square.click();
  })
  .on('the garden has one more {string} than before', (w, crop) => savedWhen(w, `one more ${crop}`, (g) => plantingsOf(g, crop) === plantingsOf(w.before, crop) + 1))
  .on('I remove that planting', async (w) => {
    await page(w).keyboard.press('Escape');
    await page(w).locator(`.sfg .sq[aria-label^="${w.square}:"]`).click();
    await button(w, /^Delete/).first().click();
  })
  .on('the garden has as many {string} as before', (w, crop) => savedWhen(w, `the old number of ${crop}`, (g) => plantingsOf(g, crop) === plantingsOf(w.before, crop)))
  .on('I add a bed called {string}', async (w, name) => {
    await page(w).locator('.add-bed').click();
    await page(w).getByText('Bed details').click();
    await page(w).getByLabel('Name', { exact: true }).fill(name);
  })
  .on('{string} is saved with the garden', (w, name) => savedWhen(w, name, (g) => g.beds.some((b) => b.name === name)))
  .on('{string} is still there after a reload', async (w, name) => {
    await page(w).reload();
    await page(w).getByRole('tab', { name }).waitFor();
  })

  // Plan and weather
  .on("I see the season's jobs", async (w) => {
    const text = await page(w).locator('main').innerText();
    expect(text).toMatch(/Tomato/);
    expect(text).toMatch(/Harvest|Plant out|Sow|Start indoors/);
  })
  .on('I can download the calendar', async (w) => {
    const waiting = page(w).waitForEvent('download');
    const link = button(w, 'Add to calendar (.ics)').first();
    await link.scrollIntoViewIfNeeded();
    await link.click();
    const file = await waiting;
    expect(file.suggestedFilename()).toMatch(/\.ics$/);
    expect(readFileSync(await file.path(), 'utf8')).toMatch(/^BEGIN:VCALENDAR[\s\S]*BEGIN:VEVENT/);
  })
  .on('I see the coming days with their highs and lows in °F', async (w) => {
    const days = page(w).locator('.fc-daily').getByText(/-?\d+°\s*\/\s*-?\d+°/);
    await days.nth(6).waitFor();
    await page(w).getByText('Temperature, °F').waitFor();
  })

  // Water
  .on('Jardin is running with my Home Assistant connected', (w) => void (w.options = { connected: true }))
  .on('{string} is watered by {string}', (w, name, valveEntity) => {
    const garden = sample();
    garden.beds.find((b) => b.name === name)!.irrigation.valveEntity = valveEntity;
    w.options = { ...w.options, garden };
  })
  .on('I press {string} for {string}', async (w, label, name) => {
    await page(w).getByRole('tab', { name }).click();
    await button(w, label).click();
  })
  .on('I press {string}', (w, label) => button(w, label).click())
  .on('the page shows that {string} is being watered', async (w, name) => {
    await page(w).getByRole('tab', { name }).getByText('watering').waitFor();
    expect(w.open.app.outside.ha.isOn('switch.bed_valve')).toBe(true);
  })
  .on('the page shows that {string} is no longer being watered', async (w, name) => {
    await page(w).getByRole('tab', { name }).getByText('watering').waitFor({ state: 'detached' });
    expect(w.open.app.outside.ha.isOn('switch.bed_valve')).toBe(false);
  })

  // Journal
  .on('I log a harvest of {number} lb of {string}', async (w, lb, crop) => {
    w.before = await saved(w);
    await button(w, /New/).first().click();
    const form = page(w).locator('.journal-new-panel');
    await form.getByLabel('Type').selectOption('harvest');
    await form.getByLabel('Crop').selectOption({ label: crop }).catch(() => form.getByLabel('Crop').selectOption(KALE));
    await form.locator('input[type=number]').fill(String(lb));
    await form.getByLabel('Unit').selectOption('lb');
    await form.getByRole('button', { name: 'Add entry' }).click();
    w.entry = page(w).locator('.journal-list li', { hasText: `${lb} lb` });
  })
  .on('the journal shows {string}', (w, text) => page(w).locator('.journal-list li', { hasText: text }).first().waitFor())
  .on('the harvest is saved with the garden', (w) => savedWhen(w, 'the harvest', (g) => g.journal.some((e) => e.kind === 'harvest' && e.plantId === KALE && e.qty === 2.5 && e.unit === 'lb')))
  .on('it is still there after a reload', async (w) => {
    await page(w).reload();
    await w.entry.first().waitFor();
  })
  .on('the harvest is gone from the journal', async (w) => {
    await w.entry.waitFor({ state: 'detached' });
    await savedWhen(w, 'the old journal', (g) => g.journal.length === w.before.journal.length);
  })

  // Settings
  .on('I download the garden', async (w) => {
    await openCard(w, 'Backups & data');
    const waiting = page(w).waitForEvent('download');
    await button(w, 'Download garden only (JSON)').click();
    w.file = readFileSync(await (await waiting).path(), 'utf8');
  })
  .on('I delete a bed and then restore the download', async (w) => {
    w.before = await saved(w);
    await page(w).getByRole('button', { name: 'Beds', exact: true }).click();
    await page(w).getByText('Bed details').click();
    await button(w, 'Delete bed').click();
    await savedWhen(w, 'one bed fewer', (g) => g.beds.length === w.before.beds.length - 1);
    await page(w).getByRole('button', { name: 'Settings', exact: true }).click();
    await restore(w, 'garden.json', w.file);
  })
  .on('the bed is back', async (w) => {
    const g = await savedWhen(w, 'every bed', (x) => x.beds.length === w.before.beds.length);
    expect(g.beds.map((b) => [b.id, b.plantings.length])).toEqual(w.before.beds.map((b: { id: string; plantings: unknown[] }) => [b.id, b.plantings.length]));
  })
  .on('I restore a file that is not a garden', async (w) => {
    w.before = await saved(w);
    await openCard(w, 'Backups & data');
    await restore(w, 'recipes.json', '{"soup":"carrots"}');
  })
  .on('I am told why it was refused', (w) => page(w).locator('#set-data').getByText(/garden|Jardin/i).filter({ hasText: /isn.t|not/i }).first().waitFor())
  .on('the garden is unchanged', async (w) => expect(await saved(w)).toEqual(w.before))
  .on('I connect to Home Assistant from the page', async (w) => {
    await openCard(w, 'Home Assistant');
    await page(w).getByLabel('Home Assistant URL').fill(HA_URL);
    await page(w).getByLabel(/Long-lived access token/).fill(HA_TOKEN);
    await button(w, 'Save & test').click();
  })
  .on('the page says that Home Assistant is connected', (w) => page(w).getByText(`Connected to ${HA_URL}`).waitFor());
