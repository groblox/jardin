import type { PlantType } from '../../core/crops/plants.ts';
import { getPlantGuide } from '../../core/crops/plantguides.ts';
import { plantGuideFacts, plantNames, rotationYearsFor, sowingBasics } from '../../core/planning/plantguide.ts';

export interface PlantGuideProps {
  plant?: PlantType | null;
  /** Summary label for the collapsed disclosure. */
  summary?: string;
  /** Avoid repeating sun hours when already shown directly above. */
  hideSun?: boolean;
  /** Avoid repeating sowing depth when already shown directly above (e.g. direct-sow guide). */
  hideDepth?: boolean;
  /** Avoid repeating germination temp/days when already shown directly above (e.g. indoor seed plan). */
  hideGerm?: boolean;
  /** Exposed mainly for tests; always false in normal UI so default views stay calm. */
  defaultOpen?: boolean;
}

/**
 * On-demand collapsible growing guide for a built-in plant.
 * Stays collapsed by default; hides itself cleanly for unknown/custom plants with no guide entry.
 */
export function PlantGuideDisclosure({
  plant,
  summary = 'Growing guide',
  hideSun = false,
  hideDepth = false,
  hideGerm = false,
  defaultOpen = false,
}: PlantGuideProps) {
  const guide = getPlantGuide(plant);
  if (!plant || !guide) return null;

  const rotation = rotationYearsFor(plant);
  const facts = plantGuideFacts(plant, { hideSun });
  const sowPrefix = sowingBasics(plant, { hideDepth, hideGerm });
  const plantingText = sowPrefix ? `${sowPrefix} ${guide.planting}` : guide.planting;
  const companions = plantNames(plant.companions);
  const avoid = plantNames(plant.avoid);

  return (
    <details className="sub-details plant-guide" open={defaultOpen || undefined}>
      <summary className="small">{summary}</summary>
      <div className="plant-guide-body">
        <p className="plant-guide-taxon small">
          <em>{guide.botanical}</em>
          {' · '}
          {plant.family} ({guide.familyCommon})
          {rotation ? ` · rotate every ${rotation} yr` : ''}
        </p>
        <p className="plant-guide-facts muted small">{facts.join(' · ')}</p>
        <dl className="plant-guide-dl small">
          <div className="plant-guide-row">
            <dt>Planting</dt>
            <dd>{plantingText}</dd>
          </div>
          <div className="plant-guide-row">
            <dt>Care &amp; feeding</dt>
            <dd>{guide.care}</dd>
          </div>
          <div className="plant-guide-row">
            <dt>Common ailments &amp; treatments</dt>
            <dd>
              <ul className="plant-guide-ailments">
                {guide.ailments.map((a) => (
                  <li key={a.name}>
                    <div className="ailment-head">
                      <b>{a.name}</b>
                      <span className="ailment-signs"> — {a.signs}</span>
                    </div>
                    <div className="ailment-fix">{a.treatment}</div>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
          <div className="plant-guide-row">
            <dt>Harvest</dt>
            <dd>{guide.harvest}</dd>
          </div>
          {companions.length > 0 && (
            <div className="plant-guide-row">
              <dt>Good companions</dt>
              <dd>{companions.join(', ')}</dd>
            </div>
          )}
          {avoid.length > 0 && (
            <div className="plant-guide-row">
              <dt>Avoid</dt>
              <dd>{avoid.join(', ')}</dd>
            </div>
          )}
        </dl>
      </div>
    </details>
  );
}
