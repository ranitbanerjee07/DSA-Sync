import type { LogEntry, LogLevel } from '@/types';

const SENSITIVE_KEY_PATTERN = /(token|secret|password|authorization|cookie|(^|[_-])pat($|[_-])|apikey|api_key|privatekey)/i;
const SENSITIVE_VALUE_PATTERN = /\b(ghp_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|gho_[A-Za-z0-9_]+|ghu_[A-Za-z0-9_]+|ghs_[A-Za-z0-9_]+)\b/g;

export function redactString(input: string): string {
  return input
    .replace(SENSITIVE_VALUE_PATTERN, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export function redactSensitive(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    return value.map(redactSensitive);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k) ? '[REDACTED]' : redactSensitive(v);
    }
    return out;
  }
  return value;
}

export type LogSink = (entry: LogEntry) => void | Promise<void>;

let activeSink: LogSink | null = null;

export function setLogSink(sink: LogSink | null): void {
  activeSink = sink;
}

function createLogId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createLogger(scope: string) {
  const write = (level: LogLevel, message: string, details?: Record<string, unknown>) => {
    const safeMessage = redactString(message);
    const sanitizedDetails = details ? (redactSensitive(details) as Record<string, unknown>) : undefined;
    const entry: LogEntry = {
      id: createLogId(),
      timestamp: new Date().toISOString(),
      level,
      scope,
      message: safeMessage,
      ...(sanitizedDetails ? { details: sanitizedDetails } : {}),
    };

    const prefix = `[DSA Sync][${scope}]`;
    if (level === 'error') {
      console.error(prefix, safeMessage, sanitizedDetails ?? '');
    } else if (level === 'warn') {
      console.warn(prefix, safeMessage, sanitizedDetails ?? '');
    } else if (level === 'info') {
      console.info(prefix, safeMessage, sanitizedDetails ?? '');
    } else {
      console.debug(prefix, safeMessage, sanitizedDetails ?? '');
    }

    if (activeSink) {
      Promise.resolve(activeSink(entry)).catch(() => {
        // Avoid recursive logging failures.
      });
    }
  };

  return {
    debug: (message: string, details?: Record<string, unknown>) => write('debug', message, details),
    info: (message: string, details?: Record<string, unknown>) => write('info', message, details),
    warn: (message: string, details?: Record<string, unknown>) => write('warn', message, details),
    error: (message: string, details?: Record<string, unknown>) => write('error', message, details),
  };
}
