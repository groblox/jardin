/** Minutes after midnight as "9:00 AM". */
export function clockTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  return `${((h + 11) % 12) + 1}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Clock time in the garden's own time zone (falls back to the browser's). */
export function fmtTime(t: number, timeZone?: string): string {
  try {
    return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone });
  } catch {
    return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
}
