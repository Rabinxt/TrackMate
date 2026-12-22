/** Workspace pages across all trackers (Phase 6): calendar, notes and activity. */
import { NotebookPen, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ActivityPanel } from '@/components/activity/ActivityPanel';
import { WorkspaceAnalyticsPanel } from '@/components/analytics/AnalyticsPanels';
import { MonthCalendar } from '@/components/calendar/MonthCalendar';
import { NoteItem } from '@/components/notes/NotesPanel';
import { Button } from '@/components/ui/button';
import { FormError, Input, Select } from '@/components/ui/field';
import { EmptyState, LoadingRows, PageHeader, Skeleton } from '@/components/ui/primitives';
import { useAllNotes } from '@/hooks/usePlanning';
import { useToday, useTrackers } from '@/hooks/useTrackers';
import { errorMessage } from '@/lib/errors';

export function CalendarPage() {
  const today = useToday();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        description="Tasks by due date and habit check-ins across your trackers."
      />
      {today.isPending ? (
        <Skeleton className="h-96" />
      ) : today.isError ? (
        <FormError message={errorMessage(today.error)} />
      ) : (
        <MonthCalendar today={today.data.date} />
      )}
    </div>
  );
}

export function NotesPage() {
  const trackers = useTrackers();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [trackerId, setTrackerId] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const notes = useAllNotes({ ...(q ? { q } : {}), ...(trackerId ? { trackerId } : {}) });
  const titles = useMemo(
    () => new Map((trackers.data ?? []).map((t) => [t.id, t.title])),
    [trackers.data],
  );
  const items = notes.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Notes" description="Everything you've written, across trackers." />
      <div className="flex flex-wrap gap-2">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"
            aria-hidden
          />
          <label htmlFor="notes-search" className="sr-only">
            Search notes
          </label>
          <Input
            id="notes-search"
            type="search"
            className="pl-8"
            placeholder="Search notes"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <label htmlFor="notes-tracker" className="sr-only">
          Tracker
        </label>
        <Select
          id="notes-tracker"
          className="w-56"
          value={trackerId}
          onChange={(e) => setTrackerId(e.target.value)}
        >
          <option value="">All trackers</option>
          {(trackers.data ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </Select>
      </div>
      {notes.isPending ? (
        <LoadingRows label="Loading notes" />
      ) : notes.isError ? (
        <FormError message={errorMessage(notes.error)} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<NotebookPen />}
          title={q || trackerId ? 'No notes match' : 'No notes yet'}
        >
          {q || trackerId ? 'Try another search.' : 'Add notes from any tracker or task.'}
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((n) => (
              <NoteItem
                key={n.id}
                note={n}
                trackerId={n.trackerId}
                trackerTitle={titles.get(n.trackerId) ?? 'Tracker'}
              />
            ))}
          </ul>
          {notes.hasNextPage && (
            <Button
              variant="outline"
              size="sm"
              disabled={notes.isFetchingNextPage}
              onClick={() => void notes.fetchNextPage()}
            >
              {notes.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" description="How your work adds up across trackers." />
      <WorkspaceAnalyticsPanel />
    </div>
  );
}

export function ActivityPage() {
  const trackers = useTrackers();
  const titles = useMemo(
    () => new Map((trackers.data ?? []).map((t) => [t.id, t.title])),
    [trackers.data],
  );
  return (
    <div className="space-y-6">
      <PageHeader title="Activity" description="Recent changes on your trackers and account." />
      <ActivityPanel showTracker trackerTitles={titles} />
    </div>
  );
}
