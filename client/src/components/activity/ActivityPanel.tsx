import { FormError } from '@/components/ui/field';
import { useActivity } from '@/hooks/usePlanning';
import { errorMessage } from '@/lib/errors';

function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString();
}

/** Recent changes on a tracker (newest first), from the server's activity log. */
export function ActivityPanel({ trackerId }: { trackerId: string }) {
  const feed = useActivity(trackerId);
  return (
    <section aria-label="Activity" className="space-y-2">
      <h2 className="font-medium">Activity</h2>
      {feed.isPending ? (
        <p className="text-sm text-muted-foreground">Loading activity…</p>
      ) : feed.isError ? (
        <FormError message={errorMessage(feed.error)} />
      ) : feed.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="divide-y rounded-md border bg-card text-sm">
          {feed.data.map((a) => (
            <li key={a.id} className="flex flex-wrap justify-between gap-x-3 px-3 py-2">
              <span>
                {a.description} <span className="text-muted-foreground">· {a.actor.name}</span>
              </span>
              <time dateTime={a.createdAt} className="text-muted-foreground">
                {ago(a.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
