import { STORAGE_KEYS } from '@/config/constants';
import { DEFAULT_SETTINGS, type UserSettings } from '@/types';
import { AppError } from '@/utils/errors';
import { localStorageClient, type StorageClient } from './storageClient';

const VALID_BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const VALID_REPO_SEGMENT_RE = /^[A-Za-z0-9_.-]*$/;

export function sanitizeRootFolder(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');
}

export function validateSettings(settings: UserSettings): void {
  if (!VALID_REPO_SEGMENT_RE.test(settings.github.owner)) {
    throw new AppError('VALIDATION_ERROR', 'GitHub owner contains invalid characters.');
  }
  if (!VALID_REPO_SEGMENT_RE.test(settings.github.name)) {
    throw new AppError('VALIDATION_ERROR', 'Repository name contains invalid characters.');
  }
  const branch = settings.github.branch.trim();
  if (!branch || !VALID_BRANCH_RE.test(branch) || branch.includes('..')) {
    throw new AppError('VALIDATION_ERROR', 'Branch name must be a valid Git branch identifier.');
  }
  if (settings.github.rootFolder.includes('..')) {
    throw new AppError('VALIDATION_ERROR', 'Root folder path must not contain "..".');
  }
}

export function mergeSettings(
  current: UserSettings,
  patch: Partial<UserSettings>,
): UserSettings {
  const merged: UserSettings = {
    ...current,
    ...patch,
    github: {
      ...current.github,
      ...(patch.github ?? {}),
    },
  };

  merged.github.owner = merged.github.owner.trim();
  merged.github.name = merged.github.name.trim();
  merged.github.branch = merged.github.branch.trim() || DEFAULT_SETTINGS.github.branch;
  merged.github.rootFolder = sanitizeRootFolder(merged.github.rootFolder);

  return merged;
}

export class SettingsStore {
  constructor(private readonly client: StorageClient = localStorageClient) {}

  async get(): Promise<UserSettings> {
    const stored = await this.client.get<Partial<UserSettings>>(
      STORAGE_KEYS.SETTINGS,
      DEFAULT_SETTINGS,
    );
    return mergeSettings(DEFAULT_SETTINGS, stored);
  }

  async update(patch: Partial<UserSettings>): Promise<UserSettings> {
    const current = await this.get();
    const next = mergeSettings(current, patch);
    validateSettings(next);
    await this.client.set(STORAGE_KEYS.SETTINGS, next);
    return next;
  }

  async reset(): Promise<UserSettings> {
    await this.client.set(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
    return {
      ...DEFAULT_SETTINGS,
      github: { ...DEFAULT_SETTINGS.github },
    };
  }
}

export const settingsStore = new SettingsStore();
