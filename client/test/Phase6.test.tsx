import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GenerationProgress } from '@/components/ai/GenerationProgress';
import { json, mockApi, renderAt, user } from './utils';

const progress = (percent = 0, completed = 0, eligible = 2) => ({
  percent,
  completed,
  eligible,
  isEmpty: eligible === 0,
  expectedPercent: 10,
});
const tracker = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  title: 'Learn Linux',
  description: '',
  goal: 'Comfortable on the CLI',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: '2027-02-28',
  progressConfig: { model: 'tasks', skipped: 'incomplete', metricKey: null },
  progress: progress(),
  role: 'owner',
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
  ...over,
});
const task = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  trackerId: 't1',
  milestoneId: null,
  sectionId: null,
  title,
  description: '',
  completionCriteria: '',
  status: 'not_started',
  priority: 'medium',
  dueDate: '2027-01-08',
  estimatedMinutes: 30,
  actualMinutes: null,
  weight: 1,
  order: 0,
  dependencies: [],
  resources: [],
  tags: [],
  completedAt: null,
  completedOn: null,
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
  ...over,
});
const page =
  (data: unknown[], nextCursor: string | null = null) =>
  () =>
    json(200, { data, page: { nextCursor, limit: 30 } });
const detail =
  (over: Record<string, unknown> = {}) =>
  () =>
    json(200, {
      data: {
        tracker: tracker(),
        sections: [],
        milestones: [],
        habits: [],
        metrics: [],
        plannedThrough: null,
        nextBatch: null,
        source: 'manual',
        ...over,
      },
    });
const today =
  (over: Record<string, unknown> = {}) =>
  () =>
    json(200, { data: { date: '2027-01-06', tasks: [], habits: [], ...over } });
const base = {
  'GET /api/auth/me': () => json(200, { data: user }),
  'GET /api/me/today': today(),
  'GET /api/ai/proposals': () => json(200, { data: [] }),
  'GET /api/notes': page([]),
  'GET /api/trackers/t1/activity': page([]),
};

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.classList.remove('dark');
  window.localStorage.clear();
});

describe('app shell', () => {
  it('sidebar navigation, collapse, and the theme saved to the account', async () => {
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'PATCH /api/users/me': (_u, init) =>
        json(200, {
          data: {
            ...user,
            preferences: { theme: 'dark', weekStartsOn: 1 },
            ...JSON.parse(String(init.body)),
          },
        }),
    });
    renderAt('/app');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    for (const name of ['Overview', 'Trackers', 'Calendar', 'Notes', 'Activity'])
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    // No links to features that don't exist yet.
    expect(screen.queryByRole('link', { name: /friends/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(window.localStorage.getItem('tm-sidebar-collapsed')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));

    fireEvent.click(screen.getAllByRole('radio', { name: 'Dark theme' })[0]!);
    expect(document.documentElement).toHaveClass('dark');
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(true),
    );
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ preferences: { theme: 'dark' } });
  });

  it('the mobile menu opens as a dialog and closes with Escape or on navigation', async () => {
    mockApi({
      ...base,
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
    });
    const router = renderAt('/app');
    fireEvent.click(await screen.findByRole('button', { name: 'Open menu' }));
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    // It animates out (instantly under reduced motion, still one frame later).
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('link', { name: 'Trackers' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/trackers'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('overview', () => {
  it('shows a summary, today, drafts, and starts a plan from the quick prompt', async () => {
    mockApi({
      ...base,
      'GET /api/trackers': () =>
        json(200, {
          data: [tracker(), tracker({ id: 't2', title: 'Old', status: 'archived' })],
          page: { nextCursor: null, limit: 100 },
        }),
      'GET /api/me/today': today({
        tasks: [
          {
            task: task('a', 'Grep practice'),
            tracker: { id: 't1', title: 'Learn Linux' },
            overdue: false,
          },
          {
            task: task('b', 'Read man pages', { dueDate: '2027-01-04' }),
            tracker: { id: 't1', title: 'Learn Linux' },
            overdue: true,
          },
        ],
      }),
      'GET /api/ai/proposals': () =>
        json(200, {
          data: [
            {
              id: 'p1',
              status: 'draft',
              title: null,
              prompt: 'Learn Rust in 3 months',
              generation: {
                state: 'running',
                step: 'outline',
                startedAt: '2027-01-06T00:00:00.000Z',
                error: null,
              },
              updatedAt: '2027-01-06T00:00:00.000Z',
              expiresAt: '2027-01-13T00:00:00.000Z',
            },
          ],
        }),
    });
    const router = renderAt('/app');
    const summary = await screen.findByRole('region', { name: 'Summary' });
    await waitFor(() =>
      expect(within(summary).getByText('Active trackers').nextSibling).toHaveTextContent('1'),
    );
    expect(within(summary).getByText('Overdue').nextSibling).toHaveTextContent('1');
    expect(within(summary).getByText('Due today').nextSibling).toHaveTextContent('1');
    expect(await screen.findByRole('link', { name: 'Grep practice' })).toHaveAttribute(
      'href',
      '/app/trackers/t1/tasks/a',
    );
    const drafts = await screen.findByRole('region', { name: 'Drafts' });
    expect(
      within(drafts).getByRole('link', { name: /Learn Rust in 3 months.*Building/ }),
    ).toHaveAttribute('href', '/app/new/p1');

    fireEvent.change(screen.getByLabelText(/what do you want to achieve next/i), {
      target: { value: 'Run a 10k' },
    });
    fireEvent.click(screen.getByRole('button', { name: /plan it with ai/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/new'));
    expect(await screen.findByLabelText('Your goal')).toHaveValue('Run a 10k');
  });
});

describe('trackers list', () => {
  it('filters through the server, switches grid/list, and creates manually in a dialog', async () => {
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers': (url) =>
        json(200, {
          data: url.includes('q=linux')
            ? [tracker()]
            : [tracker(), tracker({ id: 't2', title: 'Save money', category: 'finance' })],
          page: { nextCursor: null, limit: 100 },
        }),
      'POST /api/trackers': () => json(201, { data: tracker({ id: 't3', title: 'Learn Go' }) }),
      'GET /api/trackers/t3': detail({ tracker: tracker({ id: 't3', title: 'Learn Go' }) }),
      'GET /api/trackers/t3/tasks': page([]),
      'GET /api/trackers/t3/activity': page([]),
    });
    const router = renderAt('/app/trackers');
    const list = await screen.findByRole('list', { name: 'Trackers' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    fireEvent.change(screen.getByLabelText('Search trackers'), { target: { value: 'linux' } });
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Trackers' })).getAllByRole('listitem'),
      ).toHaveLength(1),
    );
    expect(router.state.location.search).toContain('q=linux');
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'learning' } });
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'progress' } });
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([u]) => String(u).includes('category=learning') && String(u).includes('sort=progress'),
        ),
      ).toBe(true),
    );

    fireEvent.click(screen.getByRole('radio', { name: 'List view' }));
    expect(window.localStorage.getItem('tm-trackers-layout')).toBe('list');

    fireEvent.click(screen.getByRole('button', { name: 'Create manually' }));
    const dialog = await screen.findByRole('dialog', { name: 'Create a tracker' });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Learn Go' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create tracker' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/trackers/t3'));
    expect(await screen.findByText('Tracker created')).toBeInTheDocument();
  });
});

describe('task drawer and confirmations', () => {
  it('opens a task from its URL, saves edits, and deletes only after confirming', async () => {
    let tasks = [task('a', 'Install a distro'), task('b', 'Learn cd and ls')];
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers/t1/tasks': () =>
        json(200, { data: tasks, page: { nextCursor: null, limit: 500 } }),
      'GET /api/trackers/t1': detail(),
      'GET /api/trackers': () =>
        json(200, { data: [tracker()], page: { nextCursor: null, limit: 100 } }),
      'PATCH /api/tasks/a': (_u, init) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        tasks = tasks.map((t) =>
          t.id === 'a' ? { ...t, ...body, updatedAt: '2027-01-06T01:00:00.000Z' } : t,
        );
        return json(200, { data: tasks[0] });
      },
      'DELETE /api/tasks/b': () => {
        tasks = tasks.filter((t) => t.id !== 'b');
        return json(204);
      },
    });
    const router = renderAt('/app/trackers/t1/tasks/a');
    const drawer = await screen.findByRole('dialog', { name: 'Install a distro' });
    fireEvent.change(within(drawer).getByLabelText('Title'), {
      target: { value: 'Install Ubuntu' },
    });
    fireEvent.change(within(drawer).getByLabelText('Priority'), { target: { value: 'high' } });
    fireEvent.change(within(drawer).getByLabelText('Status'), { target: { value: 'in_progress' } });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Task saved')).toBeInTheDocument();
    // Saving re-renders the form; Escape must still close the drawer even if focus fell out.
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/trackers/t1/tasks'));
    fireEvent.click(await screen.findByRole('link', { name: 'Install Ubuntu' }));
    await screen.findByRole('dialog', { name: 'Install Ubuntu' });
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body))).toMatchObject({
      title: 'Install Ubuntu',
      priority: 'high',
      status: 'in_progress',
      estimatedMinutes: 30,
    });

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/trackers/t1/tasks'));

    // Delete asks first; Cancel keeps the task.
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Learn cd and ls' }));
    let confirm = await screen.findByRole('dialog', { name: 'Delete "Learn cd and ls"?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Learn cd and ls' }));
    confirm = await screen.findByRole('dialog', { name: 'Delete "Learn cd and ls"?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Task deleted')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Learn cd and ls' })).toBeNull());
  });
});

describe('calendar', () => {
  it('shows tasks and habit check-ins per day and moves between months', async () => {
    const fetchMock = mockApi({
      ...base,
      'GET /api/me/calendar': (url) =>
        json(200, {
          data: {
            from: '2026-12-28',
            to: '2027-02-07',
            today: '2027-01-06',
            tasks: url.includes('from=2026-12-28')
              ? [
                  {
                    id: 'a',
                    trackerId: 't1',
                    trackerTitle: 'Learn Linux',
                    milestoneId: null,
                    title: 'Grep practice',
                    dueDate: '2027-01-08',
                    status: 'not_started',
                    priority: 'medium',
                  },
                ]
              : [],
            habits: [
              {
                habitId: 'h1',
                trackerId: 't2',
                trackerTitle: 'Reading',
                title: 'Read 30 minutes',
                days: [
                  { date: '2027-01-05', state: 'done' },
                  { date: '2027-01-06', state: 'pending' },
                  { date: '2027-01-08', state: 'upcoming' },
                ],
              },
            ],
          },
        }),
    });
    renderAt('/app/calendar');
    const grid = await screen.findByRole('grid', { name: 'Calendar for January 2027' });
    fireEvent.click(
      // The app's fixed date style, whatever the browser locale (jsdom runs en-US).
      await within(grid).findByRole('button', { name: /^Friday 8 January: 1 task, 1 habit/ }),
    );
    const day = screen.getByRole('region', { name: 'Selected day 2027-01-08' });
    expect(within(day).getByRole('heading', { level: 3 })).toHaveTextContent(/^Friday 8 January$/);
    expect(await within(day).findByRole('link', { name: 'Grep practice' })).toHaveAttribute(
      'href',
      '/app/trackers/t1/tasks/a',
    );
    expect(within(day).getByText('scheduled')).toBeInTheDocument();
    // Weeks start on Monday: 28 Dec – 31 Jan is requested for January 2027.
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('from=2026-12-28&to=2027-01-31')),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(
      await screen.findByRole('grid', { name: 'Calendar for February 2027' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('from=2027-02-01'))).toBe(true),
    );
  });
});

describe('settings', () => {
  it('changes the password and the week start', async () => {
    const fetchMock = mockApi({
      ...base,
      'POST /api/users/me/password': () => json(200, { data: { signedOut: 2 } }),
      'PATCH /api/users/me': () =>
        json(200, { data: { ...user, preferences: { theme: 'system', weekStartsOn: 7 } } }),
    });
    renderAt('/app/settings/security');
    fireEvent.change(await screen.findByLabelText('Current password'), {
      target: { value: 'old password 123' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'new password 456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Signed out 2 other sessions.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveValue('');

    fireEvent.click(screen.getByRole('link', { name: 'Preferences' }));
    fireEvent.change(await screen.findByLabelText('Week starts on'), { target: { value: '7' } });
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([u, i]) => i?.method === 'PATCH' && String(u).endsWith('/users/me'),
        ),
      ).toBe(true),
    );
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ preferences: { weekStartsOn: 7 } });
  });
});

describe('landing page', () => {
  it('explains the product and offers sign up when signed out', async () => {
    mockApi({
      'GET /api/auth/me': () =>
        json(401, { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }),
    });
    renderAt('/');
    expect(
      await screen.findByRole('heading', { level: 1, name: /every goal is a line/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /start for free/i })[0]).toHaveAttribute(
      'href',
      '/register',
    );
    // The hero picture is decorative; its meaning is in the text. Tests run with reduced
    // motion, so it's the static map (the 3D scene is never even loaded).
    const hero = document.querySelector('[data-hero]')!;
    expect(hero).toHaveAttribute('aria-hidden', 'true');
    expect(hero).toHaveAttribute('data-hero', 'svg');
    expect(hero.querySelector('canvas')).toBeNull();
    expect(screen.getByText(/shows each goal as a line you ride/)).toBeInTheDocument();
  });
});

describe('generation progress', () => {
  it('says the AI is busy after 20 seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-06T00:00:00.000Z'));
    render(<GenerationProgress step="outline" startedAt="2027-01-06T00:00:00.000Z" leaveHint />);
    const steps = screen.getByRole('list', { name: 'Generation progress' });
    expect(within(steps).getByText('Understanding your goal').closest('li')).toHaveAttribute(
      'data-state',
      'done',
    );
    expect(within(steps).getByText('Building milestones').closest('li')).toHaveAttribute(
      'data-state',
      'active',
    );
    expect(within(steps).getByText('Planning first tasks').closest('li')).toHaveAttribute(
      'data-state',
      'pending',
    );
    expect(screen.queryByText("Still working, Google's AI is busy.")).toBeNull();
    act(() => vi.advanceTimersByTime(19_000));
    expect(screen.queryByText("Still working, Google's AI is busy.")).toBeNull();
    act(() => vi.advanceTimersByTime(1_500));
    expect(screen.getByText("Still working, Google's AI is busy.")).toBeInTheDocument();
    expect(screen.getByText(/You can leave this page/)).toBeInTheDocument();
  });
});

describe('load more', () => {
  it('pages through activity', async () => {
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers': () =>
        json(200, { data: [tracker()], page: { nextCursor: null, limit: 100 } }),
      'GET /api/me/activity': (url) =>
        url.includes('cursor=c2')
          ? page([
              {
                id: 'x2',
                action: 'task.completed',
                description: 'Completed "Older"',
                trackerId: 't1',
                actor: { id: 'u1', name: 'Ada' },
                createdAt: '2027-01-01T00:00:00.000Z',
              },
            ])()
          : page(
              [
                {
                  id: 'x1',
                  action: 'task.completed',
                  description: 'Completed "Newer"',
                  trackerId: 't1',
                  actor: { id: 'u1', name: 'Ada' },
                  createdAt: '2027-01-05T00:00:00.000Z',
                },
              ],
              'c2',
            )(),
    });
    renderAt('/app/activity');
    expect(await screen.findByText(/Completed "Newer"/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText(/Completed "Older"/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('cursor=c2'))).toBe(true);
    expect((await screen.findAllByRole('link', { name: 'Learn Linux' }))[0]).toHaveAttribute(
      'href',
      '/app/trackers/t1',
    );
  });
});
