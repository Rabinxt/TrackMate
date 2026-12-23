import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const tracker = {
  id: 't1',
  title: 'Learn Linux',
  description: '',
  goal: '',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: '2027-01-24',
  progressConfig: { model: 'tasks', skipped: 'incomplete', metricKey: null },
  progress: { percent: 50, completed: 2, eligible: 4, isEmpty: false, expectedPercent: 30 },
  role: 'owner',
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
};
const days = ['2027-01-04', '2027-01-05', '2027-01-06'];
const analytics = (over: Record<string, unknown> = {}) => ({
  range: { key: '7d', from: '2027-01-04', to: '2027-01-06', today: '2027-01-06' },
  summary: {
    tasksCompleted: 2,
    tasksCompletedTotal: 2,
    onTimeRate: 50,
    taskMinutes: 90,
    loggedMinutes: 0,
    checkInsDone: 0,
    activeDays: 2,
  },
  progress: {
    points: [
      { date: '2027-01-04', percent: null, expected: 0 },
      { date: '2027-01-05', percent: 25, expected: 5 },
      { date: '2027-01-06', percent: 50, expected: 10 },
    ],
    firstRecorded: '2027-01-05',
  },
  activity: {
    days: days.map((date, i) => ({ date, tasks: i === 0 ? 0 : 1, checkIns: 0, logs: 0 })),
    weeks: [{ weekStart: '2027-01-04', tasks: 2, checkIns: 0, logs: 0 }],
  },
  time: {
    days: days.map((date, i) => ({ date, taskMinutes: i * 30, loggedMinutes: 0 })),
    weeks: [{ weekStart: '2027-01-04', taskMinutes: 90, loggedMinutes: 0 }],
    estimates: { tasks: 2, estimated: 60, actual: 90 },
  },
  milestones: [
    {
      id: 'm1',
      title: 'Week 1',
      percent: 100,
      status: 'completed',
      dueDate: '2027-01-05',
      completedOn: '2027-01-06',
      onTime: false,
    },
  ],
  metrics: [],
  habits: [
    {
      habitId: 'h1',
      title: 'Type',
      unit: 'days',
      currentStreak: 1,
      longestStreak: 2,
      completionRate: 0.5,
      days: days.map((date, i) => ({ date, state: ['done', 'missed', 'pending'][i] })),
    },
  ],
  ...over,
});
const base = (a: unknown) => ({
  'GET /api/auth/me': () => json(200, { data: user }),
  'GET /api/me/today': () => json(200, { data: { date: '2027-01-06', tasks: [], habits: [] } }),
  'GET /api/trackers/t1/tasks': () =>
    json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
  'GET /api/trackers/t1/analytics': () => json(200, { data: a }),
  'GET /api/trackers/t1': () =>
    json(200, {
      data: {
        tracker,
        sections: [],
        milestones: [],
        habits: [],
        metrics: [],
        plannedThrough: null,
        nextBatch: null,
        source: 'manual',
      },
    }),
});

describe('tracker analytics', () => {
  it('shows recorded data with legends, tables and tooltips; nothing invented', async () => {
    const fetchMock = mockApi(base(analytics()));
    const router = renderAt('/app/trackers/t1/analytics');
    const summary = await screen.findByRole('region', { name: 'Summary' });
    expect(within(summary).getByText('Done by the due date').nextSibling).toHaveTextContent('50%');
    expect(within(summary).getByText('Time invested').nextSibling).toHaveTextContent('1 h 30 min');
    expect(within(summary).getByText('Active days').nextSibling).toHaveTextContent('2 of 3');

    const progress = screen.getByRole('region', { name: 'Progress over time' });
    expect(
      within(progress).getByText(/Recorded since 5 Jan; earlier days have no history/),
    ).toBeInTheDocument();
    expect(
      within(within(progress).getByRole('list', { name: 'Legend' })).getAllByRole('listitem'),
    ).toHaveLength(2);

    // Keyboard tooltip on the line chart.
    const chart = within(progress).getByRole('img', { name: /Progress over time/ });
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    const tip = within(progress).getByRole('status');
    expect(tip).toHaveTextContent('5 Jan');
    expect(tip).toHaveTextContent('25%');
    expect(tip).toHaveTextContent('5%');

    // Table view: the day before the first record shows "—", not 0.
    fireEvent.click(within(progress).getByRole('button', { name: 'Show table' }));
    const rows = within(progress).getAllByRole('row');
    expect(rows[1]).toHaveTextContent(/4 Jan\s*—\s*0%/);
    expect(rows[3]).toHaveTextContent(/6 Jan\s*50%\s*10%/);

    // Milestones: late completion said plainly; the habit heatmap has a legend.
    expect(screen.getByText('Done 6 Jan, after the due date')).toBeInTheDocument();
    const habit = screen.getByRole('region', { name: 'Type: last 26 weeks' });
    expect(
      within(habit).getByText(/Streak 1 day · best 2 · 50% of due check-ins done/),
    ).toBeInTheDocument();
    expect(
      within(within(habit).getByRole('list', { name: 'Legend' })).getByText('Missed'),
    ).toBeInTheDocument();

    // Changing the range asks the server again and switches to weekly bars.
    fireEvent.click(screen.getByRole('radio', { name: '90 days' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('range=90d'))).toBe(true),
    );
    expect(router.state.location.search).toBe('?range=90d');
    expect(await screen.findByRole('region', { name: 'Weekly activity' })).toBeInTheDocument();
  });

  it('honest empty states when nothing is recorded', async () => {
    mockApi(
      base(
        analytics({
          summary: {
            tasksCompleted: 0,
            tasksCompletedTotal: 0,
            onTimeRate: null,
            taskMinutes: 0,
            loggedMinutes: 0,
            checkInsDone: 0,
            activeDays: 0,
          },
          progress: {
            points: days.map((date) => ({ date, percent: null, expected: null })),
            firstRecorded: null,
          },
          activity: {
            days: days.map((date) => ({ date, tasks: 0, checkIns: 0, logs: 0 })),
            weeks: [],
          },
          time: {
            days: days.map((date) => ({ date, taskMinutes: 0, loggedMinutes: 0 })),
            weeks: [],
            estimates: { tasks: 0, estimated: 0, actual: 0 },
          },
          milestones: [],
          habits: [],
        }),
      ),
    );
    renderAt('/app/trackers/t1/analytics');
    expect(await screen.findByText('No progress recorded yet')).toBeInTheDocument();
    expect(screen.getByText('No activity in this period')).toBeInTheDocument();
    expect(screen.getByText('No time recorded in this period')).toBeInTheDocument();
    // No empty charts drawn (the tracker's line diagram in the header is not a chart).
    expect(
      screen.queryAllByRole('img').filter((el) => !el.closest('[data-testid="tracker-progress"]')),
    ).toEqual([]);
    expect(screen.getByText('No dated tasks completed yet')).toBeInTheDocument();
  });
});

describe('workspace analytics', () => {
  it('summarises across trackers with links to each', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/me/analytics': () =>
        json(200, {
          data: {
            range: { key: '30d', from: '2026-12-08', to: '2027-01-06', today: '2027-01-06' },
            summary: {
              tasksCompleted: 3,
              checkInsDone: 4,
              taskMinutes: 75,
              loggedMinutes: 40,
              activeDays: 5,
            },
            activity: { days: [{ date: '2027-01-06', tasks: 3, checkIns: 4, logs: 0 }], weeks: [] },
            trackers: [
              {
                id: 't1',
                title: 'Learn Linux',
                category: 'learning',
                percent: 50,
                expectedPercent: 30,
                isEmpty: false,
                tasksCompleted: 3,
                taskMinutes: 75,
                loggedMinutes: 40,
              },
              {
                id: 't2',
                title: 'Read daily',
                category: 'habit',
                percent: 0,
                expectedPercent: null,
                isEmpty: true,
                tasksCompleted: 0,
                taskMinutes: 0,
                loggedMinutes: 0,
              },
            ],
          },
        }),
    });
    renderAt('/app/analytics');
    const by = await screen.findByRole('region', { name: 'By tracker' });
    expect(within(by).getByRole('link', { name: 'Learn Linux' })).toHaveAttribute(
      'href',
      '/app/trackers/t1/analytics',
    );
    expect(
      within(by).getByText(/50% · expected 30% · 3 done · 1 h 15 min on tasks · 40 min logged/),
    ).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(within(summary).getByText('Time on tasks').nextSibling).toHaveTextContent('1 h 15 min');
    expect(within(summary).getByText('Logged as minutes').nextSibling).toHaveTextContent('40 min');
    expect(within(by).getByText(/Nothing to measure yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page');
  });
});
