import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const tracker = (
  model: string,
  progress = { percent: 0, completed: 0, eligible: 0, isEmpty: true, expectedPercent: 0 },
) => ({
  id: 't1',
  title: model === 'habit' ? 'Daily Reading Habit' : 'Save AUD 5,000',
  description: '',
  goal: '',
  category: model === 'habit' ? 'habit' : 'finance',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: '2027-04-04',
  progressConfig: {
    model,
    skipped: 'incomplete',
    metricKey: model === 'metric_target' ? 'amount_saved' : null,
  },
  progress,
  role: 'owner',
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
});

const readingMetric = {
  key: 'reading_minutes',
  label: 'Reading Time',
  kind: 'duration_minutes',
  unit: 'minutes',
  currency: null,
  aggregation: 'sum',
  target: null,
  current: null,
  progress: null,
};
const habit = {
  id: 'h1',
  title: 'Daily Reading',
  description: '',
  schedule: { type: 'daily', weekdays: [], timesPerWeek: null, intervalDays: null },
  metricKeys: ['reading_minutes'],
  target: { metricKey: 'reading_minutes', value: 30, period: 'day' as const },
  startDate: '2027-01-04',
  endDate: '2027-04-04',
};
const days = Array.from({ length: 84 }, (_, i) => ({
  date: `d${i}`,
  state: i === 83 ? 'pending' : 'future',
}));
const stats = (over: Record<string, unknown> = {}) => ({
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
  ...over,
});
const entry = (over: Record<string, unknown>) => ({
  id: 'e1',
  trackerId: 't1',
  kind: 'checkin',
  habitId: 'h1',
  taskId: null,
  date: '2027-01-04',
  status: 'done',
  values: [],
  note: '',
  userId: 'u1',
  recordedAt: '2027-01-04T00:00:00.000Z',
  ...over,
});

describe('habit check-ins on the tracker page', () => {
  it('checks in with the per-day target prefilled and shows the new streak', async () => {
    let checkedIn = false;
    const fetchMock = mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/tasks': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
      'GET /api/trackers/t1/entries': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 50 } }),
      'GET /api/trackers/t1': () =>
        json(200, {
          data: {
            tracker: tracker('habit'),
            sections: [],
            milestones: [],
            habits: [habit],
            metrics: [readingMetric],
            plannedThrough: null,
            source: 'ai',
          },
        }),
      'GET /api/habits/h1/stats': () =>
        json(200, {
          data: checkedIn
            ? stats({
                currentStreak: 1,
                longestStreak: 1,
                done: 1,
                completionRate: 1,
                todayStatus: 'done',
                todayCheckIn: entry({ values: [{ metric: 'reading_minutes', value: 30 }] }),
              })
            : stats(),
        }),
      'PUT /api/habits/h1/checkins/2027-01-04': () => {
        checkedIn = true;
        return json(200, { data: entry({ values: [{ metric: 'reading_minutes', value: 30 }] }) });
      },
    });
    renderAt('/app/trackers/t1');
    const card = await screen.findByRole(
      'region',
      { name: 'Habit Daily Reading' },
      { timeout: 5000 },
    );
    expect(within(card).getByText(/30 min per day/)).toBeInTheDocument();
    expect(await within(card).findByLabelText('Reading Time (min)')).toHaveValue(30);
    fireEvent.click(within(card).getByRole('button', { name: /^done$/i }));

    await waitFor(() =>
      expect(within(card).getByTestId('streak-h1')).toHaveTextContent('1 day streak'),
    );
    expect(within(card).getByText(/done ✓/)).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(String(put[1]!.body))).toEqual({
      status: 'done',
      values: [{ metric: 'reading_minutes', value: 30 }],
      note: '',
    });
    expect(within(card).getByRole('button', { name: /undo/i })).toBeInTheDocument();
  });

  it('read-only for viewers', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/tasks': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
      'GET /api/trackers/t1/entries': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 50 } }),
      'GET /api/trackers/t1': () =>
        json(200, {
          data: {
            tracker: { ...tracker('habit'), role: 'viewer' },
            sections: [],
            milestones: [],
            habits: [habit],
            metrics: [readingMetric],
            plannedThrough: null,
            source: 'ai',
          },
        }),
      'GET /api/habits/h1/stats': () => json(200, { data: stats({ currentStreak: 3 }) }),
    });
    renderAt('/app/trackers/t1');
    const card = await screen.findByRole(
      'region',
      { name: 'Habit Daily Reading' },
      { timeout: 5000 },
    );
    expect(await within(card).findByText(/3 days streak/)).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /^done$/i })).not.toBeInTheDocument();
  });
});

describe('metric logging (savings)', () => {
  it('logs a contribution and shows the total against the target', async () => {
    const saved = {
      key: 'amount_saved',
      label: 'Amount Saved',
      kind: 'currency',
      unit: null,
      currency: 'AUD',
      aggregation: 'sum',
      target: { value: 5000, direction: 'increase' },
    };
    let logged = false;
    const fetchMock = mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/tasks': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
      'GET /api/trackers/t1/entries': () =>
        json(200, {
          data: logged
            ? [
                entry({
                  id: 'e9',
                  kind: 'log',
                  habitId: null,
                  status: null,
                  values: [{ metric: 'amount_saved', value: 250.5 }],
                }),
              ]
            : [],
          page: { nextCursor: null, limit: 50 },
        }),
      'GET /api/trackers/t1': () =>
        json(200, {
          data: {
            tracker: tracker(
              'metric_target',
              logged
                ? { percent: 5, completed: 0, eligible: 0, isEmpty: false, expectedPercent: 0 }
                : undefined,
            ),
            sections: [],
            milestones: [],
            habits: [],
            metrics: [{ ...saved, current: logged ? 250.5 : null, progress: logged ? 5 : null }],
            plannedThrough: null,
            source: 'ai',
          },
        }),
      'POST /api/trackers/t1/entries': () => {
        logged = true;
        return json(201, {
          data: entry({
            id: 'e9',
            kind: 'log',
            habitId: null,
            status: null,
            values: [{ metric: 'amount_saved', value: 250.5 }],
          }),
        });
      },
    });
    renderAt('/app/trackers/t1');
    expect(await screen.findByText('Nothing logged yet')).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Amount Saved (AUD)'), {
      target: { value: '250.50' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Log' }));

    await waitFor(() =>
      expect(screen.getByTestId('tracker-progress')).toHaveTextContent('5% complete'),
    );
    expect(screen.getByTestId('metric-amount_saved')).toHaveTextContent(/250\.50.*of.*5,000/);
    const post = fetchMock.mock.calls.find(
      ([u, init]) => String(u).includes('/entries') && init?.method === 'POST',
    )!;
    expect(JSON.parse(String(post[1]!.body))).toMatchObject({
      values: [{ metric: 'amount_saved', value: 250.5 }],
    });
    expect(
      await screen.findByRole('button', { name: 'Delete entry from 2027-01-04' }),
    ).toBeInTheDocument();
  });
});

describe('habits in Today', () => {
  it('one click marks a habit done with its daily target', async () => {
    let done = false;
    const fetchMock = mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/me/today': () =>
        json(200, {
          data: {
            date: '2027-01-04',
            tasks: [],
            habits: [
              {
                habitId: 'h1',
                title: 'Daily Reading',
                tracker: { id: 't1', title: 'Reading' },
                status: done ? 'done' : 'pending',
                target: habit.target,
                currentStreak: done ? 1 : 0,
                unit: 'days',
              },
            ],
          },
        }),
      'PUT /api/habits/h1/checkins/2027-01-04': () => {
        done = true;
        return json(200, { data: entry({}) });
      },
    });
    renderAt('/app');
    fireEvent.click(await screen.findByRole('button', { name: 'Mark Daily Reading done' }));
    expect(await screen.findByText('Done ✓')).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(String(put[1]!.body)).values).toEqual([
      { metric: 'reading_minutes', value: 30 },
    ]);
  });
});

describe('shared habits (Phase 9)', () => {
  it('shows each participant’s progress on the habit card', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/notes': () => json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/me/today': () => json(200, { data: { date: '2027-01-04', tasks: [], habits: [] } }),
      'GET /api/trackers/t1/tasks': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
      'GET /api/trackers/t1/entries': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 50 } }),
      'GET /api/trackers/t1': () =>
        json(200, {
          data: {
            tracker: tracker('habit'),
            sections: [],
            milestones: [],
            habits: [habit],
            metrics: [readingMetric],
            plannedThrough: null,
            source: 'ai',
          },
        }),
      'GET /api/habits/h1/stats': () => json(200, { data: stats() }),
      'GET /api/habits/h1/members-progress': () =>
        json(200, {
          data: [
            {
              userId: 'u1',
              name: 'Ada',
              role: 'owner',
              isMe: true,
              done: 2,
              total: 10,
              percent: 20,
              unit: 'days',
              currentStreak: 2,
              completionRate: 1,
            },
            {
              userId: 'u2',
              name: 'Bo',
              role: 'editor',
              isMe: false,
              done: 1,
              total: 10,
              percent: 10,
              unit: 'days',
              currentStreak: 1,
              completionRate: 0.5,
            },
          ],
        }),
    });
    renderAt('/app/trackers/t1/habits');
    const group = await screen.findByRole('group', { name: 'Progress by member' });
    const rows = within(group).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/Ada\s*\(you\)\s*2\/10 · 20% · streak 2 days/);
    expect(rows[1]).toHaveTextContent(/Bo\s*1\/10 · 10% · streak 1 day/);
  });
});
