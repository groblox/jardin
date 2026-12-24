// Sowing depth and in-square layout ("how to plant this square"), learnt from the Loam planner's hole guide.
import { describe, it, expect } from 'vitest';
import { newBed } from '../src/core/gardenfile/defaults.ts';
import { sampleGarden } from '../src/core/gardenfile/sample.ts';
import { getPlant, PLANTS } from '../src/core/crops/plants.ts';
import { germText, inchText, plantingGuide, sowDepthText, squareLayout } from '../src/core/planning/seedstart.ts';
import { gardenTasks } from '../src/core/planning/tasks.ts';
import { bedFillMix } from '../src/core/crops/soil.ts';
import type { BedPlanting } from '../src/core/model/types.ts';

const planting = (plantId: string, extra: Partial<BedPlanting> = {}): BedPlanting =>
  ({ id: 'a', plantId, col: 0, row: 0, method: 'direct', season: 2027, plannedOn: '2027-04-10', ...extra });

describe('sowing depth', () => {
  it('every crop grown from seed has a sane depth; crops from cloves, crowns or slips have none', () => {
    for (const p of PLANTS) {
      if (p.germ) expect(p.sowDepthIn, p.id).toBeGreaterThanOrEqual(0);
      if (p.germ) expect(p.sowDepthIn, p.id).toBeLessThanOrEqual(2);
      else expect(p.sowDepthIn, p.id).toBeUndefined();
    }
  });

  it('big seeds go deeper than small ones; light-needing seed stays on the surface', () => {
    expect(getPlant('bean').sowDepthIn!).toBeGreaterThan(getPlant('carrot').sowDepthIn!);
    expect(getPlant('zucchini').sowDepthIn).toBe(1);
    expect(getPlant('celery').sowDepthIn).toBe(0);
    expect(sowDepthText(getPlant('celery'))).toMatch(/surface/);
  });

  it('formats inches with fractions', () => {
    expect([0.125, 0.25, 0.5, 0.75, 1, 1.5, 4].map(inchText)).toEqual(['⅛"', '¼"', '½"', '¾"', '1"', '1½"', '4"']);
  });

  it('indoor sowing text names the crop’s own depth instead of a blanket ¼"', () => {
    expect(germText(getPlant('cucumber'))).toMatch(/^Sow 1" deep\./);
    expect(germText(getPlant('tomato'))).toMatch(/^Sow ¼" deep\./);
    // The tip already says how (press onto the surface), so the depth isn't repeated.
    expect(germText(getPlant('celery'))).not.toMatch(/^Sow/);
    expect(germText(getPlant('celery'))).toMatch(/press it onto the surface/);
  });
});

describe('in-square layout', () => {
  it('lays out square-foot densities the usual way', () => {
    expect(squareLayout(getPlant('tomato'), 1)).toBe('1 in the middle of each square');
    expect(squareLayout(getPlant('lettuce'), 4)).toBe('4 per square in a 2 × 2 grid, 6" apart');
    expect(squareLayout(getPlant('beet'), 9)).toBe('9 per square in a 3 × 3 grid, 4" apart');
    expect(squareLayout(getPlant('carrot'), 16)).toBe('16 per square in a 4 × 4 grid, 3" apart');
    expect(squareLayout(getPlant('pea'), 8)).toMatch(/two rows of 4/);
    expect(squareLayout(getPlant('zucchini'), 1)).toBe('1 in the middle of each 2×2 ft spot');
  });

  it('follows a custom plant count on the planting', () => {
    expect(plantingGuide(planting('carrot', { count: 9 }), getPlant('carrot'))).toMatch(/^Sow 9 per square in a 3 × 3 grid/);
  });

  it('says how deep for seed sown in the bed, where to set transplants, and how to plant cloves', () => {
    expect(plantingGuide(planting('carrot'), getPlant('carrot'))).toMatch(/¼" deep: 2–3 seeds a spot/);
    expect(plantingGuide(planting('bean'), getPlant('bean'))).toMatch(/1" deep: 1–2 seeds a spot/);
    expect(plantingGuide(planting('tomato', { method: 'transplant' }), getPlant('tomato'))).toBe('Set 1 in the middle of each square.');
    expect(plantingGuide(planting('garlic'), getPlant('garlic'))).toMatch(/cloves pointed end up, 2" deep/);
  });

  it('sow and plant-out tasks carry the guide', () => {
    const g = sampleGarden(new Date(2026, 10, 6));
    g.site = { ...g.site, lastFrost: '04-15', firstFrost: '10-25' };
    g.beds = [newBed({ id: 'b1', name: 'Bed 1', widthFt: 4, lengthFt: 4, plantings: [planting('carrot')] })];
    const sow = gardenTasks(g, 2027).find((t) => t.kind === 'direct-sow');
    expect(sow?.detail).toMatch(/16 per square in a 4 × 4 grid/);
  });
});

describe('filling a new bed', () => {
  it('splits the bed volume into thirds with bag counts', () => {
    // 4×8 ft, 6" deep = 16 cu ft → 5.33 cu ft each → 6 compost bags, 2 vermiculite bags
    const fill = bedFillMix(newBed({ id: 'b', name: 'B', widthFt: 4, lengthFt: 8, soilDepthIn: 6 }));
    expect(fill.cuft).toBeCloseTo(16);
    expect(fill.each).toBeCloseTo(16 / 3);
    expect(fill.compostBags).toBe(6);
    expect(fill.vermiculiteBags).toBe(2);
  });
});
