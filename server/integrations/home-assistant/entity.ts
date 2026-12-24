export interface HaEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
  /** HA 2024.3+: when the device last reported, even if the value didn't change. */
  last_reported?: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** An entity as the page sees it: name, state, unit and when it last reported. */
export function entityLite(e: HaEntity) {
  return {
    id: e.entity_id,
    name: text(e.attributes.friendly_name) ?? e.entity_id,
    state: e.state,
    unit: text(e.attributes.unit_of_measurement),
    deviceClass: text(e.attributes.device_class),
    // When the device last reported, and when its state last changed: the page flags old or missing readings.
    reportedAt: e.last_reported ?? e.last_updated ?? e.last_changed,
    changedAt: e.last_changed,
  };
}
