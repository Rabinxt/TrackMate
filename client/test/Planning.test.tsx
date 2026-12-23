import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '@/utils/markdown';
import { json, mockApi, renderAt, user } from './utils';

const tracker = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  title: 'Cybersecurity basics',
  description: '',
  goal: '',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: '2027-07-04',
  progressConfig: { model: 'milestones', skipped: 'incomplete', metricKey: null },
  progress: { percent: 0, completed: 0, eligible: 0, isEmpty: true, expectedPercent: 0 },
  role: 'owner',
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
  ...over,
});
const milestone = {
  id: 'm3',
  trackerId: 't1',
  sectionId: null,
  title: 'Week 3: Networking',
  description: '',
  dueDate: '2027-01-24',
  weight: 1,
  order: 2,
  completionCriteria: '',
  manuallyCompletedAt: null,
  progress: {
    percent: 0,
    completed: 0,
    eligible: 0,
    capped: false,
    fullyPlanned: false,
    status: 'not_started',
  },
};
const detail = (over: Record<string, unknown> = {}) => ({
  data: {
    tracker: tracker(),
    sections: [],
    milestones: [milestone],
    habits: [],
    metrics: [],
    plannedThrough: '2027-01-17',
    nextBatch: { status: 'available', opensOn: null },
    source: 'ai',
    ...over,
  },
});
const note = (over: Record<string, unknown>) => ({
  id: 'n1',
  trackerId: 't1',
  taskId: null,
  title: '',
  content: '',
  author: { id: 'u1', name: 'Ada' },
  mine: true,
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
  ...over,
});
const empty = (limit: number) => () => json(200, { data: [], page: { nextCursor: null, limit } });
const base = {
  'GET /api/auth/me': () => json(200, { data: user }),
  'GET /api/notes': empty(30),
  'GET /api/trackers/t1/tasks': empty(500),
  'GET /api/trackers/t1/activity': empty(30),
};

describe('safe markdown for notes', () => {
  it('formats markdown but never renders HTML or unsafe links', () => {
    render(
      <Markdown
        source={[
          '# Day 1',
          'Used **VirtualBox** and `nmap`.',
          '- one',
          '- two',
          '<img src=x onerror=alert(1)>',
          '[safe](https://example.com) [bad](javascript:alert(1))',
        ].join('\n')}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Day 1' })).toBeInTheDocument();
    expect(screen.getByText('VirtualBox').tagName).toBe('STRONG');
    expect(screen.getByText('nmap').tagName).toBe('CODE');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'safe' })).toHaveAttribute(
      'href',
      'https://example.com',
    );
    expect(screen.queryByRole('link', { name: 'bad' })).toBeNull();
    expect(screen.getByText(/\[bad\]\(javascript:alert\(1\)\)/)).toBeInTheDocument();
  });
});

describe('notes on the tracker page', () => {
  it('adds a note; only the author sees edit and delete', async () => {
    const notes = [
      note({ id: 'n2', content: 'Shared by Bob', mine: false, author: { id: 'u2', name: 'Bob' } }),
    ];
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers/t1/ai/task-batch': () => json(200, { data: null }),
      'GET /api/notes': () => json(200, { data: notes, page: { nextCursor: null, limit: 30 } }),
      'POST /api/trackers/t1/notes': (_u, init) => {
        const body = JSON.parse(String(init.body)) as { title: string; content: string };
        notes.unshift(note({ ...body }));
        return json(201, { data: notes[0] });
      },
      'GET /api/trackers/t1': () => json(200, detail()),
    });
    renderAt('/app/trackers/t1/notes');
    const panel = await screen.findByRole('region', { name: 'Notes' });
    expect(await within(panel).findByText('Shared by Bob')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Edit note' })).toBeNull();

    fireEvent.change(within(panel).getByLabelText('Title (optional)'), {
      target: { value: 'Setup' },
    });
    fireEvent.change(within(panel).getByLabelText('Note'), {
      target: { value: 'Used **VirtualBox**' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add note' }));

    expect(await within(panel).findByText('VirtualBox')).toBeInTheDocument();
    expect(within(panel).getAllByRole('button', { name: 'Edit note' })).toHaveLength(1);
    const post = fetchMock.mock.calls.find(
      ([u, i]) => i?.method === 'POST' && u.endsWith('/notes'),
    )!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({
      title: 'Setup',
      content: 'Used **VirtualBox**',
    });
    // The form resets after saving.
    await waitFor(() => expect(within(panel).getByLabelText('Note')).toHaveValue(''));
  });
});

describe('next batch of AI tasks', () => {
  it('generates, previews, lets the user untick and rename, then applies', async () => {
    let open: unknown = null;
    const batch = {
      id: 'b1',
      trackerId: 't1',
      status: 'ready',
      window: { from: '2027-01-18', to: '2027-01-31' },
      tasks: [
        {
          ref: 'b3_t1',
          milestoneId: 'm3',
          title: 'Learn the OSI model',
          description: '',
          dueDate: '2027-01-18',
          estimatedMinutes: 60,
          priority: 'medium',
        },
        {
          ref: 'b3_t2',
          milestoneId: 'm3',
          title: 'Subnetting drills',
          description: '',
          dueDate: '2027-01-19',
          estimatedMinutes: 45,
          priority: 'medium',
        },
        {
          ref: 'b3_t3',
          milestoneId: 'm3',
          title: 'Wireshark lab',
          description: '',
          dueDate: '2027-01-20',
          estimatedMinutes: 90,
          priority: 'high',
        },
      ],
      warnings: [],
      expiresAt: '2027-01-05T00:00:00.000Z',
    };
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers/t1/notes': empty(100),
      'GET /api/trackers/t1/ai/task-batch': () => json(200, { data: open }),
      'POST /api/trackers/t1/ai/task-batch': () => {
        open = batch;
        return json(200, { data: batch });
      },
      'POST /api/ai/batches/b1/apply': () => {
        open = null;
        return json(200, { data: { applied: 2, plannedThrough: '2027-01-31' } });
      },
      'GET /api/trackers/t1': () => json(200, detail()),
    });
    renderAt('/app/trackers/t1');
    const panel = await screen.findByRole('region', { name: 'Plan next weeks' });
    expect(within(panel).getByText(/tasks planned through Sun, 17 Jan/i)).toBeInTheDocument();
    fireEvent.change(await within(panel).findByLabelText('Weeks to plan'), {
      target: { value: '2' },
    });
    fireEvent.click(within(panel).getByRole('button', { name: /plan next weeks/i }));

    const preview = await within(panel).findByLabelText('Proposed tasks');
    expect(within(preview).getAllByRole('checkbox')).toHaveLength(3);
    expect(within(preview).getAllByText(/Week 3: Networking/)).toHaveLength(3);
    fireEvent.click(within(preview).getByRole('checkbox', { name: 'Include Subnetting drills' }));
    fireEvent.change(within(preview).getByLabelText('Title for Wireshark lab'), {
      target: { value: 'Wireshark capture lab' },
    });
    fireEvent.click(within(preview).getByRole('button', { name: 'Add 2 tasks' }));

    await waitFor(() => expect(within(panel).queryByLabelText('Proposed tasks')).toBeNull());
    const apply = fetchMock.mock.calls.find(([u]) => u.includes('/apply'))!;
    expect(JSON.parse(String(apply[1]!.body))).toEqual({
      acceptedRefs: ['b3_t1', 'b3_t3'],
      edits: { b3_t3: { title: 'Wireshark capture lab' } },
    });
    const gen = fetchMock.mock.calls.find(
      ([u, i]) => i?.method === 'POST' && u.endsWith('/ai/task-batch'),
    )!;
    expect(JSON.parse(String(gen[1]!.body))).toEqual({ weeks: 2 });
  });

  it('viewers see the planned-through date but cannot generate', async () => {
    mockApi({
      ...base,
      'GET /api/trackers/t1/notes': empty(100),
      'GET /api/trackers/t1': () => json(200, detail({ tracker: tracker({ role: 'viewer' }) })),
    });
    renderAt('/app/trackers/t1');
    expect(
      await screen.findByText(/AI plan: tasks are planned through Sun, 17 Jan/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /plan next weeks/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add habit' })).toBeNull();
  });
});

describe('plan-ahead limit', () => {
  it('explains when planning opens instead of offering the button', async () => {
    mockApi({
      ...base,
      'GET /api/trackers/t1/notes': empty(100),
      'GET /api/trackers/t1/ai/task-batch': () => json(200, { data: null }),
      'GET /api/trackers/t1': () =>
        json(
          200,
          detail({
            plannedThrough: '2027-02-07',
            nextBatch: { status: 'too_early', opensOn: '2027-01-11' },
          }),
        ),
    });
    renderAt('/app/trackers/t1');
    const panel = await screen.findByRole('region', { name: 'Plan next weeks' });
    expect(
      await within(panel).findByText(/You can plan the next weeks from Mon, 11 Jan/),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /plan next weeks/i })).toBeNull();
  });
});

describe('manual habits', () => {
  it('adds a habit on chosen days to a manual tracker', async () => {
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers/t1/notes': empty(100),
      'POST /api/trackers/t1/habits': () =>
        json(201, {
          data: {
            id: 'h9',
            title: 'Run',
            description: '',
            schedule: {
              type: 'weekdays',
              weekdays: [1, 3, 5],
              timesPerWeek: null,
              intervalDays: null,
            },
            metricKeys: [],
            target: null,
            startDate: '2027-01-04',
            endDate: '2027-07-04',
          },
        }),
      'GET /api/trackers/t1': () =>
        json(
          200,
          detail({ milestones: [], plannedThrough: null, nextBatch: null, source: 'manual' }),
        ),
    });
    renderAt('/app/trackers/t1/habits');
    const section = await screen.findByRole('region', { name: 'Habits' });
    expect(within(section).getByText(/No habits yet/)).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Add habit' }));
    fireEvent.change(within(section).getByLabelText('Habit'), { target: { value: 'Run' } });
    fireEvent.change(within(section).getByLabelText('How often'), {
      target: { value: 'weekdays' },
    });
    // Default Mon–Fri: untick Tue and Thu.
    fireEvent.click(within(section).getByLabelText('Tue'));
    fireEvent.click(within(section).getByLabelText('Thu'));
    fireEvent.click(within(section).getByRole('button', { name: 'Add habit' }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(true),
    );
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({
      title: 'Run',
      schedule: { type: 'weekdays', weekdays: [1, 3, 5], timesPerWeek: null, intervalDays: null },
      metricKeys: [],
      target: null,
    });
  });
});

describe('editing a habit', () => {
  it('switching a daily habit to chosen days starts from Mon–Fri', async () => {
    const habit = {
      id: 'h1',
      title: 'Practise',
      description: '',
      schedule: { type: 'daily', weekdays: [], timesPerWeek: null, intervalDays: null },
      metricKeys: [],
      target: null,
      startDate: '2027-01-04',
      endDate: null,
    };
    const days = Array.from({ length: 84 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 9, 12 + i)).toISOString().slice(0, 10),
      state: 'before_start',
    }));
    const fetchMock = mockApi({
      ...base,
      'GET /api/trackers/t1/notes': empty(100),
      'GET /api/habits/h1/stats': () =>
        json(200, {
          data: {
            habitId: 'h1',
            today: '2027-01-04',
            unit: 'days',
            currentStreak: 0,
            longestStreak: 0,
            completionRate: null,
            done: 0,
            skipped: 0,
            missed: 0,
            todayScheduled: true,
            todayStatus: 'pending',
            todayCheckIn: null,
            thisWeek: null,
            days,
          },
        }),
      'PATCH /api/habits/h1': (_u, init) =>
        json(200, { data: { ...habit, ...JSON.parse(String(init.body)) } }),
      'GET /api/trackers/t1': () =>
        json(
          200,
          detail({
            milestones: [],
            plannedThrough: null,
            nextBatch: null,
            source: 'manual',
            habits: [habit],
          }),
        ),
    });
    renderAt('/app/trackers/t1/habits');
    const section = await screen.findByRole('region', { name: 'Habits' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Edit habit' }));
    fireEvent.change(within(section).getByLabelText('How often'), {
      target: { value: 'weekdays' },
    });
    for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
      expect(within(section).getByLabelText(d)).toBeChecked();
    expect(within(section).getByLabelText('Sat')).not.toBeChecked();
    fireEvent.click(within(section).getByRole('button', { name: 'Save habit' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(true),
    );
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body)).schedule.weekdays).toEqual([1, 2, 3, 4, 5]);
  });
});
