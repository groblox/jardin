import type { Steps } from '../steps.ts';
import { dataSteps } from './data.ts';
import { homeAssistantSteps } from './homeassistant.ts';
import { serverSteps } from './server.ts';
import { wateringSteps } from './watering.ts';

export function apiSteps(steps: Steps): Steps {
  for (const add of [serverSteps, dataSteps, homeAssistantSteps, wateringSteps]) add(steps);
  return steps;
}
