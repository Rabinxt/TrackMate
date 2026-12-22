import { UserSchema, type LoginInput, type RegisterInput } from '@trackmate/shared';
import { z } from 'zod';
import { apiRequest } from './client';

export const authApi = {
  me: () => apiRequest('/auth/me', UserSchema),
  login: (body: LoginInput) => apiRequest('/auth/login', UserSchema, { method: 'POST', body }),
  register: (body: RegisterInput) =>
    apiRequest('/auth/register', UserSchema, { method: 'POST', body }),
  logout: () => apiRequest('/auth/logout', z.undefined(), { method: 'POST' }),
};
