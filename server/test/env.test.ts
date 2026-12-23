import { describe, expect, it } from 'vitest';
import { EnvError, parseEnv } from '../src/config/env.js';

const base = { MONGODB_URI: 'mongodb://localhost:27017/trackmate' };

function issuesOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (err) {
    if (err instanceof EnvError) return err.issues;
    throw err;
  }
  throw new Error('expected EnvError');
}

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      PORT: 5000,
      APP_ORIGIN: 'http://localhost:5173',
      AI_PROVIDER: 'fake',
      SERVE_CLIENT: false,
      SESSION_TTL_DAYS: 30,
    });
  });

  it('requires MONGODB_URI and rejects non-mongo URIs', () => {
    expect(issuesOf(() => parseEnv({})).join()).toContain('MONGODB_URI');
    expect(issuesOf(() => parseEnv({ MONGODB_URI: 'postgres://x' })).join()).toContain(
      'must start with mongodb',
    );
  });

  it('treats empty strings as unset', () => {
    expect(issuesOf(() => parseEnv({ MONGODB_URI: '' })).join()).toContain('MONGODB_URI');
    expect(parseEnv({ ...base, GEMINI_API_KEY: '' }).GEMINI_API_KEY).toBeUndefined();
  });

  it('requires a Gemini key and model when AI_PROVIDER=gemini', () => {
    const issues = issuesOf(() => parseEnv({ ...base, AI_PROVIDER: 'gemini' }));
    expect(issues.some((i) => i.startsWith('GEMINI_API_KEY'))).toBe(true);
    expect(issues.some((i) => i.startsWith('GEMINI_MODEL'))).toBe(true);
    expect(
      parseEnv({ ...base, AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' })
        .AI_PROVIDER,
    ).toBe('gemini');
  });

  it('requires APP_ORIGIN in production, accepts CLIENT_URL as an alias, serves the client', () => {
    expect(issuesOf(() => parseEnv({ ...base, NODE_ENV: 'production' })).join()).toContain(
      'APP_ORIGIN',
    );
    const prod = { ...base, NODE_ENV: 'production', MAIL_TRANSPORT: 'disabled' };
    const env = parseEnv({ ...prod, CLIENT_URL: 'https://app.example' });
    expect(env.APP_ORIGIN).toBe('https://app.example');
    expect(env.SERVE_CLIENT).toBe(true);
  });

  it('SMTP needs host, user, password and a sender; port defaults to 587', () => {
    const smtp = { ...base, MAIL_TRANSPORT: 'smtp' };
    const issues = issuesOf(() => parseEnv(smtp)).join();
    for (const k of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'])
      expect(issues).toContain(k);
    const env = parseEnv({
      ...smtp,
      SMTP_HOST: 'smtp.example.com',
      SMTP_USER: 'u',
      SMTP_PASS: 'p',
      MAIL_FROM: 'TrackMate <no-reply@example.com>',
    });
    expect(env.SMTP_PORT).toBe(587);
    expect(
      parseEnv({
        ...smtp,
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://app.example',
        SMTP_HOST: 'h',
        SMTP_USER: 'u',
        SMTP_PASS: 'p',
        MAIL_FROM: 'a@b.c',
      }).MAIL_TRANSPORT,
    ).toBe('smtp');
  });

  it('never allows console mail in production (it would log password-reset links)', () => {
    const prod = { ...base, NODE_ENV: 'production', APP_ORIGIN: 'https://app.example' };
    expect(issuesOf(() => parseEnv(prod)).join()).toContain('MAIL_TRANSPORT');
    expect(issuesOf(() => parseEnv({ ...prod, MAIL_TRANSPORT: 'console' })).join()).toContain(
      'development only',
    );
    expect(parseEnv({ ...prod, MAIL_TRANSPORT: 'disabled' }).MAIL_TRANSPORT).toBe('disabled');
    expect(parseEnv(base).MAIL_TRANSPORT).toBe('console'); // development default
  });

  it('validates numbers and enums', () => {
    expect(issuesOf(() => parseEnv({ ...base, PORT: 'abc' })).join()).toContain('PORT');
    expect(issuesOf(() => parseEnv({ ...base, AI_PROVIDER: 'openai' })).join()).toContain(
      'AI_PROVIDER',
    );
    expect(parseEnv({ ...base, PORT: '8080', SERVE_CLIENT: 'false' })).toMatchObject({
      PORT: 8080,
      SERVE_CLIENT: false,
    });
  });

  it('never includes secret values in error messages', () => {
    const issues = issuesOf(() =>
      parseEnv({ MONGODB_URI: 'nope-supersecret', GEMINI_API_KEY: 'AIzaSECRET', PORT: 'x' }),
    );
    expect(issues.join()).not.toContain('supersecret');
    expect(issues.join()).not.toContain('AIzaSECRET');
  });
});
