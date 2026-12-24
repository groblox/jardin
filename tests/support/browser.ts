// The built page in a real browser, with the server and the outside world of tests/support/app.ts.
import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core';
import { startApp, type TestApp, type TestAppOptions } from './app.ts';

export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };

/** Software rendering, so 3D looks the same with and without a graphics card. */
const ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** The Chrome that is installed, or the browser BROWSER_PATH points to. */
export const launchBrowser = (args: string[] = []): Promise<Browser> => {
  if (!existsSync('dist/index.html')) throw new Error('Build the page first: npm run build');
  const { BROWSER_PATH } = process.env;
  return chromium.launch({ args: [...ARGS, ...args], ...(BROWSER_PATH ? { executablePath: BROWSER_PATH } : { channel: 'chrome' }) });
};

export interface OpenPage {
  app: TestApp;
  page: Page;
  /** Console errors, uncaught errors and WebGL complaints so far. */
  problems: string[];
  /** How long the first view took to show, from asking for the page. */
  readyMs: number;
  /** Addresses of everything the page had fetched by then. */
  fetched: string[];
  close: () => Promise<void>;
}

export async function openJardin(browser: Browser, { hash = '', ...options }: TestAppOptions & BrowserContextOptions & { hash?: string } = {}): Promise<OpenPage> {
  const app = await startApp(options);
  const phone = (options.viewport?.width ?? DESKTOP.width) < 500;
  const context = await browser.newContext({ viewport: DESKTOP, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'America/New_York', ...options });
  context.setDefaultTimeout(10_000);
  await context.clock.setFixedTime(app.outside.clock.now());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (m) => {
    // Taking a screenshot reads the picture back, which the driver calls slow; that is the test's doing.
    if (/GPU stall due to ReadPixels/.test(m.text())) return;
    if (m.type() === 'error' || /webgl|three\./i.test(m.text())) problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`uncaught: ${e.message}`));
  // Photo tiles come from the internet, which tests stay out of: a plain green tile stands in.
  await page.route((url) => url.origin !== app.base, (route) => {
    if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#7d8f63"/></svg>' });
    return /^(data|blob):/.test(route.request().url()) ? route.continue() : route.abort();
  });
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const start = performance.now();
  await page.goto(`${app.base}/${hash}`);
  await page.locator('main .view:visible, main .site2:visible').first().waitFor();
  const readyMs = performance.now() - start;
  return {
    app, page, problems, readyMs, fetched: [...requests],
    async close() {
      await context.close();
      await app.stop();
    },
  };
}
