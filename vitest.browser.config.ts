// The @browser scenarios, on the built page in a real Chrome: npm run build && npm run test:browser
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/specs/browser.spec.ts'], maxConcurrency: 6, testTimeout: 60_000, hookTimeout: 60_000 },
});
