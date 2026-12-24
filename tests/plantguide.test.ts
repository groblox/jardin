// Catalog coverage, formatting helpers, graceful fallback, and collapsed/expanded rendering
// for Jardin's on-demand plant growing guide.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { PLANTS, PLANT_BY_ID, getPlant, type PlantType } from '../src/core/crops/plants.ts';
import { PLANT_GUIDES, getPlantGuide, type PlantAilment, type PlantGuide } from '../src/core/crops/plantguides.ts';
import { plantGuideFacts, plantNames, rotationYearsFor, sowingBasics } from '../src/core/planning/plantguide.ts';
import { PlantGuideDisclosure } from '../src/ui/components/PlantGuide.tsx';

const TEXT_FIELDS: (Exclude<keyof PlantGuide, 'ailments'>)[] = ['botanical', 'familyCommon', 'planting', 'care', 'harvest'];
const AILMENT_FIELDS: (keyof PlantAilment)[] = ['name', 'signs', 'treatment'];

describe('PLANT_GUIDES catalog completeness', () => {
  it('covers 100% of built-in catalog plants with complete, non-empty guide entries', () => {
    expect(PLANTS.length).toBeGreaterThanOrEqual(80);
    for (const plant of PLANTS) {
      const guide = PLANT_GUIDES[plant.id];
      expect(guide, `missing guide for ${plant.id}`).toBeDefined();
      for (const field of TEXT_FIELDS) {
        const val = guide[field];
        expect(typeof val, `${plant.id}.${field} type`).toBe('string');
        expect(val.trim().length, `${plant.id}.${field} non-empty`).toBeGreaterThanOrEqual(4);
        expect(val, `${plant.id}.${field} trimmed`).toBe(val.trim());
        expect(val, `${plant.id}.${field} no placeholder`).not.toMatch(/\b(TODO|TBD|FIXME|lorem)\b/i);
      }
      // Botanical name is a capitalized Latin binomial (at least genus + epithet).
      expect(guide.botanical, `${plant.id}.botanical`).toMatch(/^[A-Z][a-z]+ [a-z×]/);
    }
  });

  it('gives every built-in catalog plant at least 2 structured ailments with name, signs, and treatment', () => {
    for (const plant of PLANTS) {
      const guide = PLANT_GUIDES[plant.id];
      expect(Array.isArray(guide.ailments), `${plant.id}.ailments is array`).toBe(true);
      expect(guide.ailments.length, `${plant.id}.ailments >= 2`).toBeGreaterThanOrEqual(2);
      const seen = new Set<string>();
      for (const [i, ailment] of guide.ailments.entries()) {
        for (const field of AILMENT_FIELDS) {
          const val = ailment[field];
          expect(typeof val, `${plant.id}.ailments[${i}].${field} type`).toBe('string');
          expect(val.trim().length, `${plant.id}.ailments[${i}].${field} non-empty`).toBeGreaterThanOrEqual(4);
          expect(val, `${plant.id}.ailments[${i}].${field} trimmed`).toBe(val.trim());
          expect(val, `${plant.id}.ailments[${i}].${field} no placeholder`).not.toMatch(/\b(TODO|TBD|FIXME|lorem)\b/i);
        }
        const key = ailment.name.toLowerCase();
        expect(seen.has(key), `${plant.id} duplicate ailment ${ailment.name}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it('has no orphaned or duplicate keys outside the plant catalog', () => {
    const catalogIds = new Set(PLANTS.map((p) => p.id));
    const guideIds = Object.keys(PLANT_GUIDES);
    expect(guideIds.length).toBe(catalogIds.size);
    for (const id of guideIds) {
      expect(catalogIds.has(id), `unexpected guide key ${id}`).toBe(true);
    }
  });
});

describe('plant guide helpers', () => {
  it('looks up guides by plant object or id and falls back cleanly for unknown/custom plants', () => {
    const tomato = getPlant('tomato');
    expect(getPlantGuide(tomato)?.botanical).toBe('Solanum lycopersicum');
    expect(getPlantGuide('tomato')?.familyCommon).toBe('Nightshade');
    expect(getPlantGuide('custom-user-crop')).toBeUndefined();
    expect(getPlantGuide('')).toBeUndefined();
    expect(getPlantGuide(null)).toBeUndefined();
    expect(getPlantGuide(undefined)).toBeUndefined();
  });

  it('derives scannable facts from PlantType without duplicating sun when hidden', () => {
    const tomatoFacts = plantGuideFacts(getPlant('tomato'));
    expect(tomatoFacts).toEqual([
      'warm-season',
      'frost-tender',
      '6–8h sun',
      'heavy feeder',
      'pH 6.0–6.8',
      '5 ft tall',
      '24" roots',
    ]);
    expect(plantGuideFacts(getPlant('tomato'), { hideSun: true })).not.toContain('6–8h sun');

    const beanFacts = plantGuideFacts(getPlant('bean'));
    expect(beanFacts).toContain('nitrogen fixer');

    const radishFacts = plantGuideFacts(getPlant('radish'));
    expect(radishFacts).toContain('6" tall');
    expect(radishFacts).toContain('frost-hardy');

    const chiveFacts = plantGuideFacts(getPlant('chive'));
    expect(chiveFacts[0]).toBe('perennial');
  });

  it('reports crop rotation years for annual families and omits them for perennials', () => {
    expect(rotationYearsFor(getPlant('tomato'))).toBe(3);
    expect(rotationYearsFor(getPlant('bean'))).toBe(2);
    expect(rotationYearsFor(getPlant('chive'))).toBeUndefined();
    expect(rotationYearsFor(getPlant('asparagus'))).toBeUndefined();
  });

  it('builds sowing basics without repeating depth or germination when already displayed above', () => {
    expect(sowingBasics(getPlant('tomato'))).toBe('Sow ¼" deep · soil 70–85°F (5–10 days to sprout).');
    expect(sowingBasics(getPlant('carrot'), { hideDepth: true })).toBe('Soil 60–80°F (7–21 days to sprout).');
    expect(sowingBasics(getPlant('tomato'), { hideGerm: true })).toBe('');
    expect(sowingBasics(getPlant('garlic'))).toBe('');
    expect(sowingBasics(getPlant('asparagus'))).toBe('');
  });

  it('resolves companion/avoid IDs to display names and keeps uncatalogued names readable', () => {
    expect(plantNames(['basil', 'carrot'])).toEqual(['Basil', 'Carrot']);
    expect(plantNames(['chamomile'])).toEqual(['chamomile']);
    expect(PLANT_BY_ID['tomato']).toBeDefined();
  });
});

describe('PlantGuideDisclosure rendering', () => {
  it('renders collapsed by default with no open attribute', () => {
    const html = renderToStaticMarkup(createElement(PlantGuideDisclosure, { plant: getPlant('tomato') }));
    expect(html).toContain('<details class="sub-details plant-guide">');
    expect(html).not.toContain('<details class="sub-details plant-guide" open');
    expect(html).toContain('<summary class="small">Growing guide</summary>');
    expect(html).toContain('<em>Solanum lycopersicum</em>');
    expect(html).toContain('Solanaceae (Nightshade) · rotate every 3 yr');
  });

  it('renders expanded state cleanly with all horticultural sections and custom summary', () => {
    const html = renderToStaticMarkup(
      createElement(PlantGuideDisclosure, {
        plant: getPlant('tomato'),
        summary: 'Growing guide for Tomato',
        defaultOpen: true,
      }),
    );
    expect(html).toContain('<details class="sub-details plant-guide" open="">');
    expect(html).toContain('Growing guide for Tomato');
    expect(html).toContain('<dt>Planting</dt>');
    expect(html).toContain('<dt>Care &amp; feeding</dt>');
    expect(html).toContain('<dt>Common ailments &amp; treatments</dt>');
    expect(html).toContain('<ul class="plant-guide-ailments">');
    expect(html).toContain('<b>Early blight</b>');
    expect(html).toContain('<b>Blossom-end rot</b>');
    expect(html).toContain('<dt>Harvest</dt>');
    expect(html).toContain('<dt>Good companions</dt>');
    expect(html).toContain('<dt>Avoid</dt>');
    expect(html).toContain('Sow ¼&quot; deep · soil 70–85°F (5–10 days to sprout).');
  });

  it('suppresses sowing depth or germination when already shown right above', () => {
    const indoorHtml = renderToStaticMarkup(
      createElement(PlantGuideDisclosure, { plant: getPlant('tomato'), hideGerm: true }),
    );
    expect(indoorHtml).not.toContain('70–85°F');
    expect(indoorHtml).toContain('Set transplants deep');

    const directHtml = renderToStaticMarkup(
      createElement(PlantGuideDisclosure, { plant: getPlant('carrot'), hideDepth: true }),
    );
    expect(directHtml).not.toContain('Sow ¼');
    expect(directHtml).toContain('Soil 60–80°F');
  });

  it('omits empty companion or avoid rows cleanly', () => {
    const spinachHtml = renderToStaticMarkup(createElement(PlantGuideDisclosure, { plant: getPlant('spinach') }));
    expect(spinachHtml).toContain('<dt>Good companions</dt>');
    expect(spinachHtml).not.toContain('<dt>Avoid</dt>');

    const bayHtml = renderToStaticMarkup(createElement(PlantGuideDisclosure, { plant: getPlant('bay') }));
    expect(bayHtml).not.toContain('<dt>Good companions</dt>');
    expect(bayHtml).not.toContain('<dt>Avoid</dt>');
  });

  it('hides itself completely for unknown/custom plants or missing plant', () => {
    const customPlant: PlantType = {
      ...getPlant('tomato'),
      id: 'custom-garden-crop',
      name: 'Custom crop',
    };
    expect(renderToStaticMarkup(createElement(PlantGuideDisclosure, { plant: customPlant }))).toBe('');
    expect(renderToStaticMarkup(createElement(PlantGuideDisclosure, { plant: null }))).toBe('');
    expect(renderToStaticMarkup(createElement(PlantGuideDisclosure, { plant: undefined }))).toBe('');
  });
});
