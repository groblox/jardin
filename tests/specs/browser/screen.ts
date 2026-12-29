// What is true of every page: it fits, it reads well, and it works without a mouse.
import type { Browser } from 'playwright-core';
import { expect } from 'vitest';
import type { Steps, World } from '../steps.ts';
import { open, page, PAGES } from './world.ts';

/** How far the page can be pushed sideways, and what sticks out. */
const overflow = (w: World) => page(w).evaluate(() => {
  const { scrollWidth, clientWidth } = document.documentElement;
  return scrollWidth <= clientWidth ? [] : [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > clientWidth + 1).slice(0, 5).map((e) => `${e.tagName}.${e.className}`);
});

/** Text on the page that is too faint for its size, with its contrast. */
const faintText = (w: World) => page(w).evaluate(() => {
  type Rgba = [number, number, number, number];
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgba = (css: string): Rgba => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = css;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as Rgba;
  const light = ([r, g, b]: Rgba) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  /** What is behind an element; null when a picture is, which has no one colour. */
  const behind = (e: Element | null): Rgba | null => {
    if (!e) return [255, 255, 255, 1];
    const cs = getComputedStyle(e);
    if (cs.backgroundImage !== 'none') return null;
    const own = rgba(cs.backgroundColor);
    if (own[3] === 1) return own;
    const under = behind(e.parentElement);
    return under && over(own, under);
  };
  const out: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.textContent!.trim();
    const e = node.parentElement!;
    if (!text || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest(':disabled, .visually-hidden, option')) continue;
    // Emoji bring their own colours.
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const cs = getComputedStyle(e);
    const bg = behind(e);
    if (!bg) continue;
    const [a, b] = [light(over(rgba(e.closest('svg') ? cs.fill : cs.color), bg)), light(bg)];
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    if (contrast < (large ? 3 : 4.5)) out.push(`${contrast.toFixed(2)} “${text.slice(0, 30)}” ${e.className}`);
  }
  return out;
});

/** The thing the keyboard is on: its name, and whether that shows. */
const focused = (w: World) => page(w).evaluate(() => {
  const e = document.activeElement as HTMLElement | null;
  if (!e || e === document.body) return null;
  const labels = [...((e as HTMLInputElement).labels ?? [])].map((l) => l.textContent).join(' ');
  const by = (e.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
  const name = (e.getAttribute('aria-label') || by.trim() || labels || e.textContent || e.title || (e as HTMLInputElement).placeholder || '').trim();
  const shows = (x: Element | null) => {
    if (!x) return false;
    const cs = getComputedStyle(x);
    return (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
  };
  return { what: `${e.tagName.toLowerCase()}.${e.className}`, name: name.replace(/\s+/g, ' ').slice(0, 60), ring: shows(e) };
});

export const screenSteps = (steps: Steps, browser: () => Browser) => steps
  .on('a screen of {number} by {number}', (w, width, height) => void (w.options = { ...w.options, viewport: { width, height } }))
  .on('I have asked my computer for less motion', (w) => void (w.options = { ...w.options, reducedMotion: 'reduce' }))
  .on('the browser cannot draw 3D graphics', (w) => void (w.browserArgs = ['--disable-gpu', '--disable-3d-apis']))
  .on('Jardin is open on {string}', (w, name) => open(w, browser(), PAGES[name]))
  .on('Jardin is open on {string} in {word} colours', (w, name, colorScheme) => {
    w.options = { ...w.options, colorScheme };
    return open(w, browser(), PAGES[name]);
  })
  .on('I open the page {string}', (w, address) => open(w, browser(), address))
  .on('the page has a title and content', async (w) => {
    const view = page(w).locator('main');
    expect((await view.getByRole('heading', { level: 1 }).first().innerText()).trim().length).toBeGreaterThan(2);
    expect((await view.innerText()).length).toBeGreaterThan(100);
  })
  .on('nothing sticks out to the side', async (w) => expect(await overflow(w)).toEqual([]))
  .on('the browser reports no errors', async (w) => {
    await page(w).waitForLoadState('networkidle');
    expect(w.open.problems).toEqual([]);
  })
  .on('the browser reports no graphics errors', (w) => expect(w.open.problems).toEqual([]))

  // Getting around
  .on('I go to {string} from the bar at the bottom', async (w, name) => {
    const button = page(w).getByRole('navigation', { name: 'Sections' }).getByRole('button', { name });
    expect((await button.boundingBox())!.y).toBeGreaterThan(700);
    await button.click();
  })
  .on('I open the rest of the menu', (w) => page(w).getByRole('button', { name: /^More/ }).click())
  .on('I go to {string}', (w, name) => page(w).getByRole('menuitem', { name }).click())
  .on('the page {string} is open', async (w, name) => {
    await page(w).waitForURL(new RegExp(`#/${PAGES[name]}`));
    await page(w).locator('main').getByRole('heading', { level: 1 }).first().waitFor();
  })
  .on('I press undo', (w) => page(w).getByRole('button', { name: 'Undo', exact: true }).first().click())

  // Speed
  .on('Jardin is running', () => {})
  .on('I open Jardin for the first time', async (w) => {
    await open(w, browser());
    w.ready = w.open.readyMs;
    w.scripts = w.open.fetched;
  })
  .on('the first page is ready within {number} seconds', ({ ready }, most) => {
    expect(ready).toBeGreaterThan(0);
    expect(ready).toBeLessThan(most * 1000);
  })
  .on('the 3D engine has not been loaded yet', ({ scripts }) => {
    expect(scripts.some((s: string) => s.includes('/assets/'))).toBe(true);
    expect(scripts.filter((s: string) => /SiteScene|three/i.test(s))).toEqual([]);
  })

  // Keyboard
  .on('I press Tab', (w) => page(w).keyboard.press('Tab'))
  .on('the first stop is {string}', async (w, name) => expect((await focused(w))?.name).toBe(name))
  .on('everything I can reach has a name and a visible focus ring', async (w) => {
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const at = await focused(w);
      if (!at) break;
      expect(at.name, at.what).not.toBe('');
      expect(at.ring, `${at.what} “${at.name}”`).toBe(true);
      seen.add(`${at.what} ${at.name}`);
      await page(w).keyboard.press('Tab');
    }
    expect(seen.size).toBeGreaterThan(15);
  })
  .on('I open a menu with the keyboard', async (w) => {
    // The menu of a planted square.
    const square = page(w).locator('.sfg .sq.filled').first();
    await square.focus();
    w.from = await square.getAttribute('aria-label');
    await page(w).keyboard.press('Shift+F10');
  })
  .on('the focus moves into it', async (w) => {
    const menu = page(w).locator('.plant-menu');
    await menu.waitFor();
    expect(await menu.evaluate((m) => m.contains(document.activeElement))).toBe(true);
  })
  .on('I press Escape', (w) => page(w).keyboard.press('Escape'))
  .on('it closes and the focus returns to where it was', async (w) => {
    await page(w).locator('.plant-menu').waitFor({ state: 'detached' });
    expect((await focused(w))?.name).toBe(w.from.slice(0, 60));
  })

  .on('all text has a contrast of at least 4.5 to 1, or 3 to 1 when large', async (w) => expect(await faintText(w)).toEqual([]))
  .on('I visit every page', async (w) => {
    await open(w, browser());
    w.small = [];
    for (const address of Object.values(PAGES)) {
      await page(w).evaluate((a) => void (location.hash = `#/${a}`), address);
      await page(w).waitForTimeout(400);
      w.small.push(...await page(w).evaluate((a) => [...document.querySelectorAll<HTMLElement>('button.primary, button.danger, nav button, header button, summary, [role=tab], [role=radio]')]
        .filter((b) => b.checkVisibility() && !b.closest('.visually-hidden') && !b.classList.contains('link'))
        // An invisible ::after can make the part that answers to a finger larger than the button looks.
        .map((b) => ({ b, h: Math.max(b.getBoundingClientRect().height, parseFloat(getComputedStyle(b, '::after').height) || 0) }))
        .filter(({ h }) => h > 0 && h < 39.5)
        .map(({ b, h }) => `${a}: ${h.toFixed(0)} px ${b.className} “${(b.ariaLabel ?? b.innerText).slice(0, 30)}”`), address));
    }
  })
  .on('every main button is at least {number} pixels high', ({ small }) => expect(small).toEqual([]));
