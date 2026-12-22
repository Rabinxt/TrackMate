/**
 * My trackers (Phase 6): search, filter by status and category, sort, grid or list. Filters live in
 * the URL (shareable, survive reload) and are applied by the server. `?create=manual` opens the
 * manual form (the fallback when AI is unavailable).
 */
import {
  CATEGORY_PRESETS,
  TRACKER_CATEGORIES,
  TRACKER_STATUSES,
  todayIn,
  type TrackerCategory,
} from '@trackmate/shared';
import { LayoutGrid, List, Plus, Search, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { TrackerCard } from '@/components/trackers/TrackerCard';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/feedback';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { Modal } from '@/components/ui/modal';
import { Card, EmptyState, PageHeader, Segmented, Skeleton } from '@/components/ui/primitives';
import { useMe } from '@/hooks/useAuth';
import { useCreateTracker, useTrackers } from '@/hooks/useTrackers';
import { errorMessage, fieldErrors } from '@/lib/errors';
import type { TrackerListParams } from '@/services/api/trackers';

type Layout = 'grid' | 'list';
const LAYOUT_KEY = 'tm-trackers-layout';
const readLayout = (): Layout => {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
};

export function TrackersListPage() {
  const [params, setParams] = useSearchParams();
  const [layout, setLayoutState] = useState<Layout>(readLayout);
  const [search, setSearch] = useState(params.get('q') ?? '');
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );

  // Debounced search into the URL.
  useEffect(() => {
    const t = window.setTimeout(() => {
      if ((params.get('q') ?? '') !== search.trim()) set('q', search.trim());
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typed text drives this
  }, [search]);

  const query: TrackerListParams = {
    ...(params.get('q') ? { q: params.get('q')! } : {}),
    ...(params.get('status') ? { status: params.get('status')! } : {}),
    ...(params.get('category') ? { category: params.get('category')! } : {}),
    sort: (params.get('sort') as TrackerListParams['sort']) ?? 'updated',
  };
  const trackers = useTrackers(query);
  const filtered = !!(query.q || query.status || query.category);
  const creating = params.get('create') === 'manual';
  const setLayout = (l: Layout) => {
    setLayoutState(l);
    try {
      window.localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      /* not remembered */
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trackers"
        description="Everything you're working towards."
        actions={
          <>
            <Button asChild>
              <Link to="/app/new">
                <Sparkles /> Create with AI
              </Link>
            </Button>
            <Button variant="outline" onClick={() => set('create', 'manual')}>
              <Plus /> Create manually
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"
            aria-hidden
          />
          <label htmlFor="tracker-search" className="sr-only">
            Search trackers
          </label>
          <Input
            id="tracker-search"
            type="search"
            className="pl-8"
            placeholder="Search trackers"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <label htmlFor="tracker-status" className="sr-only">
          Status
        </label>
        <Select
          id="tracker-status"
          className="w-36"
          value={query.status ?? ''}
          onChange={(e) => set('status', e.target.value)}
        >
          <option value="">Any status</option>
          {TRACKER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s[0]!.toUpperCase() + s.slice(1)}
            </option>
          ))}
        </Select>
        <label htmlFor="tracker-category" className="sr-only">
          Category
        </label>
        <Select
          id="tracker-category"
          className="w-40"
          value={query.category ?? ''}
          onChange={(e) => set('category', e.target.value)}
        >
          <option value="">Any category</option>
          {TRACKER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_PRESETS[c].label}
            </option>
          ))}
        </Select>
        <label htmlFor="tracker-sort" className="sr-only">
          Sort by
        </label>
        <Select
          id="tracker-sort"
          className="w-44"
          value={query.sort}
          onChange={(e) => set('sort', e.target.value === 'updated' ? '' : e.target.value)}
        >
          <option value="updated">Recently updated</option>
          <option value="deadline">Deadline</option>
          <option value="progress">Progress</option>
          <option value="title">Title</option>
        </Select>
        <div className="ml-auto">
          <Segmented<Layout>
            label="Layout"
            value={layout}
            onChange={setLayout}
            options={[
              { value: 'grid', label: 'Grid view', icon: <LayoutGrid /> },
              { value: 'list', label: 'List view', icon: <List /> },
            ]}
          />
        </div>
      </div>

      {trackers.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : trackers.isError ? (
        <FormError message={errorMessage(trackers.error)} />
      ) : trackers.data.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No trackers match"
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setSearch('');
                  setParams({}, { replace: true });
                }}
              >
                Clear filters
              </Button>
            }
          >
            Try a different search or filter.
          </EmptyState>
        ) : (
          <EmptyState
            icon={<Sparkles />}
            title="Your next goal starts here"
            action={
              <Button asChild>
                <Link to="/app/new">Create your first tracker</Link>
              </Button>
            }
          >
            Describe a goal and get a plan, or build a tracker by hand.
          </EmptyState>
        )
      ) : layout === 'grid' ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Trackers">
          {trackers.data.map((t) => (
            <li key={t.id}>
              <TrackerCard tracker={t} />
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <ul className="divide-y" aria-label="Trackers">
            {trackers.data.map((t) => (
              <li key={t.id}>
                <TrackerCard tracker={t} layout="list" />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Modal
        open={creating}
        onClose={() => set('create', '')}
        title="Create a tracker"
        description="Start with the basics; add milestones, tasks and habits next."
      >
        <CreateTrackerForm />
      </Modal>
    </div>
  );
}

function CreateTrackerForm() {
  const me = useMe();
  const create = useCreateTracker();
  const navigate = useNavigate();
  const toast = useToast();
  const err = fieldErrors(create.error);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.mutate(
      {
        title: String(f.get('title') ?? ''),
        category: f.get('category') as TrackerCategory,
        description: '',
        goal: String(f.get('goal') ?? ''),
        startDate: String(f.get('startDate') ?? ''),
        targetDate: String(f.get('targetDate') ?? '') || null,
      },
      {
        onSuccess: (t) => {
          toast({ title: 'Tracker created', description: t.title });
          navigate(`/app/trackers/${t.id}`);
        },
      },
    );
  };
  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
      {!Object.keys(err).length && create.error && (
        <div className="sm:col-span-2">
          <FormError message={errorMessage(create.error)} />
        </div>
      )}
      <div className="sm:col-span-2">
        <Field label="Title" htmlFor="title" error={err.title}>
          <Input id="title" name="title" required placeholder="e.g. Learn Linux" data-autofocus />
        </Field>
      </div>
      <Field label="Category" htmlFor="category" error={err.category}>
        <Select id="category" name="category" defaultValue="learning">
          {TRACKER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_PRESETS[c].label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Start date" htmlFor="startDate" error={err.startDate}>
        <Input
          id="startDate"
          name="startDate"
          type="date"
          defaultValue={todayIn(me.data?.timezone ?? 'UTC')}
          required
        />
      </Field>
      <Field label="Target date (optional)" htmlFor="targetDate" error={err.targetDate}>
        <Input id="targetDate" name="targetDate" type="date" />
      </Field>
      <Field label="Goal (optional)" htmlFor="goal" error={err.goal}>
        <Input id="goal" name="goal" placeholder="What does success look like?" />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create tracker'}
        </Button>
      </div>
    </form>
  );
}
