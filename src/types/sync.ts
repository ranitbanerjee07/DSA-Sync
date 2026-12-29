export type GitHubConnectionStatus =
  | 'disconnected'
  | 'connected'
  | 'error';

export type SyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'skipped_duplicate'
  | 'needs_confirmation'
  | 'error';

export interface GitHubConnectionState {
  status: GitHubConnectionStatus;
  username: string | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
}

export interface SyncState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  lastProblemTitle: string | null;
  lastCommitUrl: string | null;
  lastError: string | null;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  details?: Record<string, unknown>;
}
