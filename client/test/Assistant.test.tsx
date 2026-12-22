import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const tracker = (role = 'owner') => ({
  id: 't1',
  title: 'Learn Linux',
  description: '',
  goal: '',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-01',
  targetDate: '2027-03-01',
  progressConfig: { model: 'tasks', skipped: 'incomplete', metricKey: null },
  progress: { percent: 0, completed: 0, eligible: 2, isEmpty: false, expectedPercent: 5 },
  role,
  ownerId: 'u1',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
});
const task = (id: string, title: string, dueDate: string) => ({
  id,
  trackerId: 't1',
  milestoneId: null,
  sectionId: null,
  title,
  description: '',
  completionCriteria: '',
  status: 'not_started',
  priority: 'medium',
  dueDate,
  estimatedMinutes: 60,
  actualMinutes: null,
  weight: 1,
  order: 0,
  dependencies: [],
  resources: [],
  tags: [],
  completedAt: null,
  completedOn: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
});
const page = (data: unknown[]) => () => json(200, { data, page: { nextCursor: null, limit: 30 } });
const base = (role = 'owner') => ({
  'GET /api/auth/me': () => json(200, { data: user }),
  'GET /api/me/today': () => json(200, { data: { date: '2027-01-06', tasks: [], habits: [] } }),
  'GET /api/trackers/t1/tasks': () =>
    json(200, {
      data: [task('a', 'Learn cd and ls', '2027-01-04'), task('b', 'Optional: vim', '2027-01-09')],
      page: { nextCursor: null, limit: 500 },
    }),
  'GET /api/trackers/t1/activity': page([]),
  'GET /api/notes': page([]),
  'GET /api/trackers/t1': () =>
    json(200, {
      data: {
        tracker: tracker(role),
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
const proposal = {
  id: 'mod1',
  trackerId: 't1',
  status: 'ready',
  preset: 'recover_missed',
  instruction: '',
  summary: 'Catch up this week.',
  warnings: [],
  expiresAt: '2027-01-13T00:00:00.000Z',
  operations: [
    {
      id: 'op1',
      op: 'create_milestone',
      removal: false,
      target: null,
      before: null,
      after: { title: 'Catch-up week', dueDate: '2027-01-13' },
      reason: 'Groups the catch-up work.',
      requires: [],
    },
    {
      id: 'op2',
      op: 'update_task',
      removal: false,
      target: { kind: 'task', id: 'a', title: 'Learn cd and ls' },
      before: { dueDate: '2027-01-04' },
      after: { dueDate: '2027-01-07' },
      reason: 'Moves overdue work to tomorrow.',
      requires: [],
    },
    {
      id: 'op3',
      op: 'create_task',
      removal: false,
      target: null,
      before: null,
      after: {
        title: 'Review week 1',
        dueDate: '2027-01-08',
        milestone: 'Catch-up week',
        estimatedMinutes: 30,
      },
      reason: 'A short review.',
      requires: ['op1'],
    },
    {
      id: 'op4',
      op: 'propose_remove_task',
      removal: true,
      target: { kind: 'task', id: 'b', title: 'Optional: vim' },
      before: { title: 'Optional: vim', dueDate: '2027-01-09' },
      after: {},
      reason: 'Optional while behind.',
      requires: [],
    },
  ],
};

describe('plan changes with a side-by-side review', () => {
  it('shows current vs proposed, never pre-selects removals, keeps dependencies, applies the selection', async () => {
    let applyStatus = 409;
    const fetchMock = mockApi({
      ...base(),
      'POST /api/trackers/t1/ai/modify': () => json(200, { data: proposal }),
      'POST /api/ai/modifications/mod1/apply': () =>
        applyStatus === 409
          ? json(409, { error: { code: 'PROPOSAL_STALE', message: 'The plan changed.' } })
          : json(200, { data: { applied: 2, created: 0, updated: 1, removed: 1 } }),
    });
    renderAt('/app/trackers/t1/assistant');
    fireEvent.click(await screen.findByRole('button', { name: /recover missed days/i }));
    const review = await screen.findByRole('region', { name: 'Proposed changes' });
    expect(within(review).getByText('Catch up this week.')).toBeInTheDocument();

    // Side by side: the update's current and proposed due dates.
    const updCard = within(review).getByText('Learn cd and ls').closest('li')!;
    expect(
      within(within(updCard).getByLabelText('Current')).getByText('2027-01-04'),
    ).toBeInTheDocument();
    expect(
      within(within(updCard).getByLabelText('Proposed')).getByText('2027-01-07'),
    ).toBeInTheDocument();
    const removeCard = within(review).getAllByText('Optional: vim')[0]!.closest('li')!;
    expect(within(removeCard).getByText('Removed from the plan')).toBeInTheDocument();

    const box = (title: string) =>
      within(within(review).getAllByText(title)[0]!.closest('li')!).getByRole('checkbox');
    expect(box('Optional: vim')).not.toBeChecked(); // removals never pre-selected
    expect(box('Learn cd and ls')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all changes' }));
    expect(box('Optional: vim')).not.toBeChecked(); // "select all" skips removals
    expect(within(review).getByText(/3 of 4 selected/)).toBeInTheDocument();

    // The new task needs its new milestone: unticking the milestone unticks the task, and back.
    fireEvent.click(box('Catch-up week'));
    expect(box('Review week 1')).not.toBeChecked();
    fireEvent.click(box('Review week 1'));
    expect(box('Catch-up week')).toBeChecked();

    // Apply: a stale plan is explained; then a successful apply with the removal ticked by hand.
    fireEvent.click(box('Optional: vim'));
    fireEvent.click(box('Catch-up week'));
    fireEvent.click(within(review).getByRole('button', { name: 'Apply 2 changes' }));
    expect(
      await within(review).findByText(/plan changed since these suggestions/),
    ).toBeInTheDocument();
    applyStatus = 200;
    fireEvent.click(within(review).getByRole('button', { name: 'Apply 2 changes' }));
    expect(await screen.findByText('Applied 2 changes')).toBeInTheDocument();
    const call = fetchMock.mock.calls.filter(([u]) => String(u).includes('/apply')).at(-1)!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({ acceptedOperationIds: ['op2', 'op4'] });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Proposed changes' })).toBeNull(),
    );
  });

  it('sends a custom instruction and the milestone-free scope', async () => {
    const fetchMock = mockApi({
      ...base(),
      'POST /api/trackers/t1/ai/modify': () => json(200, { data: { ...proposal, operations: [] } }),
      'POST /api/ai/modifications/mod1/reject': () => json(204),
    });
    renderAt('/app/trackers/t1/assistant');
    fireEvent.change(await screen.findByLabelText('Or describe the change'), {
      target: { value: 'I am away next weekend' },
    });
    fireEvent.click(screen.getByRole('button', { name: /suggest changes/i }));
    expect(await screen.findByText('The AI found nothing to change.')).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/ai/modify'))!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({
      preset: 'custom',
      instruction: 'I am away next weekend',
      includeNotes: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/reject'))).toBe(true),
    );
  });
});

describe('read-only assists', () => {
  it('weekly review answer can be saved as a note; notes are sent only when ticked', async () => {
    const fetchMock = mockApi({
      ...base(),
      'POST /api/trackers/t1/ai/assist': () =>
        json(200, {
          data: {
            kind: 'weekly_review',
            title: 'Your week',
            markdown: 'You did **well**.',
            items: ['Start earlier', 'Review on Friday'],
          },
        }),
      'POST /api/trackers/t1/notes': (_u, init) =>
        json(201, {
          data: {
            id: 'n1',
            trackerId: 't1',
            taskId: null,
            ...JSON.parse(String(init.body)),
            author: { id: 'u1', name: 'Ada' },
            mine: true,
            createdAt: '2027-01-06T00:00:00.000Z',
            updatedAt: '2027-01-06T00:00:00.000Z',
          },
        }),
    });
    renderAt('/app/trackers/t1/assistant');
    fireEvent.click(await screen.findByLabelText(/Include my notes/));
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    const answer = await screen.findByRole('region', { name: 'AI answer: Your week' });
    expect(within(answer).getByText('well').tagName).toBe('STRONG');
    expect(within(answer).getAllByRole('listitem')).toHaveLength(2);
    const ask = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/ai/assist'))!;
    expect(JSON.parse(String(ask[1]!.body))).toEqual({ kind: 'weekly_review', includeNotes: true });

    fireEvent.click(within(answer).getByRole('button', { name: 'Save as note' }));
    expect(await within(answer).findByRole('button', { name: 'Saved as a note' })).toBeDisabled();
    const note = fetchMock.mock.calls.find(
      ([u, i]) => i?.method === 'POST' && String(u).endsWith('/notes'),
    )!;
    expect(JSON.parse(String(note[1]!.body))).toEqual({
      title: 'Your week',
      content: 'You did **well**.\n\n- Start earlier\n- Review on Friday',
    });
  });

  it('viewers can ask but not change the plan or save notes', async () => {
    mockApi({
      ...base('viewer'),
      'POST /api/trackers/t1/ai/assist': () =>
        json(200, { data: { kind: 'next_steps', title: 'Next', markdown: 'Do cd.', items: [] } }),
    });
    renderAt('/app/trackers/t1/assistant');
    expect(await screen.findByText('Only editors can change this plan.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('What do you need?'), {
      target: { value: 'next_steps' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    const answer = await screen.findByRole('region', { name: 'AI answer: Next' });
    expect(within(answer).queryByRole('button', { name: 'Save as note' })).toBeNull();
  });

  it('the task drawer explains the task', async () => {
    const fetchMock = mockApi({
      ...base(),
      'GET /api/trackers': () =>
        json(200, { data: [tracker()], page: { nextCursor: null, limit: 100 } }),
      'POST /api/trackers/t1/ai/assist': () =>
        json(200, {
          data: {
            kind: 'explain_task',
            title: 'About cd and ls',
            markdown: 'Navigate folders.',
            items: ['Open a terminal'],
          },
        }),
    });
    renderAt('/app/trackers/t1/tasks/a');
    const drawer = await screen.findByRole('dialog', { name: 'Learn cd and ls' });
    fireEvent.click(within(drawer).getByRole('button', { name: 'Explain this task' }));
    expect(
      await within(drawer).findByRole('region', { name: 'AI answer: About cd and ls' }),
    ).toBeInTheDocument();
    const ask = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/ai/assist'))!;
    expect(JSON.parse(String(ask[1]!.body))).toEqual({ kind: 'explain_task', taskId: 'a' });
  });
});

describe('daily AI limit', () => {
  it('says when the next plan change is available, in the user timezone, and disables the buttons', async () => {
    mockApi({
      ...base(),
      'GET /api/me/ai-usage': () =>
        json(200, {
          data: {
            windowHours: 24,
            generations: { used: 10, limit: 10, resetsAt: '2027-01-06T03:40:00.000Z' },
            requests: { used: 20, limit: 60, resetsAt: null },
            provider: 'gemini',
          },
        }),
    });
    renderAt('/app/trackers/t1/assistant');
    // user.timezone is Australia/Sydney: 03:40 UTC = 2:40 pm on Wed 6 Jan.
    const notice = await screen.findByText(/AI plans and plan changes for the last 24 hours/);
    expect(notice).toHaveTextContent(/2:40\s?pm on Wed,? 6 Jan/i);
    expect(notice).toHaveTextContent('Australia/Sydney time');
    expect(screen.getByRole('button', { name: /recover missed days/i })).toBeDisabled();
    // Asking for help still works (requests are not at their limit).
    expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled();
  });
});
