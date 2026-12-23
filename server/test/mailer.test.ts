/** Phase 11: the SMTP mailer (nodemailer's JSON transport stands in for a real relay). */
import nodemailer from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { smtpMailer } from '../src/services/mail/mailer.js';

describe('smtp mailer', () => {
  it('sends plain-text mail from the configured sender', async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true });
    const sent: string[] = [];
    const spy = transport.sendMail.bind(transport);
    transport.sendMail = (async (opts: Parameters<typeof spy>[0]) => {
      const info = await spy(opts);
      sent.push(String((info as { message: string }).message));
      return info;
    }) as typeof transport.sendMail;
    await smtpMailer(transport, 'TrackMate <no-reply@example.com>').send({
      to: 'ada@example.com',
      subject: 'Reset your TrackMate password',
      text: 'Open https://app.example/reset-password#token',
    });
    const msg = JSON.parse(sent[0]!) as {
      from: { address: string };
      to: { address: string }[];
      subject: string;
      text: string;
    };
    expect(msg.from.address).toBe('no-reply@example.com');
    expect(msg.to[0]!.address).toBe('ada@example.com');
    expect(msg.subject).toBe('Reset your TrackMate password');
    expect(msg.text).toContain('/reset-password#token');
  });

  it('passes delivery failures to the caller (they are logged, never swallowed)', async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true });
    transport.sendMail = (() =>
      Promise.reject(new Error('relay refused'))) as typeof transport.sendMail;
    await expect(
      smtpMailer(transport, 'a@example.com').send({ to: 'b@example.com', subject: 's', text: 't' }),
    ).rejects.toThrow('relay refused');
  });
});
