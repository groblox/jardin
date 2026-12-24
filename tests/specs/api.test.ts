// The @api scenarios of specs/: a real server with temporary data, and a made-up Home Assistant and weather service.
import { runScenarios, Steps } from './steps.ts';
import { apiSteps } from './api/index.ts';

runScenarios('@api', apiSteps(new Steps()), { concurrent: true });
