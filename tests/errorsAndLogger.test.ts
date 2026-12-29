import { describe, expect, it } from 'vitest';
import { AppError, normalizeError, toErrorPayload } from '@/utils/errors';
import { createLogger, redactSensitive, setLogSink } from '@/utils/logger';
import type { LogEntry } from '@/types';

describe('errors & logger', () => {
  it('normalizes unknown errors into structured AppError payloads', () => {
    const appErr = new AppError('VALIDATION_ERROR', 'Bad input', { recoverable: true });
    expect(normalizeError(appErr)).toBe(appErr);

    const payload = toErrorPayload(new Error('Boom'));
    expect(payload).toEqual({
      code: 'UNKNOWN_ERROR',
      message: 'Boom',
      recoverable: true,
    });
  });

  it('redacts sensitive keys recursively before logging', () => {
    const redacted = redactSensitive({
      owner: 'octocat',
      githubToken: 'ghp_secret',
      nested: {
        authorization: 'Bearer abc',
        pat: '123',
        branch: 'main',
      },
    });

    expect(redacted).toEqual({
      owner: 'octocat',
      githubToken: '[REDACTED]',
      nested: {
        authorization: '[REDACTED]',
        pat: '[REDACTED]',
        branch: 'main',
      },
    });
  });

  it('sends sanitized entries to the active log sink', () => {
    const captured: LogEntry[] = [];
    setLogSink((entry) => {
      captured.push(entry);
    });

    try {
      const log = createLogger('TestScope');
      log.info('Test message', { token: 'super-secret', repo: 'dsa' });

      expect(captured).toHaveLength(1);
      expect(captured[0]?.scope).toBe('TestScope');
      expect(captured[0]?.details).toEqual({ token: '[REDACTED]', repo: 'dsa' });
    } finally {
      setLogSink(null);
    }
  });
});
