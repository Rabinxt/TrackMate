import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const progress = (percent: number, completed: number, eligible: number) => ({
  percent,
  completed,
  eligible,
  isEmpty: eligible === 0,
  expectedPercent: 25,
});

const tracker = (role: 'owner' | 'viewer', p = progress(0, 0, 2)) => ({
  id: 't1',
  title: 'Learn Linux',
  description: '',
  goal: 'Comfortable on the CLI',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: '2027-02-28',
  progressConfig: { model: 'tasks', skipped: 'incomplete', metricKey: null },
  progress: p,
  role,
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
});

const milestone = {
  id: 'm1',
  trackerId: 't1',
  sectionId: null,
  title: 'Week 1: Shell',
  description: '',
  dueDate: '2027-01-10',
  weight: 1,
  order: 0,
  completionCriteria: '',
  manuallyCompletedAt: null,
  progress: {
    percent: 0,
    completed: 0,
    eligible: 2,
    capped: false,
    fullyPlanned: true,
    status: 'not_started',
  },
};

const task = (id: string, title: string, status = 'not_started') => ({
  id,
  trackerId: 't1',
  milestoneId: 'm1',
  sectionId: null,
  title,
  description: '',
  completionCriteria: '',
  status,
  priority: 'medium',
  dueDate: null,
  estimatedMinutes: null,
  actualMinutes: null,
  weight: 1,
  order: 0,
  dependencies: [],
  resources: [],
  tags: [],
  completedAt: status === 'completed' ? '2027-01-06T10:00:00.000Z' : null,
  completedOn: status === 'completed' ? '2027-01-06' : null,
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
});

describe('TrackerPage', () => {
  it('shows progress, milestones and tasks; completing a task updates progress from the server', async () => {
    let completed = false;
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/ai/task-batch': () => json(200, { data: null }),
      'GET /api/trackers/t1/tasks': () =>
        json(200, {
          data: [
            task('a', 'Install a distro', completed ? 'completed' : 'not_started'),
            task('b', 'Learn cd and ls'),
          ],
          page: { nextCursor: null, limit: 500 },
        }),
      'GET /api/trackers/t1': () =>
        json(200, {
          data: {
            tracker: tracker('owner', completed ? progress(50, 1, 2) : progress(0, 0, 2)),
            sections: [],
            habits: [],
            metrics: [],
            plannedThrough: null,
            source: 'manual',
            milestones: [milestone],
          },
        }),
      'POST /api/tasks/a/complete': () => {
        completed = true;
        return json(200, {
          data: { task: task('a', 'Install a distro', 'completed'), progress: progress(50, 1, 2) },
        });
      },
    });
    renderAt('/app/trackers/t1/tasks');
    expect(await screen.findByRole('heading', { name: 'Learn Linux' })).toBeInTheDocument();
    const summary = screen.getByTestId('tracker-progress');
    expect(within(summary).getByText('0% complete')).toBeInTheDocument();
    expect(within(summary).getByText(/expected by today 25%/)).toBeInTheDocument();
    expect(
      await screen.findByRole('region', { name: 'Milestone Week 1: Shell' }),
    ).toBeInTheDocument();
    // Show completed tasks too, so the completed one stays in the list.
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Complete Install a distro' }));
    await waitFor(() => expect(within(summary).getByText('50% complete')).toBeInTheDocument());
    expect(await screen.findByRole('checkbox', { name: 'Reopen Install a distro' })).toBeChecked();
  });

  it('is read-only for viewers', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/ai/task-batch': () => json(200, { data: null }),
      'GET /api/trackers/t1/tasks': () =>
        json(200, {
          data: [task('a', 'Install a distro')],
          page: { nextCursor: null, limit: 500 },
        }),
      'GET /api/trackers/t1': () =>
        json(200, {
          data: {
            tracker: tracker('viewer'),
            sections: [],
            habits: [],
            metrics: [],
            plannedThrough: null,
            source: 'manual',
            milestones: [milestone],
          },
        }),
    });
    renderAt('/app/trackers/t1/tasks');
    expect(
      await screen.findByRole('checkbox', { name: 'Complete Install a distro' }),
    ).toBeDisabled();
    const tabs = screen.getByRole('navigation', { name: 'Tracker sections' });
    expect(within(tabs).queryByRole('link', { name: 'Settings' })).toBeNull();
    expect(screen.queryByLabelText('New task')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('shows "Tracker not found" for a 404', async () => {
    mockApi({
      'GET /api/auth/me': () => json(200, { data: user }),
      'GET /api/trackers/t1/notes': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/trackers/t1/activity': () =>
        json(200, { data: [], page: { nextCursor: null, limit: 30 } }),
      'GET /api/trackers/t1/ai/task-batch': () => json(200, { data: null }),
      'GET /api/trackers/zz/tasks': () =>
        json(404, { error: { code: 'NOT_FOUND', message: 'Tracker not found.' } }),
      'GET /api/trackers/zz': () =>
        json(404, { error: { code: 'NOT_FOUND', message: 'Tracker not found.' } }),
    });
    renderAt('/app/trackers/zz');
    expect(await screen.findByRole('heading', { name: 'Tracker not found' })).toBeInTheDocument();
  });
});
