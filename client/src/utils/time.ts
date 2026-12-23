/** "3:40 pm on Thu 24 Dec" in the given timezone (the user's, from their profile). */
export function formatLocalTime(iso: string, timeZone: string): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat('en-AU', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(at);
  const day = new Intl.DateTimeFormat('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).format(at);
  return `${time} on ${day}`;
}

const asUtc = (date: string) => new Date(`${date}T00:00:00Z`);

/** A calendar date (YYYY-MM-DD) as "Tue 22 Dec". Read as UTC, so it never shifts a day. */
export function formatDay(date: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(asUtc(date));
}

/** A calendar date as "Tuesday 22 December". */
export function formatLongDay(date: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(asUtc(date));
}
