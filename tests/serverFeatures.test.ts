import { describe, it, expect } from 'vitest';
import { SERVER_FEATURES, missingServerFeatures } from '../src/core/shared/serverFeatures.ts';

describe('server ↔ page version check', () => {
  const all = Object.keys(SERVER_FEATURES);

  it('a current server reports nothing missing', () => {
    expect(missingServerFeatures({ features: all })).toEqual([]);
  });

  it('a newer server (extra features) is fine', () => {
    expect(missingServerFeatures({ features: [...all, 'something-later'] })).toEqual([]);
  });

  it('a server from before the check existed ({ ok: true } only) is missing everything', () => {
    expect(missingServerFeatures({})).toHaveLength(all.length);
    expect(missingServerFeatures(null)).toHaveLength(all.length);
    expect(missingServerFeatures({ features: 'garden-version' })).toHaveLength(all.length);
  });

  it('names exactly what is missing, in words', () => {
    const missing = missingServerFeatures({ features: all.filter((f) => f !== 'backups') });
    expect(missing).toEqual([SERVER_FEATURES.backups]);
    expect(missing[0]).toMatch(/backup/);
  });
});
