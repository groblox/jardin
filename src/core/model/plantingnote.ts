// A short free-text note on a planting ("started from Mom's seeds", "slugs love this corner").

/** Longest note kept, in characters. */
export const PLANTING_NOTE_MAX = 500;

// Control characters (line breaks kept), line/paragraph separators, zero-width and bidi-override marks.
const UNSAFE = new RegExp('[\\u0000-\\u0009\\u000B-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u2028-\\u202E\\u2066-\\u2069\\uFEFF]', 'g');

/**
 * A note made safe to store: text only, control characters dropped, line breaks kept (at most one blank
 * line in a row), ends trimmed, cut to {@link PLANTING_NOTE_MAX}. Blank or non-text gives `undefined`
 * (= no note), so clearing a note removes the field rather than leaving an empty string behind.
 */
export function cleanPlantingNote(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, PLANTING_NOTE_MAX)
    .trim();
  return text || undefined;
}
