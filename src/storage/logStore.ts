import { MAX_LOG_ENTRIES, STORAGE_KEYS } from '@/config/constants';
import type { LogEntry } from '@/types';
import { localStorageClient, type StorageClient } from './storageClient';

export class LogStore {
  constructor(private readonly client: StorageClient = localStorageClient) {}

  async getAll(): Promise<LogEntry[]> {
    return this.client.get<LogEntry[]>(STORAGE_KEYS.LOGS, []);
  }

  async append(entry: LogEntry): Promise<void> {
    const existing = await this.getAll();
    const next = [...existing, entry].slice(-MAX_LOG_ENTRIES);
    await this.client.set(STORAGE_KEYS.LOGS, next);
  }

  async clear(): Promise<void> {
    await this.client.set(STORAGE_KEYS.LOGS, []);
  }
}

export const logStore = new LogStore();
