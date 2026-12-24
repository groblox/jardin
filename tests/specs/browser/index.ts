import type { Browser } from 'playwright-core';
import type { Steps } from '../steps.ts';
import { gardeningSteps } from './gardening.ts';
import { screenSteps } from './screen.ts';
import { siteSteps } from './site.ts';

export function browserSteps(steps: Steps, browser: () => Browser): Steps {
  screenSteps(steps, browser);
  for (const add of [siteSteps, gardeningSteps]) add(steps);
  return steps;
}
