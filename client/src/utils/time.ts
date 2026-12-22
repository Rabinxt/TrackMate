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
