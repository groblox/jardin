// The yard on the page: the flat map, the 3D view, and what is on them.
import { expect } from 'vitest';
import type { Garden } from '../../../src/core/model/types.ts';
import type { Steps, World } from '../steps.ts';
import { page, saved, savedWhen } from './world.ts';

const canvas = (w: World) => page(w).locator('.scene-host canvas');
const frames = async (w: World) => Number(await canvas(w).getAttribute('data-frames'));
const trees = (g: Garden) => g.site.obstacles.filter((o) => o.kind === 'tree').length;
const ground = (w: World) => page(w).getByRole('radiogroup', { name: 'On the ground' });
const panel = (w: World) => page(w).getByRole('radiogroup', { name: 'Sun view' });
const show = (w: World, name: 'Map' | '3D') => page(w).getByRole('radiogroup', { name: 'How to show the yard' }).getByRole('radio', { name }).click();

/** Wait until the picture stands still. */
async function settled(w: World) {
  for (let last = -1, now = await frames(w); now !== last; now = await frames(w)) {
    last = now;
    await page(w).waitForTimeout(300);
  }
}
async function picture(w: World) {
  await settled(w);
  return canvas(w).screenshot();
}
/** Put a slider on a value, as dragging it would. */
const slide = (w: World, name: string, value: number) => page(w).getByRole('slider', { name }).fill(String(value));

export const siteSteps = (steps: Steps) => steps
  .on('I switch to the 3D view', async (w) => {
    w.before = await saved(w);
    await show(w, '3D');
    await page(w).locator('.scene-host canvas, .scene-trouble').first().waitFor();
  })
  .on('I see the yard in 3D', async (w) => {
    w.picture = await picture(w);
    expect(await frames(w)).toBeGreaterThan(0);
    // A picture of a yard does not squeeze into a few kilobytes; a blank one does.
    expect(w.picture.length).toBeGreaterThan(20_000);
    expect(w.open.problems).toEqual([]);
  })
  .on('I choose the camera {string}', async (w, label) => {
    await settled(w);
    w.framesBefore = await frames(w);
    await page(w).getByLabel('Camera').selectOption({ label });
  })
  .on('the camera goes there at once', async (w) => {
    await settled(w);
    // One picture for the move, and at most a few more for what loads meanwhile; a glide takes dozens.
    expect(await frames(w) - w.framesBefore).toBeGreaterThan(0);
    expect(await frames(w) - w.framesBefore).toBeLessThan(6);
  })
  .on('I move the time to {number}:{number} {word}', (w, hour, minute, half) => slide(w, 'Time of day', ((hour % 12) + (half === 'PM' ? 12 : 0)) * 60 + minute))
  .on('I move the date to December 21', (w) => slide(w, 'Day of the year', 354))
  .on('the picture has changed', async (w) => expect((await picture(w)).equals(w.picture)).toBe(false))
  .on('the time shown is {string}', (w, time) => page(w).locator('.sun-clock-value', { hasText: time }).waitFor())
  .on('the date shown is {string}', (w, date) => page(w).locator('.sun-clock-value', { hasText: date }).waitFor())
  .on('I choose to see the shade at one moment', async (w) => {
    await page(w).locator('.steps button', { hasText: 'Sun' }).click();
    await page(w).getByRole('radio', { name: 'Shadows at a time' }).click();
  })
  .on('I go to the step {string}', (w, name) => page(w).locator('.steps button', { hasText: name }).click())
  .on('I ask the picture for the hours of sun', (w) => ground(w).getByRole('radio', { name: 'Hours of sun' }).click())
  .on('the picture and the panel both show the shade at one moment', async (w) => {
    await ground(w).getByRole('radio', { name: 'Shade now', checked: true }).waitFor();
    await panel(w).getByRole('radio', { name: 'Shadows at a time', checked: true }).waitFor();
  })
  .on('the picture and the panel both show the hours of sun', async (w) => {
    await ground(w).getByRole('radio', { name: 'Hours of sun', checked: true }).waitFor();
    await panel(w).getByRole('radio', { name: 'Hours of sun', checked: true }).waitFor();
  })
  .on('I leave it alone for a second', async (w) => {
    await settled(w);
    w.framesBefore = await frames(w);
    await page(w).waitForTimeout(1000);
  })
  .on('no more pictures are drawn', async (w) => {
    expect(w.framesBefore).toBeGreaterThan(0);
    expect(await frames(w)).toBe(w.framesBefore);
  })
  .on('I pick {string} from the list of things on the site', async (w, name) => {
    await page(w).getByText(/^Things on the site/).click();
    await page(w).getByRole('list', { name: 'Things on the site' }).getByRole('button', { name, exact: true }).click();
  })
  .on('the panel shows the details of {string}', async (w, name) => {
    await page(w).getByRole('group', { name: 'Turn the bed' }).waitFor();
    await page(w).locator('.step-panel h3', { hasText: name }).waitFor();
  })
  .on('I turn it to {number} degrees', (w, deg) => slide(w, 'Turn angle', deg))
  .on('the saved bed {string} is turned {number} degrees', (w, name, deg) => savedWhen(w, `${name} at ${deg}°`, (g) => g.beds.find((b) => b.name === name)?.rotDeg === deg))
  .on('I add a tree in the middle of the yard', async (w) => {
    await settled(w);
    await page(w).getByRole('toolbar', { name: '3D tools' }).getByRole('button', { name: 'Add Tree' }).click();
    const box = (await canvas(w).boundingBox())!;
    await page(w).mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  })
  .on('the site has one more tree than before', (w) => savedWhen(w, 'one more tree', (g) => trees(g) === trees(w.before) + 1))
  .on('the site has as many trees as before', (w) => savedWhen(w, 'the old number of trees', (g) => trees(g) === trees(w.before)))
  .on('I switch between the map and the 3D view {number} times', async (w, times) => {
    for (let i = 0; i < times; i++) {
      if (i) await show(w, 'Map');
      await show(w, '3D');
      await canvas(w).waitFor();
      await settled(w);
    }
  })
  .on('only one drawing surface is left', async (w) => expect(await canvas(w).count()).toBe(1))
  .on('Jardin explains that 3D is not available here', (w) => page(w).getByText('3D is not available here').waitFor())
  .on('the flat map can be opened again', async (w) => {
    await page(w).getByRole('button', { name: 'Open the map' }).click();
    await page(w).getByRole('img', { name: 'Map of your yard' }).waitFor();
  })

  .on('I type the location {number}, {number}', async (w, lat, lon) => {
    w.before = await saved(w);
    await page(w).getByLabel('Address or coordinates').fill(`${lat}, ${lon}`);
    await page(w).getByRole('button', { name: 'Find', exact: true }).click();
  })
  .on('the garden is saved with latitude {number} and longitude {number}', (w, lat, lon) => savedWhen(w, 'the new place', (g) => g.site.lat === lat && g.site.lon === lon))
  .on('I can undo the change', async (w) => {
    // The new frost dates are a second change of their own.
    const undo = page(w).getByRole('button', { name: 'Undo', exact: true }).first();
    for (let i = 0; i < 3 && await undo.isEnabled(); i++) await undo.click();
    await savedWhen(w, 'the old place', (g) => g.site.lat === w.before.site.lat && g.site.lon === w.before.site.lon);
  });
