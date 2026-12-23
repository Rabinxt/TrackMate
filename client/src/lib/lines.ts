/**
 * Line identity (Phase 11 redesign): every tracker is a transit line with a fixed colour and a
 * letter. The colour follows the tracker (hash of its id), never its position in a list, so a
 * filter or a new tracker never repaints the others.
 */
const LINE_COUNT = 6;

export function lineIndex(trackerId: string): number {
  let h = 0;
  for (let i = 0; i < trackerId.length; i++) h = (h * 31 + trackerId.charCodeAt(i)) >>> 0;
  return (h % LINE_COUNT) + 1;
}

/** CSS colour for a tracker's line (tuned per theme in styles/index.css). */
export const lineColor = (trackerId: string) => `var(--line-${lineIndex(trackerId)})`;

/** The bullet letter: the first letter or digit of the title. */
export function lineLetter(title: string): string {
  const m = /[\p{L}\p{N}]/u.exec(title);
  return (m?.[0] ?? '•').toUpperCase();
}

/** Days between two YYYY-MM-DD dates (UTC, no time zone drift). */
function days(a: string, b: string): number {
  return (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
}

/** Where a date sits on a line from start to end, 0–100 (clamped). */
export function positionOf(date: string, start: string, end: string): number {
  const span = days(start, end);
  if (span <= 0) return 0;
  return Math.min(100, Math.max(0, (days(start, date) / span) * 100));
}
