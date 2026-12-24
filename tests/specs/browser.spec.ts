// The @browser scenarios of specs/: the built page in Chrome, with a real server and a made-up outside world.
import { afterAll, beforeAll } from 'vitest';
import type { Browser } from 'playwright-core';
import { launchBrowser } from '../support/browser.ts';
import { runScenarios, Steps } from './steps.ts';
import { browserSteps } from './browser/index.ts';

let browser: Browser;
beforeAll(async () => void (browser = await launchBrowser()));
afterAll(() => browser?.close());

runScenarios('@browser', browserSteps(new Steps(), () => browser), { concurrent: true });
