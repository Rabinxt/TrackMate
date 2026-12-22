import { Activity as ActivityIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { Card, EmptyState, LoadingRows } from '@/components/ui/primitives';
import { useActivityFeed } from '@/hooks/usePlanning';
import { errorMessage } from '@/lib/errors';

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Recent changes, newest first, from the server's activity log: one tracker, or (without
 * `trackerId`) every tracker you belong to. Paged with "Load more".
 */
export function ActivityPanel({
  trackerId,
  showTracker = false,
  trackerTitles,
}: {
  trackerId?: string;
  showTracker?: boolean;
  trackerTitles?: Map<string, string>;
}) {
  const feed = useActivityFeed(trackerId);
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section aria-label="Activity" className="space-y-2">
      {feed.isPending ? (
        <LoadingRows label="Loading activity" />
      ) : feed.isError ? (
        <FormError message={errorMessage(feed.error)} />
      ) : items.length === 0 ? (
        <EmptyState icon={<ActivityIcon />} title="No activity yet">
          Changes to tasks, habits, notes and plans show up here.
        </EmptyState>
      ) : (
        <>
          <Card>
            <ol className="divide-y text-sm">
              {items.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 py-2.5"
                >
                  <span className="min-w-0">
                    {a.description} <span className="text-muted-foreground">· {a.actor.name}</span>
                    {showTracker && a.trackerId && trackerTitles?.get(a.trackerId) && (
                      <>
                        {' '}
                        ·{' '}
                        <Link
                          to={`/app/trackers/${a.trackerId}`}
                          className="text-primary underline underline-offset-2"
                        >
                          {trackerTitles.get(a.trackerId)}
                        </Link>
                      </>
                    )}
                  </span>
                  <time
                    dateTime={a.createdAt}
                    className="text-muted-foreground"
                    title={new Date(a.createdAt).toLocaleString()}
                  >
                    {ago(a.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          </Card>
          {feed.hasNextPage && (
            <Button
              variant="outline"
              size="sm"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              {feed.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
