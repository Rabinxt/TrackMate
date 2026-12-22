import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, mockApi, renderAt } from './utils';

const signedOut = {
  'GET /api/auth/me': () =>
    json(401, { error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }),
};
const token = 'r'.repeat(43);

describe('password reset', () => {
  it('login links to "Forgot password?", which sends the link and shows the neutral answer', async () => {
    const fetchMock = mockApi({
      ...signedOut,
      'POST /api/auth/password/forgot': () =>
        json(202, {
          data: { message: 'If an account uses that email, we sent a link to reset the password.' },
        }),
    });
    renderAt('/login');
    fireEvent.click(await screen.findByRole('link', { name: 'Forgot password?' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' Ada@Example.com ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If an account uses that email/)).toBeInTheDocument();
    expect(screen.getByText(/expires in 60 minutes/)).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/password/forgot'))!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({ email: 'ada@example.com' });
  });

  it('shows the server message when reset by email is not set up', async () => {
    mockApi({
      ...signedOut,
      'POST /api/auth/password/forgot': () =>
        json(503, {
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: "Password reset by email isn't set up on this server yet.",
          },
        }),
    });
    renderAt('/forgot-password');
    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'ada@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/isn't set up on this server yet/)).toBeInTheDocument();
  });

  it('reads the token from the #fragment, removes it from the address bar, sets the password, then asks to log in', async () => {
    const fetchMock = mockApi({
      ...signedOut,
      'POST /api/auth/password/reset': () => json(204),
    });
    const router = renderAt(`/reset-password#${token}`);
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    fireEvent.change(await screen.findByLabelText(/New password/), {
      target: { value: 'a brand new password' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a different one!!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByText("The passwords don't match")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/password/reset'))).toBe(false);

    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'a brand new password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(
      await screen.findByText('Your password was changed. Log in with the new one.'),
    ).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/password/reset'))!;
    expect(String(call[0])).not.toContain(token); // the token goes in the body only
    expect(JSON.parse(String(call[1]!.body))).toEqual({ token, password: 'a brand new password' });
  });

  it('an expired or used link says so and offers a new one', async () => {
    mockApi({
      ...signedOut,
      'POST /api/auth/password/reset': () =>
        json(400, {
          error: {
            code: 'RESET_TOKEN_INVALID',
            message: 'This reset link is invalid, already used or expired. Ask for a new one.',
          },
        }),
    });
    renderAt(`/reset-password#${token}`);
    for (const label of [/New password/, 'Confirm new password'])
      fireEvent.change(await screen.findByLabelText(label), {
        target: { value: 'a brand new password' },
      });
    fireEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByText(/already used or expired/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('a link without a token explains itself', async () => {
    mockApi(signedOut);
    renderAt('/reset-password');
    expect(await screen.findByText(/This reset link is incomplete/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set new password' })).toBeNull();
  });

  it('a link pasted into a tab already on the reset page still works', async () => {
    mockApi(signedOut);
    const router = renderAt('/reset-password');
    expect(await screen.findByText(/This reset link is incomplete/)).toBeInTheDocument();
    await act(() => router.navigate(`/reset-password#${token}`));
    expect(await screen.findByLabelText(/New password/)).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    expect(screen.getByRole('button', { name: 'Set new password' })).toBeInTheDocument();
  });
});
