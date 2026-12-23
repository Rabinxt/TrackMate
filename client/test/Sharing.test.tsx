import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const tracker = (role: string) => ({
  id: 't1',
  title: 'Team plan',
  description: '',
  goal: '',
  category: 'learning',
  status: 'active',
  startDate: '2027-01-04',
  targetDate: null,
  progressConfig: { model: 'tasks', skipped: 'incomplete', metricKey: null },
  progress: { percent: 0, completed: 0, eligible: 0, isEmpty: true, expectedPercent: null },
  role,
  ownerId: 'u1',
  createdAt: '2027-01-04T00:00:00.000Z',
  updatedAt: '2027-01-04T00:00:00.000Z',
});
const members = [
  {
    userId: 'u1',
    name: 'Ada',
    username: 'ada',
    role: 'owner',
    joinedAt: '2027-01-04T00:00:00.000Z',
    isMe: true,
  },
  {
    userId: 'u2',
    name: 'Bo',
    username: 'bo',
    role: 'editor',
    joinedAt: '2027-01-05T00:00:00.000Z',
    isMe: false,
  },
];
const invitation = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  trackerId: 't1',
  trackerTitle: 'Team plan',
  role: 'viewer',
  kind: 'username',
  invitee: { id: 'u3', name: 'Cy', username: 'cy' },
  invitedBy: { id: 'u1', name: 'Ada', username: 'ada' },
  status: 'pending',
  expiresAt: '2027-01-11T00:00:00.000Z',
  createdAt: '2027-01-04T00:00:00.000Z',
  ...over,
});
const base = (role: string) => ({
  'GET /api/auth/me': () => json(200, { data: user }),
  'GET /api/me/today': () => json(200, { data: { date: '2027-01-06', tasks: [], habits: [] } }),
  'GET /api/trackers/t1/tasks': () =>
    json(200, { data: [], page: { nextCursor: null, limit: 500 } }),
  'GET /api/trackers/t1/members': () => json(200, { data: members }),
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

describe('members panel (owner)', () => {
  it('invites by username and by link, changes a role and removes a member after confirming', async () => {
    let invites = [invitation()];
    let removed = false;
    const fetchMock = mockApi({
      ...base('owner'),
      'GET /api/trackers/t1/members': () =>
        json(200, { data: removed ? members.slice(0, 1) : members }),
      'GET /api/trackers/t1/invitations': () => json(200, { data: invites }),
      'POST /api/trackers/t1/invitations': (_u, init) => {
        const body = JSON.parse(String(init.body)) as { username?: string };
        return body.username
          ? json(201, {
              data: {
                invitation: invitation({
                  id: 'i2',
                  invitee: { id: 'u4', name: 'Di', username: body.username },
                }),
                url: null,
              },
            })
          : json(201, {
              data: {
                invitation: invitation({ id: 'i3', kind: 'link', invitee: null }),
                url: `http://localhost:5173/invite/${'a'.repeat(43)}`,
              },
            });
      },
      'PATCH /api/trackers/t1/members/u2': () => json(200, { data: members }),
      'DELETE /api/trackers/t1/members/u2': () => {
        removed = true; // the refetched list no longer has Bo, so his row unmounts
        return json(204);
      },
      'DELETE /api/invitations/i1': () => {
        invites = [];
        return json(204);
      },
    });
    renderAt('/app/trackers/t1/members');
    const list = await screen.findByRole('region', { name: 'Members' });
    expect(await within(list).findByText('Ada')).toBeInTheDocument();
    expect(within(list).getByText('(you)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('By username'), { target: { value: '@Di_Name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText('Invitation sent to @di_name')).toBeInTheDocument();
    const byName = fetchMock.mock.calls.find(
      ([u, i]) => i?.method === 'POST' && String(u).endsWith('/invitations'),
    )!;
    expect(JSON.parse(String(byName[1]!.body))).toEqual({ role: 'editor', username: 'di_name' });

    fireEvent.change(screen.getByLabelText('They can'), { target: { value: 'viewer' } });
    fireEvent.click(screen.getByRole('button', { name: /single-use link/i }));
    expect(await screen.findByLabelText(/Share this link/)).toHaveValue(
      `http://localhost:5173/invite/${'a'.repeat(43)}`,
    );

    fireEvent.change(within(list).getByLabelText('Role of Bo'), { target: { value: 'viewer' } });
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PATCH')).toBe(true),
    );
    const patch = fetchMock.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ role: 'viewer' });

    // Member buttons stay disabled while the role change is in flight.
    const removeBo = within(list).getByRole('button', { name: 'Remove Bo' });
    await waitFor(() => expect(removeBo).toBeEnabled());
    fireEvent.click(removeBo);
    const dialog = await screen.findByRole('dialog', { name: 'Remove Bo?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Bo was removed')).toBeInTheDocument();

    const open = await screen.findByRole('region', { name: 'Open invitations' });
    fireEvent.click(within(open).getByRole('button', { name: 'Revoke' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Revoke this invitation?' })).getByRole(
        'button',
        { name: 'Revoke' },
      ),
    );
    expect(await screen.findByText('Invitation revoked')).toBeInTheDocument();
  });

  it('editors see the members and can leave, but cannot invite or change roles', async () => {
    const fetchMock = mockApi({
      ...base('editor'),
      'POST /api/trackers/t1/leave': () => json(204),
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/me/invitations': () => json(200, { data: [] }),
    });
    const router = renderAt('/app/trackers/t1/members');
    const list = await screen.findByRole('region', { name: 'Members' });
    expect(within(list).queryByLabelText(/Role of/)).toBeNull();
    expect(screen.queryByLabelText('By username')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Leave tracker' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Leave "Team plan"?' })).getByRole(
        'button',
        { name: 'Leave' },
      ),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/shared'));
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/leave'))).toBe(true);
  });
});

describe('invitation link page', () => {
  const token = 'b'.repeat(43);
  const preview = {
    trackerTitle: 'Team plan',
    invitedBy: 'Ada',
    role: 'editor',
    status: 'pending',
    expiresAt: '2027-01-11T00:00:00.000Z',
    alreadyMember: false,
  };

  it('signed out: shows who invited you and offers log in / sign up that come back here', async () => {
    mockApi({
      'GET /api/auth/me': () =>
        json(401, { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }),
      [`GET /api/invitations/by-token/${token}`]: () => json(200, { data: preview }),
    });
    renderAt(`/invite/${token}`);
    expect(await screen.findByRole('heading', { name: 'Team plan' })).toBeInTheDocument();
    expect(screen.getByText('Ada invited you to')).toBeInTheDocument();
    expect(screen.getByText(/edit it with them/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Log in to accept' }));
    expect(await screen.findByRole('button', { name: /log in/i })).toBeInTheDocument();
  });

  it('signed in: accept joins the tracker; expired links say so', async () => {
    const fetchMock = mockApi({
      ...base('editor'),
      [`GET /api/invitations/by-token/${token}`]: () => json(200, { data: preview }),
      [`POST /api/invitations/by-token/${token}/accept`]: () =>
        json(200, { data: { trackerId: 't1' } }),
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
    });
    const router = renderAt(`/invite/${token}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Accept invitation' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/trackers/t1'));
    expect(
      fetchMock.mock.calls.some(([u, i]) => i?.method === 'POST' && String(u).endsWith('/accept')),
    ).toBe(true);
  });

  it('an expired link explains itself and offers no accept button', async () => {
    mockApi({
      ...base('editor'),
      [`GET /api/invitations/by-token/${token}`]: () =>
        json(200, { data: { ...preview, status: 'expired' } }),
    });
    renderAt(`/invite/${token}`);
    expect(
      await screen.findByText('This invitation has expired. Ask for a new one.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).toBeNull();
  });
});

describe('shared with me', () => {
  it('lists invitations to accept or decline, and shared trackers', async () => {
    const fetchMock = mockApi({
      ...base('viewer'),
      'GET /api/me/invitations': () => json(200, { data: [invitation()] }),
      'GET /api/trackers': () =>
        json(200, { data: [tracker('viewer')], page: { nextCursor: null, limit: 100 } }),
      'POST /api/invitations/i1/decline': () => json(200, { data: { trackerId: 't1' } }),
    });
    renderAt('/app/shared');
    const inbox = await screen.findByRole('region', { name: 'Invitations' });
    expect(within(inbox).getByText(/invited you to/)).toHaveTextContent(
      'Ada invited you to Team plan as a viewer',
    );
    const shared = await screen.findByRole('region', { name: 'Shared trackers' });
    expect(await within(shared).findByRole('link', { name: /Team plan/ })).toHaveAttribute(
      'href',
      '/app/trackers/t1',
    );
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('scope=shared'))).toBe(true);
    fireEvent.click(within(inbox).getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Invitation declined')).toBeInTheDocument();
  });
});
