import {
  DEFAULT_GITHUB_CONNECTION,
  DEFAULT_SYNC_STATE,
  STORAGE_KEYS,
} from '@/config/constants';
import type { GitHubConnectionState, ProblemContext, Submission, SyncState } from '@/types';
import { localStorageClient, type StorageClient } from './storageClient';

export class SyncStateStore {
  constructor(private readonly client: StorageClient = localStorageClient) {}

  async getGitHubConnection(): Promise<GitHubConnectionState> {
    return this.client.get<GitHubConnectionState>(
      STORAGE_KEYS.GITHUB_CONNECTION,
      DEFAULT_GITHUB_CONNECTION,
    );
  }

  async setGitHubConnection(state: GitHubConnectionState): Promise<void> {
    await this.client.set(STORAGE_KEYS.GITHUB_CONNECTION, state);
  }

  async getSyncState(): Promise<SyncState> {
    return this.client.get<SyncState>(STORAGE_KEYS.SYNC_STATE, DEFAULT_SYNC_STATE);
  }

  async setSyncState(state: SyncState): Promise<void> {
    await this.client.set(STORAGE_KEYS.SYNC_STATE, state);
  }

  async getTabContext(tabId: number): Promise<ProblemContext | null> {
    const map = await this.client.get<Record<string, ProblemContext | null>>(
      STORAGE_KEYS.ACTIVE_TAB_CONTEXTS,
      {},
    );
    return map[String(tabId)] ?? null;
  }

  async setTabContext(tabId: number, context: ProblemContext | null): Promise<void> {
    const map = await this.client.get<Record<string, ProblemContext | null>>(
      STORAGE_KEYS.ACTIVE_TAB_CONTEXTS,
      {},
    );
    if (context === null) {
      delete map[String(tabId)];
    } else {
      map[String(tabId)] = context;
    }
    await this.client.set(STORAGE_KEYS.ACTIVE_TAB_CONTEXTS, map);
  }

  async removeTabContext(tabId: number): Promise<void> {
    await this.setTabContext(tabId, null);
    await this.setCapturedSubmission(tabId, null);
  }

  async getCapturedSubmission(tabId: number): Promise<Submission | null> {
    const map = await this.client.get<Record<string, Submission | null>>(
      STORAGE_KEYS.CAPTURED_SUBMISSIONS,
      {},
    );
    return map[String(tabId)] ?? null;
  }

  async setCapturedSubmission(tabId: number, submission: Submission | null): Promise<void> {
    const map = await this.client.get<Record<string, Submission | null>>(
      STORAGE_KEYS.CAPTURED_SUBMISSIONS,
      {},
    );
    if (submission === null) {
      delete map[String(tabId)];
    } else {
      map[String(tabId)] = submission;
    }
    await this.client.set(STORAGE_KEYS.CAPTURED_SUBMISSIONS, map);
  }
}

export const syncStateStore = new SyncStateStore();
