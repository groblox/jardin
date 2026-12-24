// Where the names on the Site map go (4.1): clear of each other, and inside the part of the map on screen.
// Pure geometry in map units; the map measures the text and draws the result.

export interface LabelRequest<T> {
  item: T;
  /** Size of the text box. */
  w: number;
  h: number;
  /** Places the label's centre could go, best first (above the bed, below it, …). */
  spots: [number, number][];
  /** Higher is placed first and so keeps its best spot. */
  priority: number;
  /** A label that must show (a bed's name, the selection): moved further rather than dropped. */
  required?: boolean;
}

export interface PlacedLabel<T> {
  item: T;
  x: number;
  y: number;
}

interface Rect { x0: number; y0: number; x1: number; y1: number }

/**
 * Greedy placement, most important first. Each label takes the first of its spots that is on screen
 * (nudged in from the edge if it sticks out) and clear of the labels already placed. If none is clear,
 * a required label steps away from its best spot a line at a time; an optional one is left out.
 * A label whose spots are all off screen is left out.
 */
export function placeLabels<T>(reqs: LabelRequest<T>[], view: Rect, gap: number): PlacedLabel<T>[] {
  const placed: Rect[] = [];
  const out: PlacedLabel<T>[] = [];
  const order = reqs.map((r, i) => ({ r, i })).sort((a, b) => b.r.priority - a.r.priority || a.i - b.i);
  for (const { r } of order) {
    const boxAt = (x: number, y: number): Rect => ({ x0: x - r.w / 2, y0: y - r.h / 2, x1: x + r.w / 2, y1: y + r.h / 2 });
    const free = (b: Rect) => !placed.some((p) => b.x0 < p.x1 + gap && p.x0 < b.x1 + gap && b.y0 < p.y1 + gap && p.y0 < b.y1 + gap);
    // On screen = its box reaches into the view; then it is slid fully inside (when the view is big enough).
    const onScreen = ([x, y]: [number, number]): [number, number] | null => {
      const b = boxAt(x, y);
      if (b.x1 < view.x0 || b.x0 > view.x1 || b.y1 < view.y0 || b.y0 > view.y1) return null;
      const cx = view.x1 - view.x0 >= r.w + 2 * gap ? Math.min(view.x1 - gap - r.w / 2, Math.max(view.x0 + gap + r.w / 2, x)) : x;
      const cy = view.y1 - view.y0 >= r.h + 2 * gap ? Math.min(view.y1 - gap - r.h / 2, Math.max(view.y0 + gap + r.h / 2, y)) : y;
      return [cx, cy];
    };
    const spots = r.spots.map(onScreen).filter((s): s is [number, number] => !!s);
    if (!spots.length) continue;
    let at = spots.find(([x, y]) => free(boxAt(x, y))) ?? null;
    if (!at && r.required) {
      // Step away from the best spot: a line up then a line down, a little further each time; then the
      // same to either side of it.
      const [bx, by] = spots[0];
      const steps: [number, number][] = [];
      for (let k = 1; k <= 8; k++) steps.push([0, -k], [0, k]);
      for (const side of [-1, 1]) for (let k = 0; k <= 4; k++) steps.push(...(k ? [[side, -k], [side, k]] as [number, number][] : [[side, 0]] as [number, number][]));
      for (const [dx, dy] of steps) {
        const s = onScreen([bx + dx * (r.w + gap), by + dy * (r.h + gap)]);
        if (s && free(boxAt(s[0], s[1]))) {
          at = s;
          break;
        }
      }
      at ??= spots[0];
    }
    if (!at) continue;
    placed.push(boxAt(at[0], at[1]));
    out.push({ item: r.item, x: at[0], y: at[1] });
  }
  return out;
}
