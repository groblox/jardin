import type { Steps } from '../steps.ts';
import { bedSteps } from './beds.ts';
import { daySteps } from './days.ts';
import { gardenSteps } from './garden.ts';
import { qualitySteps } from './quality.ts';
import { siteSteps } from './site.ts';
import { sunSteps } from './sun.ts';

export function domainSteps(steps: Steps): Steps {
  for (const add of [gardenSteps, siteSteps, sunSteps, bedSteps, daySteps, qualitySteps]) add(steps);
  return steps;
}
