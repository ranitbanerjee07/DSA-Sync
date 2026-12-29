import { describe, expect, it, vi } from 'vitest';
import {
  GitHubApiClient,
  GitHubAuthStore,
  GitHubSyncEngine,
  buildSubmissionFilePath,
  createOrUpdateRepositoryFile,
  decodeUtf8Base64,
  encodeUtf8Base64,
  getAuthenticatedUser,
  sanitizeRepoFilePath,
  validateRepositoryAccess,
} from '@/github';
import { StorageClient, type StorageBackend } from '@/storage/storageClient';
import { DEFAULT_SETTINGS, type SyncableSubmission } from '@/types';
import { AppError } from '@/utils/errors';
import { redactString } from '@/utils/logger';

function createMemoryStorage() {
  const store = new Map<string, unknown>();
  const backend: StorageBackend = {
    async get(keys) {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) store.set(k, v);
    },
    async remove(keys) {
      for (const k of keys) store.delete(k);
    },
  };
  return new StorageClient(backend);
}

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('UTF-8 Base64 encoding & security redaction', () => {
  it('round-trips Unicode source code safely', () => {
    const code = '// Complexity: O(n log n) — 🚀 ∑ α ≤ β\nint main() { return 0; }';
    const encoded = encodeUtf8Base64(code);
    expect(decodeUtf8Base64(encoded)).toBe(code);
  });

  it('redacts GitHub tokens from strings and error messages', () => {
    const fakePat = 'github_pat_11ABCDEF0123456789_secret';
    const fakeClassic = 'ghp_abcdefghijklmnopqrstuvwxyz012345';
    expect(redactString(`Token ${fakePat} failed`)).toBe('Token [REDACTED_TOKEN] failed');
    expect(redactString(`Authorization: Bearer ${fakeClassic}`)).toBe(
      'Authorization: Bearer [REDACTED_TOKEN]',
    );
    expect(redactString('Authorization: Bearer opaque.session.value')).toBe(
      'Authorization: Bearer [REDACTED]',
    );
  });
});

describe('GitHubAuthStore', () => {
  it('stores, reads, validates, and clears token cleanly (disconnect)', async () => {
    const store = new GitHubAuthStore(createMemoryStorage());
    expect(await store.hasToken()).toBe(false);
    expect(await store.getToken()).toBeNull();

    await expect(store.setToken('   ')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(store.setToken('bad token')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await store.setToken('github_pat_test_value');
    expect(await store.hasToken()).toBe(true);
    expect(await store.getToken()).toBe('github_pat_test_value');

    await store.clearToken();
    expect(await store.hasToken()).toBe(false);
    expect(await store.getToken()).toBeNull();
  });
});

describe('GitHubApiClient error handling', () => {
  it('maps 401 auth error, 403 permission error, 403 rate limit, 404, 409, and network failures', async () => {
    const secret = 'github_pat_supersecret123';

    const c401 = new GitHubApiClient({
      token: secret,
      fetchImpl: vi.fn(async () => jsonResponse({ message: `Bad credentials ${secret}` }, 401)),
    });
    await expect(c401.request('/user')).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
    } satisfies Partial<AppError>);
    await expect(c401.request('/user')).rejects.not.toThrow(secret);

    const c403Perm = new GitHubApiClient({
      token: secret,
      fetchImpl: vi.fn(async () => jsonResponse({ message: 'Resource not accessible' }, 403)),
    });
    await expect(c403Perm.request('/repos/a/b')).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });

    const c403Rate = new GitHubApiClient({
      token: secret,
      fetchImpl: vi.fn(async () =>
        jsonResponse({ message: 'API rate limit exceeded' }, 403, {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': '1800000000',
        }),
      ),
    });
    await expect(c403Rate.request('/user')).rejects.toMatchObject({ code: 'RATE_LIMITED' });

    const c404 = new GitHubApiClient({
      token: secret,
      fetchImpl: vi.fn(async () => jsonResponse({ message: 'Not Found' }, 404)),
    });
    await expect(c404.request('/repos/a/missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const c409 = new GitHubApiClient({
      token: secret,
      fetchImpl: vi.fn(async () => jsonResponse({ message: 'SHA mismatch' }, 409)),
    });
    await expect(c409.request('/repos/a/b/contents/x', { method: 'PUT', body: {} })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const cNet = new GitHubApiClient({
      token: secret,
      fetchImpl: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    });
    await expect(cNet.request('/user')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});

describe('Repository validation & authorization', () => {
  it('authorizes user via GET /user', async () => {
    const client = new GitHubApiClient({
      token: 'github_pat_ok',
      fetchImpl: vi.fn(async () =>
        jsonResponse({ login: 'octocat', id: 1, name: 'The Octocat', avatar_url: null }),
      ),
    });
    const user = await getAuthenticatedUser(client);
    expect(user).toEqual({ login: 'octocat', id: 1, name: 'The Octocat', avatarUrl: null });
  });

  it('validates push permission, branch existence, and empty repos accurately', async () => {
    const validClient = new GitHubApiClient({
      token: 'github_pat_ok',
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/branches?per_page=100')) {
          return jsonResponse([{ name: 'main' }, { name: 'dev' }]);
        }
        return jsonResponse({
          name: 'dsa',
          full_name: 'octocat/dsa',
          owner: { login: 'octocat' },
          default_branch: 'main',
          private: true,
          size: 10,
          html_url: 'https://github.com/octocat/dsa',
          permissions: { push: true },
        });
      }),
    });
    const ok = await validateRepositoryAccess(validClient, 'octocat', 'dsa', 'main');
    expect(ok.valid).toBe(true);
    expect(ok.canPush).toBe(true);
    expect(ok.branchExists).toBe(true);

    const missingBranch = await validateRepositoryAccess(validClient, 'octocat', 'dsa', 'ghost');
    expect(missingBranch.valid).toBe(false);
    expect(missingBranch.branchExists).toBe(false);

    const readOnlyClient = new GitHubApiClient({
      token: 'github_pat_ro',
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/branches?per_page=100')) return jsonResponse([{ name: 'main' }]);
        return jsonResponse({
          name: 'dsa',
          full_name: 'octocat/dsa',
          owner: { login: 'octocat' },
          default_branch: 'main',
          private: true,
          size: 10,
          html_url: 'https://github.com/octocat/dsa',
          permissions: { push: false, pull: true },
        });
      }),
    });
    const ro = await validateRepositoryAccess(readOnlyClient, 'octocat', 'dsa', 'main');
    expect(ro.valid).toBe(false);
    expect(ro.canPush).toBe(false);

    const emptyClient = new GitHubApiClient({
      token: 'github_pat_ok',
      fetchImpl: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/branches?per_page=100')) return jsonResponse([]);
        return jsonResponse({
          name: 'empty-dsa',
          full_name: 'octocat/empty-dsa',
          owner: { login: 'octocat' },
          default_branch: 'main',
          private: true,
          size: 0,
          html_url: 'https://github.com/octocat/empty-dsa',
          permissions: { push: true },
        });
      }),
    });
    const empty = await validateRepositoryAccess(emptyClient, 'octocat', 'empty-dsa', 'main');
    expect(empty.valid).toBe(true);
    expect(empty.isEmpty).toBe(true);
  });
});

describe('File creation, updates & GitHubSyncEngine', () => {
  it('rejects path traversal in sanitizeRepoFilePath', () => {
    expect(() => sanitizeRepoFilePath('../secret.txt')).toThrow(/invalid/i);
    expect(() => sanitizeRepoFilePath('  ')).toThrow(/empty/i);
    expect(sanitizeRepoFilePath('/Arrays//two-sum/solution.cpp')).toBe(
      'Arrays/two-sum/solution.cpp',
    );
  });

  it('creates a new file (omitting sha) and updates an existing file (passing sha)', async () => {
    const putBodies: Array<Record<string, unknown>> = [];
    const createClient = new GitHubApiClient({
      token: 'github_pat_ok',
      fetchImpl: vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          return jsonResponse({ message: 'Not Found' }, 404);
        }
        putBodies.push(JSON.parse(String(init.body)));
        return jsonResponse({
          content: { path: 'Arrays/two-sum/solution.cpp', sha: 'new-sha-1' },
          commit: { sha: 'commit-1', html_url: 'https://github.com/octocat/dsa/commit/commit-1' },
        }, 201);
      }),
    });

    const created = await createOrUpdateRepositoryFile(createClient, {
      owner: 'octocat',
      repo: 'dsa',
      branch: 'main',
      path: 'Arrays/two-sum/solution.cpp',
      content: '// ✅ two sum',
      message: 'Add Two Sum',
    });
    expect(created.action).toBe('created');
    expect(putBodies[0]?.sha).toBeUndefined();
    expect(decodeUtf8Base64(String(putBodies[0]?.content))).toBe('// ✅ two sum');

    const updateClient = new GitHubApiClient({
      token: 'github_pat_ok',
      fetchImpl: vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          return jsonResponse({ path: 'Arrays/two-sum/solution.cpp', sha: 'existing-sha-99' });
        }
        putBodies.push(JSON.parse(String(init.body)));
        return jsonResponse({
          content: { path: 'Arrays/two-sum/solution.cpp', sha: 'new-sha-2' },
          commit: { sha: 'commit-2', html_url: 'https://github.com/octocat/dsa/commit/commit-2' },
        }, 200);
      }),
    });

    const updated = await createOrUpdateRepositoryFile(updateClient, {
      owner: 'octocat',
      repo: 'dsa',
      branch: 'main',
      path: 'Arrays/two-sum/solution.cpp',
      content: '// updated',
      message: 'Update Two Sum',
    });
    expect(updated.action).toBe('updated');
    expect(putBodies[1]?.sha).toBe('existing-sha-99');
  });

  it('syncs a normalized submission via platform-independent GitHubSyncEngine', async () => {
    const sampleSubmission: SyncableSubmission = {
      platform: 'leetcode',
      problemId: '1',
      title: 'Two Sum',
      slug: 'two-sum',
      url: 'https://leetcode.com/problems/two-sum/',
      difficulty: 'easy',
      language: 'cpp',
      languageRaw: 'cpp',
      fileExtension: 'cpp',
      submissionId: '100',
      verdict: 'accepted',
      sourceCode: 'int main() {}',
      codeProvenance: 'server_submission_api',
      codeHash: null,
      submissionTimestamp: '2026-12-29T10:00:00.000Z',
      topics: ['Array'],
      canonicalTopic: 'Arrays',
      rating: null,
      metrics: null,
      problemStatement: null,
    };

    const settings = {
      ...DEFAULT_SETTINGS,
      github: { owner: 'octocat', name: 'dsa', branch: 'main', rootFolder: 'solutions' },
      topicOrganization: 'topic-first' as const,
      confirmBeforeUpload: false,
    };

    expect(buildSubmissionFilePath(sampleSubmission, settings)).toBe(
      'solutions/Arrays/leetcode-two-sum/solution.cpp',
    );

    const engine = new GitHubSyncEngine({
      getToken: async () => 'github_pat_ok',
      fetchImpl: vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (!init?.method || init.method === 'GET') {
          return jsonResponse({ message: 'Not Found' }, 404);
        }
        return jsonResponse({
          content: { path: 'solutions/Arrays/leetcode-two-sum/solution.cpp', sha: 'sha-1' },
          commit: { sha: 'commit-1', html_url: 'https://github.com/octocat/dsa/commit/commit-1' },
        }, 201);
      }),
    });

    const outcome = await engine.syncSubmission(sampleSubmission, settings);
    expect(outcome.status).toBe('synced');
    if (outcome.status === 'synced') {
      expect(outcome.result.filesCommitted).toEqual([
        'solutions/Arrays/leetcode-two-sum/solution.cpp',
      ]);
    }

    // Disconnected token returns honest AUTH_REQUIRED error.
    const disconnectedEngine = new GitHubSyncEngine({ getToken: async () => null });
    const failed = await disconnectedEngine.syncSubmission(sampleSubmission, settings);
    expect(failed).toMatchObject({ status: 'error', code: 'AUTH_REQUIRED' });
  });
});
