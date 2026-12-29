import type { UserSettings } from './settings';
import type { ProblemContext, Submission } from './submission';
import type { GitHubConnectionState, SyncState } from './sync';

export type ExtensionMessage =
  | { type: 'PING' }
  | { type: 'GET_SETTINGS' }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<UserSettings> }
  | { type: 'RESET_SETTINGS' }
  | { type: 'GET_STATUS'; payload?: { tabId?: number } }
  | { type: 'PAGE_CONTEXT_UPDATED'; payload: ProblemContext | null }
  | { type: 'SUBMISSION_DETECTED'; payload: Submission }
  | { type: 'MANUAL_SYNC_REQUEST'; payload?: { tabId?: number; url?: string } }
  | { type: 'GITHUB_CONNECT'; payload: { token: string } }
  | { type: 'GITHUB_DISCONNECT' }
  | { type: 'GITHUB_LIST_REPOS' }
  | { type: 'GITHUB_VALIDATE_REPO'; payload: { owner: string; name: string; branch: string } }
  | { type: 'GET_LOGS' }
  | { type: 'CLEAR_LOGS' };

export interface StatusSnapshot {
  problemContext: ProblemContext | null;
  githubConnection: GitHubConnectionState;
  syncState: SyncState;
  settings: UserSettings;
}

export interface ExtensionErrorPayload {
  code: string;
  message: string;
  recoverable: boolean;
}

export type ExtensionResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: ExtensionErrorPayload };
