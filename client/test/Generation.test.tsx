import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const brief = {
  goal: 'Learn cybersecurity',
  category: 'learning',
  currentLevel: 'none',
  targetOutcome: 'Junior analyst',
  minutesPerDay: 60,
  studyDays: [1, 2, 3, 4, 5, 6, 7],
  durationWeeks: 4,
  focusTopics: [],
  constraints: [],
  numericTarget: null,
  trackingNeeds: [],
  needsDailyTasks: true,
  milestoneCadence: 'unspecified',
};

const draft = {
  title: 'Cybersecurity basics',
  description: 'Four weeks',
  category: 'learning',
  goal: 'Learn cybersecurity',
  startDate: '2027-01-04',
  targetDate: '2027-01-31',
  progressModel: 'milestones',
  progressMetricKey: null,
  modules: { plan: true, habits: false, metrics: false },
  sections: [{ ref: 's1', title: 'Foundations', description: '' }],
  milestones: [
    {
      ref: 'm1',
      sectionRef: 's1',
      title: 'Networking',
      description: '',
      dueDate: '2027-01-17',
      weight: 1,
      completionCriteria: 'OSI',
      plannedTopics: ['OSI'],
    },
  ],
  tasks: [
    {
      ref: 't1',
      milestoneRef: 'm1',
      title: 'Study the OSI model',
      description: '',
      dueDate: '2027-01-04',
      estimatedMinutes: 60,
      priority: 'high',
      completionCriteria: '',
      dependsOn: [],
      resources: [],
    },
  ],
  habits: [],
  metrics: [],
  generatedThrough: '2027-01-17',
  batchWeeks: 2,
  recommendations: [],
  potentialDifficulties: [],
};

const proposal = (over: Record<string, unknown>) => ({
  id: 'p1',
  status: 'draft',
  revision: 0,
  prompt: 'I want to learn cybersecurity.',
  questions: [],
  brief,
  draft: null,
  needsTasks: false,
  warnings: [],
  expiresAt: '2027-01-11T00:00:00.000Z',
  appliedTrackerId: null,
  ...over,
});

const tracker = {
  id: 't9',
  title: 'Cybersecurity basics',
  description: '',
  goal: '',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: '2027-01-31',
  progressConfig: { model: 'milestones', skipped: 'incomplete', metricKey: null },
  progress: { percent: 0, completed: 0, eligible: 1, isEmpty: false, expectedPercent: 0 },
  role: 'owner',
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
};

describe('AI generation flow', () => {
  it('prompt → question → outline → tasks → preview → save → tracker', async () => {
    const calls: string[] = [];
    let intakeCount = 0;
    let polls = 0;
    const running = (step: 'outline' | 'tasks') => ({
      state: 'running',
      step,
      startedAt: new Date().toISOString(),
      error: null,
    });
    const fetchMock = mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t9/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t9/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t9/ai/task-batch': () => json(200, { data: null }),
      'POST /api/ai/intake': () => {
        intakeCount += 1;
        calls.push('intake');
        return intakeCount === 1
          ? json(200, {
              data: proposal({
                status: 'clarifying',
                questions: [
                  {
                    id: 'q1',
                    text: 'How much time per day?',
                    suggestions: ['30 minutes', '1 hour'],
                  },
                ],
              }),
            })
          : json(200, { data: proposal({ status: 'draft' }) });
      },
      // The outline and first tasks run on the server; the draft page polls for progress.
      'POST /api/ai/proposals/p1/generate': () => {
        calls.push('generate');
        return json(202, { data: proposal({ status: 'draft', generation: running('outline') }) });
      },
      'GET /api/ai/proposals/p1': () => {
        polls += 1;
        return polls === 1
          ? json(200, {
              data: proposal({
                draft: { ...draft, tasks: [], generatedThrough: null },
                needsTasks: true,
                revision: 1,
                generation: running('tasks'),
              }),
            })
          : json(200, {
              data: proposal({
                status: 'ready',
                draft,
                revision: 2,
                generation: { state: 'done', step: null, startedAt: null, error: null },
              }),
            });
      },
      'POST /api/trackers/from-proposal': () => json(201, { data: tracker }),
      'GET /api/trackers/t9/tasks': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
      'GET /api/trackers/t9': () =>
        json(200, {
          data: {
            tracker,
            sections: [],
            milestones: [],
            habits: [],
            metrics: [],
            plannedThrough: '2027-01-17',
            nextBatch: { status: 'available', opensOn: null },
            source: 'ai',
          },
        }),
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
    });

    const router = renderAt('/app/new');
    fireEvent.change(await screen.findByLabelText('Your goal'), {
      target: { value: 'I want to learn cybersecurity.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /generate plan/i }));

    expect(await screen.findByText('How much time per day?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1 hour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // Step progress while the server works; the page can be left at any time.
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/new/p1'));
    const steps = await screen.findByRole('list', { name: 'Generation progress' });
    await waitFor(
      () =>
        expect(within(steps).getByText('Planning first tasks').closest('li')).toHaveAttribute(
          'data-state',
          'active',
        ),
      { timeout: 4000 },
    );
    expect(within(steps).getByText('Building milestones').closest('li')).toHaveAttribute(
      'data-state',
      'done',
    );
    expect(screen.getByText(/You can leave this page/)).toBeInTheDocument();

    expect(
      await screen.findByText('Preview · not saved yet', undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(calls).toEqual(['intake', 'intake', 'generate']);
    expect(screen.getByTestId('draft-summary')).toHaveTextContent(
      '1 milestones · 1 tasks · tasks planned through 2027-01-17',
    );

    const answerCall = fetchMock.mock.calls.filter(([u]) => String(u).includes('/ai/intake'))[1]!;
    expect(JSON.parse(String(answerCall[1]!.body))).toMatchObject({
      proposalId: 'p1',
      answers: [{ questionId: 'q1', answer: '1 hour' }],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save tracker' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/trackers/t9'));
    const saveCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/from-proposal'))!;
    expect(JSON.parse(String(saveCall[1]!.body))).toMatchObject({
      proposalId: 'p1',
      revision: 2,
      draft: { title: 'Cybersecurity basics' },
    });
    // Check inside the tracker page's own panel: the draft page also says "tasks planned
    // through" and can still be on screen for a moment during navigation.
    const plan = await screen.findByRole('region', { name: 'Plan next weeks' }, { timeout: 5000 });
    expect(within(plan).getByText('Tasks planned through Sun, 17 Jan')).toBeInTheDocument();
  });

  it('blocks saving while the draft is invalid', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t9/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t9/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t9/ai/task-batch': () => json(200, { data: null }),
      'GET /api/ai/proposals/p1': () =>
        json(200, {
          data: proposal({
            status: 'ready',
            draft: { ...draft, tasks: [{ ...draft.tasks[0], dueDate: '2026-12-01' }] },
            revision: 2,
          }),
        }),
    });
    renderAt('/app/new/p1');
    expect(await screen.findByText(/Fix these before saving/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save tracker' })).toBeDisabled();
  });

  it('offers manual creation when the AI is unavailable', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t9/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t9/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t9/ai/task-batch': () => json(200, { data: null }),
      'POST /api/ai/intake': () =>
        json(503, {
          error: {
            code: 'AI_UNAVAILABLE',
            message: 'The AI is busy right now. Please try again in a moment.',
          },
        }),
    });
    renderAt('/app/new');
    fireEvent.change(await screen.findByLabelText('Your goal'), {
      target: { value: 'Learn Linux in a month' },
    });
    fireEvent.click(screen.getByRole('button', { name: /generate plan/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI is busy right now');
    expect(screen.getByRole('link', { name: /create the tracker manually/i })).toHaveAttribute(
      'href',
      '/app/trackers?create=manual',
    );
  });
});
