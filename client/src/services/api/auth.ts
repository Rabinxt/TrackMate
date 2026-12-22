import {
  UserSchema,
  type LoginInput,
  type RegisterInput,
  type UpdateMeInput,
} from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

export const authApi = {
  me: () => apiRequest('/auth/me', UserSchema),
  login: (body: LoginInput) => apiRequest('/auth/login', UserSchema, { method: 'POST', body }),
  register: (body: RegisterInput) =>
    apiRequest('/auth/register', UserSchema, { method: 'POST', body }),
  logout: () => apiRequest('/auth/logout', z.undefined(), { method: 'POST' }),
  logoutAll: () => apiRequest('/auth/logout-all', z.undefined(), { method: 'POST' }),
  updateMe: (body: UpdateMeInput) => apiRequest('/users/me', UserSchema, { method: 'PATCH', body }),
  /** Always the same answer whether or not the account exists. */
  forgotPassword: (email: string) =>
    apiRequest('/auth/password/forgot', z.object({ message: z.string() }), {
      method: 'POST',
      body: { email },
    }),
  resetPassword: (body: { token: string; password: string }) =>
    apiRequest('/auth/password/reset', z.undefined(), { method: 'POST', body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    apiRequest('/users/me/password', z.object({ signedOut: z.number() }), { method: 'POST', body }),
};
