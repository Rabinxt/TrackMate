import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt, user } from './utils';

const signedOut = () =>
  json(401, { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } });

async function fill(label: RegExp, value: string) {
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
}

describe('auth pages', () => {
  it('redirects protected pages to /login when signed out', async () => {
    mockApi({ 'GET /api/auth/me': signedOut });
    const router = renderAt('/app');
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('validates with the shared schema before calling the API', async () => {
    const fetchMock = mockApi({ 'GET /api/auth/me': signedOut });
    renderAt('/login');
    fireEvent.click(await screen.findByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/auth/login'))).toBe(false);
  });

  it('shows the generic server error on bad credentials', async () => {
    mockApi({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/login': () =>
        json(401, {
          error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect.' },
        }),
    });
    renderAt('/login');
    await fill(/email/i, 'ada@example.com');
    await fill(/password/i, 'wrong-password');
    fireEvent.click(await screen.findByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
  });

  it('logs in and lands on the app', async () => {
    mockApi({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/login': () => json(200, { data: user }),
      'GET /api/trackers': () => json(200, { data: [], page: { nextCursor: null, limit: 100 } }),
      'GET /api/me/today': () => json(200, { data: { date: '2027-01-07', tasks: [], habits: [] } }),
      'GET /api/ai/proposals': () => json(200, { data: [] }),
    });
    const router = renderAt('/login');
    await fill(/email/i, 'ada@example.com');
    await fill(/password/i, 'correct horse battery');
    fireEvent.click(await screen.findByRole('button', { name: 'Log in' }));
    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Ada$/ }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/app');
    expect(await screen.findByText('Your first line starts here')).toBeInTheDocument();
  });

  it('shows server field errors on register (e.g. email taken) and sends the browser timezone', async () => {
    const fetchMock = mockApi({
      'GET /api/auth/me': signedOut,
      'POST /api/auth/register': () =>
        json(409, {
          error: {
            code: 'EMAIL_TAKEN',
            message: 'An account with this email already exists.',
            fieldErrors: { email: ['Already registered'] },
          },
        }),
    });
    renderAt('/register');
    await fill(/^name/i, 'Ada');
    await fill(/username/i, 'ada');
    await fill(/email/i, 'ada@example.com');
    await fill(/password/i, 'correct horse battery');
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Already registered')).toBeInTheDocument();
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url).includes('/auth/register'));
      expect(JSON.parse(String(call![1]!.body)).timezone).toBe(
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
    });
  });
});
