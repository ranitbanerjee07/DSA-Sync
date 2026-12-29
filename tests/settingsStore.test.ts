import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/types';
import { SettingsStore, sanitizeRootFolder, validateSettings } from '@/storage/settingsStore';
import { StorageClient, type StorageBackend } from '@/storage/storageClient';

function createMemoryBackend(): StorageBackend {
  const store = new Map<string, unknown>();
  return {
    async get(keys) {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (store.has(k)) {
          out[k] = store.get(k);
        }
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    },
    async remove(keys) {
      for (const k of keys) {
        store.delete(k);
      }
    },
  };
}

describe('SettingsStore', () => {
  it('returns default settings when storage is empty', async () => {
    const store = new SettingsStore(new StorageClient(createMemoryBackend()));
    const settings = await store.get();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('merges partial updates and sanitizes root folder and branch', async () => {
    const store = new SettingsStore(new StorageClient(createMemoryBackend()));
    const updated = await store.update({
      github: {
        owner: '  octocat ',
        name: ' dsa-repo ',
        branch: ' main ',
        rootFolder: ' /solutions\\nested// ',
      },
      confirmBeforeUpload: true,
      topicOrganization: 'platform-first',
    });

    expect(updated.github.owner).toBe('octocat');
    expect(updated.github.name).toBe('dsa-repo');
    expect(updated.github.branch).toBe('main');
    expect(updated.github.rootFolder).toBe('solutions/nested');
    expect(updated.confirmBeforeUpload).toBe(true);
    expect(updated.topicOrganization).toBe('platform-first');
    expect(updated.autoSync).toBe(true);
  });

  it('rejects invalid owner, branch traversal, or root folder traversal', () => {
    expect(() =>
      validateSettings({
        ...DEFAULT_SETTINGS,
        github: { ...DEFAULT_SETTINGS.github, owner: 'invalid owner' },
      }),
    ).toThrow(/owner/i);

    expect(() =>
      validateSettings({
        ...DEFAULT_SETTINGS,
        github: { ...DEFAULT_SETTINGS.github, branch: 'feat/../main' },
      }),
    ).toThrow(/branch/i);

    expect(() =>
      validateSettings({
        ...DEFAULT_SETTINGS,
        github: { ...DEFAULT_SETTINGS.github, rootFolder: '../secret' },
      }),
    ).toThrow(/root folder/i);
  });

  it('sanitizes slashes consistently', () => {
    expect(sanitizeRootFolder('  \\dsa///archive/ ')).toBe('dsa/archive');
  });

  it('resets settings back to defaults', async () => {
    const store = new SettingsStore(new StorageClient(createMemoryBackend()));
    await store.update({ autoSync: false, preferredLanguage: 'cpp' });
    const reset = await store.reset();
    expect(reset).toEqual(DEFAULT_SETTINGS);
  });
});
