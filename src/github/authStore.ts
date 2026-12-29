import { STORAGE_KEYS } from '@/config/constants';
import { localStorageClient, type StorageClient } from '@/storage/storageClient';
import { AppError } from '@/utils/errors';

/**
 * Background-only GitHub credential store backed by `chrome.storage.local`.
 *
 * Security boundaries:
 * - Never uses `chrome.storage.sync` (tokens are NOT synced to Google servers).
 * - Never uses `localStorage` or hardcodes tokens in source.
 * - Never returned to content scripts, MAIN-world bridges, or UI components.
 */
export class GitHubAuthStore {
  constructor(private readonly client: StorageClient = localStorageClient) {}

  async getToken(): Promise<string | null> {
    const stored = await this.client.get<string | null>(STORAGE_KEYS.GITHUB_AUTH_TOKEN, null);
    if (typeof stored !== 'string') {
      return null;
    }
    const trimmed = stored.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  async setToken(token: string): Promise<void> {
    const cleaned = token.trim();
    if (!cleaned) {
      throw new AppError('VALIDATION_ERROR', 'GitHub token cannot be empty.');
    }
    if (/\s/.test(cleaned)) {
      throw new AppError('VALIDATION_ERROR', 'GitHub token must not contain whitespace.');
    }
    await this.client.set(STORAGE_KEYS.GITHUB_AUTH_TOKEN, cleaned);
  }

  async clearToken(): Promise<void> {
    await this.client.remove(STORAGE_KEYS.GITHUB_AUTH_TOKEN);
  }

  async hasToken(): Promise<boolean> {
    return (await this.getToken()) !== null;
  }
}

export const githubAuthStore = new GitHubAuthStore();
