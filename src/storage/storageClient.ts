import { AppError } from '@/utils/errors';

export interface StorageBackend {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

function getDefaultBackend(): StorageBackend {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return {
      get: (keys) => chrome.storage.local.get(keys),
      set: (items) => chrome.storage.local.set(items),
      remove: (keys) => chrome.storage.local.remove(keys),
    };
  }
  throw new AppError(
    'STORAGE_ERROR',
    'chrome.storage.local is unavailable in the current runtime context.',
    { recoverable: false },
  );
}

export class StorageClient {
  private readonly backendOverride?: StorageBackend;

  constructor(backend?: StorageBackend) {
    this.backendOverride = backend;
  }

  private getBackend(): StorageBackend {
    return this.backendOverride ?? getDefaultBackend();
  }

  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const result = await this.getBackend().get([key]);
      const value = result[key];
      return value === undefined ? fallback : (value as T);
    } catch (error) {
      throw new AppError('STORAGE_ERROR', `Failed to read storage key "${key}".`, {
        recoverable: true,
        cause: error,
      });
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    try {
      await this.getBackend().set({ [key]: value });
    } catch (error) {
      throw new AppError('STORAGE_ERROR', `Failed to write storage key "${key}".`, {
        recoverable: true,
        cause: error,
      });
    }
  }

  async remove(key: string): Promise<void> {
    try {
      await this.getBackend().remove([key]);
    } catch (error) {
      throw new AppError('STORAGE_ERROR', `Failed to remove storage key "${key}".`, {
        recoverable: true,
        cause: error,
      });
    }
  }
}

export const localStorageClient = new StorageClient();
