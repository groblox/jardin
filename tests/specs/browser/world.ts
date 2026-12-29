// Opening Jardin in the browser from a step, and waiting for what it saves.
import type { Browser, Page } from 'playwright-core';
import type { Garden } from '../../../src/core/model/types.ts';
import { launchBrowser, openJardin, type OpenPage } from '../../support/browser.ts';
import { sample } from '../../support/gardens.ts';
import type { World } from '../steps.ts';

/** The name on the button, and the page's address. */
export const PAGES: Record<string, string> = { Today: 'today', 'Site & sun': 'site', Beds: 'beds', Plan: 'plan', Water: 'water', Health: 'health', Weather: 'forecast', Journal: 'journal', Settings: 'settings' };

export const page = (w: World): Page => w.open.page;

/** Open Jardin with everything the steps before asked for. */
export async function open(w: World, browser: Browser, address = ''): Promise<void> {
  if (w.browserArgs) {
    // Something about the browser itself is different, so it gets one of its own.
    const own = await launchBrowser(w.browserArgs);
    w.cleanup.push(() => own.close());
    browser = own;
  }
  const opened: OpenPage = await openJardin(browser, { garden: sample(), ...w.options, hash: address && `#/${address}` });
  w.open = opened;
  w.cleanup.push(() => opened.close());
  // Questions like "Delete this bed?" are answered with yes.
  opened.page.on('dialog', (d) => void d.accept());
}

/** The garden as it is on the server. */
export const saved = async (w: World): Promise<Garden> => (await w.open.app.api('GET', '/api/garden')).json;

/** Wait until the server has a garden that looks right: the page saves a moment after a change. */
export async function savedWhen(w: World, what: string, isRight: (g: Garden) => boolean): Promise<Garden> {
  const until = Date.now() + 10_000;
  for (;;) {
    const g = await saved(w);
    if (isRight(g)) return g;
    if (Date.now() > until) throw new Error(`The saved garden never showed ${what}`);
    await page(w).waitForTimeout(100);
  }
}

/** A bed's place in the garden, a crop's number of plantings, and the like, to compare with later. */
export const plantingsOf = (g: Garden, plantId: string): number => g.beds.flatMap((b) => b.plantings).filter((p) => p.plantId === plantId).length;
