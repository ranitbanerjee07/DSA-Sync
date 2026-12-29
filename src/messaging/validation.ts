import type { ExtensionMessage } from '@/types';

const ALLOWED_TYPES = new Set<ExtensionMessage['type']>([
  'PING',
  'GET_SETTINGS',
  'UPDATE_SETTINGS',
  'RESET_SETTINGS',
  'GET_STATUS',
  'PAGE_CONTEXT_UPDATED',
  'SUBMISSION_DETECTED',
  'MANUAL_SYNC_REQUEST',
  'GITHUB_CONNECT',
  'GITHUB_DISCONNECT',
  'GITHUB_LIST_REPOS',
  'GITHUB_VALIDATE_REPO',
  'GET_LOGS',
  'CLEAR_LOGS',
]);

export function isExtensionMessage(value: unknown): value is ExtensionMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.type !== 'string' || !ALLOWED_TYPES.has(candidate.type as ExtensionMessage['type'])) {
    return false;
  }
  if (candidate.type === 'UPDATE_SETTINGS') {
    return Boolean(candidate.payload && typeof candidate.payload === 'object');
  }
  if (candidate.type === 'PAGE_CONTEXT_UPDATED') {
    if (candidate.payload === null) {
      return true;
    }
    return Boolean(
      candidate.payload &&
        typeof candidate.payload === 'object' &&
        typeof (candidate.payload as Record<string, unknown>).platform === 'string' &&
        typeof (candidate.payload as Record<string, unknown>).url === 'string',
    );
  }
  if (candidate.type === 'SUBMISSION_DETECTED') {
    return Boolean(
      candidate.payload &&
        typeof candidate.payload === 'object' &&
        typeof (candidate.payload as Record<string, unknown>).platform === 'string' &&
        typeof (candidate.payload as Record<string, unknown>).url === 'string' &&
        typeof (candidate.payload as Record<string, unknown>).verdict === 'string',
    );
  }
  if (candidate.type === 'GITHUB_CONNECT') {
    return Boolean(
      candidate.payload &&
        typeof candidate.payload === 'object' &&
        typeof (candidate.payload as Record<string, unknown>).token === 'string',
    );
  }
  if (candidate.type === 'GITHUB_VALIDATE_REPO') {
    return Boolean(
      candidate.payload &&
        typeof candidate.payload === 'object' &&
        typeof (candidate.payload as Record<string, unknown>).owner === 'string' &&
        typeof (candidate.payload as Record<string, unknown>).name === 'string' &&
        typeof (candidate.payload as Record<string, unknown>).branch === 'string',
    );
  }
  return true;
}
