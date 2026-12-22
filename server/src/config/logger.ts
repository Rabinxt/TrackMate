import { pino, type DestinationStream, type Logger } from 'pino';

/**
 * Secrets that can travel in a URL path (invitation tokens: /invite/<token>,
 * /api/invitations/by-token/<token>) are 43-character base64url strings. Any path segment of 32+
 * such characters is masked; ObjectIds (24 hex) and normal words are left alone.
 */
export function redactUrl(url: string | undefined): string | undefined {
  return url?.replace(/(^|\/)[A-Za-z0-9_-]{32,}(?=[/?#]|$)/g, '$1[redacted]');
}

export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options = {
    level,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers.referer',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.token',
      ],
      censor: '[redacted]',
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
