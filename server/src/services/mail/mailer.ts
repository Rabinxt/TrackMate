/**
 * Outgoing email (Phase 10; SMTP added in Phase 11). Development prints mail to the console;
 * production refuses the console transport (see config/env.ts), so reset links never end up in
 * logs. Production uses SMTP, which every common provider offers (Resend, Postmark, Brevo, SES…),
 * so choosing or changing a provider is configuration only.
 */
import type { Transporter } from 'nodemailer';
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Development only: prints the message (including any link) to stdout. */
export function consoleMailer(write: (s: string) => void = (s) => process.stdout.write(s)): Mailer {
  return {
    send(m) {
      write(
        [
          '',
          '──── mail (console transport) ────',
          `To: ${m.to}`,
          `Subject: ${m.subject}`,
          '',
          m.text,
          '──────────────────────────────────',
          '',
        ].join('\n'),
      );
      return Promise.resolve();
    },
  };
}

/** Sends through an SMTP transport (nodemailer). Delivery errors reach the caller. */
export function smtpMailer(transport: Transporter, from: string): Mailer {
  return {
    async send(m) {
      await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text });
    },
  };
}

/** No email configured: features that need it say so instead of failing silently. */
export const disabledMailer: Mailer & { disabled: true } = {
  disabled: true,
  send: () => Promise.reject(new Error('Email is not configured')),
};

/** Tests: keeps messages in memory. */
export function memoryMailer(): Mailer & { outbox: MailMessage[] } {
  const outbox: MailMessage[] = [];
  return {
    outbox,
    send(m) {
      outbox.push(m);
      return Promise.resolve();
    },
  };
}
