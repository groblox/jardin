// The @domain scenarios of specs/: the rules of the garden, without a server or a browser.
import { runScenarios, Steps } from './steps.ts';
import { domainSteps } from './domain/index.ts';

runScenarios('@domain', domainSteps(new Steps()));
