// The Site & sun page is a five-step flow. Each step's tick comes from the garden itself where
// possible, otherwise from the user pressing "Next" on it (garden.setup.confirmed).
import type { Garden, SetupStepId } from '../model/types.ts';

/** Ids that only the bundled sample garden uses (see defaults.ts). */
const SAMPLE_OBSTACLES = new Set(['house', 'garage', 'oak', 'spruce', 'fence-w', 'fence-e']);
const SAMPLE_BEDS = new Set(['bed_sample1', 'bed_sample2']);
const SAMPLE_JOURNAL = new Set(['j1', 'j2', 'j3']);

export const STEP_IDS: SetupStepId[] = ['yard', 'trees', 'heights', 'sun', 'beds'];

export interface SetupStep {
  id: SetupStepId;
  title: string;
  done: boolean;
  /** Short live status, e.g. "3 to check". */
  status?: string;
}

export function hasSampleData(g: Garden): boolean {
  return g.site.obstacles.some((o) => SAMPLE_OBSTACLES.has(o.id)) || g.beds.some((b) => SAMPLE_BEDS.has(b.id));
}

/** The garden with the bundled sample's obstacles, beds and journal removed; settings kept. */
export function clearSample(g: Garden): Garden {
  return {
    ...g,
    site: { ...g.site, obstacles: g.site.obstacles.filter((o) => !SAMPLE_OBSTACLES.has(o.id)) },
    beds: g.beds.filter((b) => !SAMPLE_BEDS.has(b.id)),
    journal: g.journal.filter((j) => !SAMPLE_JOURNAL.has(j.id)),
  };
}

export const isSampleBed = (id: string) => SAMPLE_BEDS.has(id);

/** The gardener says a step is finished. */
export const confirmStep = (g: Garden, step: SetupStepId): Garden => ({
  ...g,
  setup: { ...g.setup, confirmed: [...new Set([...(g.setup?.confirmed ?? []).filter((x) => STEP_IDS.includes(x)), step])] },
});

export function setupSteps(g: Garden): SetupStep[] {
  const confirmed = new Set(g.setup?.confirmed ?? []);
  const obs = g.site.obstacles;
  const imported = obs.some((o) => o.source === 'canopy-map' || o.source === 'osm');
  const toCheck = obs.filter((o) => o.review).length;
  const ownBeds = g.beds.filter((b) => !SAMPLE_BEDS.has(b.id));
  const scan = g.site.shadeSource === 'lidar' && !!g.site.lidar;
  const treesDone = imported || scan || confirmed.has('trees');
  return [
    { id: 'yard', title: 'Your yard', done: confirmed.has('yard') },
    { id: 'trees', title: 'Trees & buildings', done: treesDone, status: obs.length ? `${obs.length} on the map` : undefined },
    { id: 'heights', title: 'Heights', done: scan || (treesDone && toCheck === 0 && (confirmed.has('heights') || imported)), status: scan ? 'measured by the laser scan' : toCheck ? `${toCheck} to check` : undefined },
    { id: 'sun', title: 'Sun', done: confirmed.has('sun') },
    { id: 'beds', title: 'Beds', done: ownBeds.length > 0, status: ownBeds.length ? `${ownBeds.length} bed${ownBeds.length > 1 ? 's' : ''}` : undefined },
  ];
}

/** First step not yet done (where a newcomer should be), or the last step when all are. */
export function firstOpenStep(steps: SetupStep[]): SetupStepId {
  return (steps.find((s) => !s.done) ?? steps[steps.length - 1]).id;
}
