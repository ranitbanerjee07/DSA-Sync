import { describe, expect, it, vi } from 'vitest';
import { LeetCodeAdapter, isSyncableSubmission } from '@/adapters';
import { fetchLeetCodeQuestion, fetchLeetCodeSubmissionDetails } from '@/adapters/leetcode/api';
import {
  extractCsrfTokenFromCookie,
  isLeetCodeRunCodeUrl,
  isSupportedLeetCodePage,
  mapLeetCodeStatus,
  parseCheckResponse,
  parseLeetCodeSlugFromSubmitUrl,
  parseLeetCodeSubmissionIdFromCheckUrl,
  parseLeetCodeSubmissionIdFromUrl,
  parseQuestionDataResponse,
  parseSubmissionDetailsResponse,
} from '@/adapters/leetcode/parser';
import { LEETCODE_BRIDGE_CHANNEL } from '@/adapters/leetcode/types';
import { AppError } from '@/utils/errors';

function createMockWindow() {
  const listeners = new Map<string, Set<(event: MessageEvent) => void>>();
  const mockWindow: {
    location: { href: string; origin: string };
    addEventListener(type: string, cb: (event: MessageEvent) => void): void;
    removeEventListener(type: string, cb: (event: MessageEvent) => void): void;
    dispatchMessage(data: unknown, source?: unknown): void;
  } = {
    location: { href: 'https://leetcode.com/problems/two-sum/', origin: 'https://leetcode.com' },
    addEventListener(type, cb) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    removeEventListener(type, cb) {
      listeners.get(type)?.delete(cb);
    },
    dispatchMessage(data, source = mockWindow) {
      const event = { data, source } as MessageEvent;
      for (const cb of listeners.get('message') ?? []) {
        cb(event);
      }
    },
  };
  return mockWindow as unknown as Window & {
    dispatchMessage: (data: unknown, source?: unknown) => void;
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('LeetCode parsers', () => {
  it('supports problem pages and submission detail URLs while rejecting unsupported pages', () => {
    expect(isSupportedLeetCodePage('https://leetcode.com/problems/two-sum/')).toBe(true);
    expect(isSupportedLeetCodePage('https://leetcode.com/problems/two-sum/description/')).toBe(true);
    expect(isSupportedLeetCodePage('https://leetcode.com/problems/two-sum/submissions/987654/')).toBe(true);
    expect(isSupportedLeetCodePage('https://leetcode.com/submissions/detail/987654/')).toBe(true);

    expect(isSupportedLeetCodePage('https://leetcode.com/problemset/')).toBe(false);
    expect(isSupportedLeetCodePage('https://leetcode.com/explore/')).toBe(false);
    expect(isSupportedLeetCodePage('https://example.com/problems/two-sum/')).toBe(false);

    expect(parseLeetCodeSubmissionIdFromUrl('https://leetcode.com/submissions/detail/42/')).toBe('42');
    expect(parseLeetCodeSubmissionIdFromUrl('https://leetcode.com/problems/two-sum/submissions/99/')).toBe('99');
    expect(parseLeetCodeSubmissionIdFromUrl('https://leetcode.com/problems/two-sum/')).toBeNull();
  });

  it('distinguishes submit and check URLs and ignores Run Code', () => {
    expect(parseLeetCodeSlugFromSubmitUrl('https://leetcode.com/problems/two-sum/submit/')).toBe('two-sum');
    expect(parseLeetCodeSubmissionIdFromCheckUrl('https://leetcode.com/submissions/detail/555/check/')).toBe('555');
    expect(isLeetCodeRunCodeUrl('https://leetcode.com/problems/two-sum/interpret_solution/')).toBe(true);
    expect(isLeetCodeRunCodeUrl('https://leetcode.com/problems/two-sum/submit/')).toBe(false);
  });

  it('maps official LeetCode status codes and status messages accurately', () => {
    expect(mapLeetCodeStatus('Accepted', 10)).toBe('accepted');
    expect(mapLeetCodeStatus(null, 10)).toBe('accepted');
    expect(mapLeetCodeStatus('Wrong Answer', 11)).toBe('wrong_answer');
    expect(mapLeetCodeStatus(null, 11)).toBe('wrong_answer');
    expect(mapLeetCodeStatus('Time Limit Exceeded', 14)).toBe('time_limit_exceeded');
    expect(mapLeetCodeStatus('Runtime Error', 15)).toBe('runtime_error');
    expect(mapLeetCodeStatus('Compile Error', 20)).toBe('compile_error');
    expect(mapLeetCodeStatus('Memory Limit Exceeded', 12)).toBe('unknown');
    expect(mapLeetCodeStatus('Output Limit Exceeded', 13)).toBe('unknown');
    expect(mapLeetCodeStatus(null, null)).toBe('not_detected');
  });

  it('ignores non-final polling responses in parseCheckResponse', () => {
    expect(parseCheckResponse({ state: 'PENDING' })).toBeNull();
    expect(parseCheckResponse({ state: 'STARTED' })).toBeNull();
    expect(parseCheckResponse({})).toBeNull();

    const final = parseCheckResponse({
      state: 'SUCCESS',
      status_code: 10,
      status_msg: 'Accepted',
      lang: 'cpp',
      status_runtime: '4 ms',
      status_memory: '12.5 MB',
      runtime_percentile: 88.4,
      memory_percentile: 72.1,
    });
    expect(final?.verdict).toBe('accepted');
    expect(final?.lang).toBe('cpp');
    expect(final?.runtimeDisplay).toBe('4 ms');
    expect(final?.memoryDisplay).toBe('12.5 MB');
  });

  it('parses questionData and submissionDetails payloads cleanly', () => {
    const q = parseQuestionDataResponse({
      data: {
        question: {
          questionId: '1',
          questionFrontendId: '1',
          title: 'Two Sum',
          titleSlug: 'two-sum',
          difficulty: 'Easy',
          content: '<p>Given an array...</p>',
          topicTags: [
            { name: 'Array', slug: 'array' },
            { name: 'Hash Table', slug: 'hash-table' },
          ],
        },
      },
    });
    expect(q?.problemId).toBe('1');
    expect(q?.difficulty).toBe('easy');
    expect(q?.topics).toEqual(['Array', 'Hash Table']);

    const details = parseSubmissionDetailsResponse({
      data: {
        submissionDetails: {
          code: 'class Solution:\n    def twoSum(self, nums, target):\n        return []',
          timestamp: 1700000000,
          statusCode: 10,
          runtimeDisplay: '52 ms',
          memoryDisplay: '17.6 MB',
          runtimePercentile: 90.2,
          memoryPercentile: 61.3,
          lang: { name: 'python3', verboseName: 'Python3' },
          question: {
            questionFrontendId: '1',
            title: 'Two Sum',
            titleSlug: 'two-sum',
            difficulty: 'Easy',
            topicTags: [{ name: 'Array', slug: 'array' }],
          },
        },
      },
    });
    expect(details?.verdict).toBe('accepted');
    expect(details?.languageRaw).toBe('python3');
    expect(details?.submissionTimestamp).toBe('2023-11-14T22:13:20.000Z');
    expect(details?.code).toContain('def twoSum');
  });

  it('extracts csrftoken from cookie header', () => {
    expect(extractCsrfTokenFromCookie('foo=bar; csrftoken=abc123XYZ; baz=1')).toBe('abc123XYZ');
    expect(extractCsrfTokenFromCookie('foo=bar')).toBeNull();
  });
});

describe('LeetCode GraphQL API client', () => {
  it('surfaces AUTH_REQUIRED on HTTP 401/403 or GraphQL auth errors', async () => {
    const fetch401 = vi.fn(async () => jsonResponse({}, 401));
    await expect(
      fetchLeetCodeSubmissionDetails('12345', { fetchImpl: fetch401, cookieString: 'csrftoken=t' }),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' } satisfies Partial<AppError>);

    const fetchAuthGql = vi.fn(async () =>
      jsonResponse({ errors: [{ message: 'User is not authenticated' }] }),
    );
    await expect(
      fetchLeetCodeQuestion('two-sum', { fetchImpl: fetchAuthGql }),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' } satisfies Partial<AppError>);
  });
});

describe('LeetCodeAdapter lifecycle & edge cases', () => {
  it('captures Accepted submit + check and prefers server submissionDetails code', async () => {
    const mockWin = createMockWindow();
    const serverCode = 'class Solution { public: vector<int> twoSum(vector<int>& n, int t) { return {}; } };';
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { operationName?: string };
      if (body.operationName === 'submissionDetails') {
        return jsonResponse({
          data: {
            submissionDetails: {
              code: serverCode,
              timestamp: 1700000000,
              statusCode: 10,
              runtimeDisplay: '3 ms',
              memoryDisplay: '14.1 MB',
              lang: { name: 'cpp', verboseName: 'C++' },
              question: {
                questionFrontendId: '1',
                title: 'Two Sum',
                titleSlug: 'two-sum',
                difficulty: 'Easy',
                topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
              },
            },
          },
        });
      }
      return jsonResponse({
        data: {
          question: {
            questionFrontendId: '1',
            title: 'Two Sum',
            titleSlug: 'two-sum',
            difficulty: 'Easy',
            content: '<p>Two sum</p>',
            topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
          },
        },
      });
    });

    const adapter = new LeetCodeAdapter({
      apiOptions: { fetchImpl: mockFetch, cookieString: 'csrftoken=csrf123' },
      windowTarget: mockWin,
    });
    const events: Array<{ type: string; verdict: string; submissionId: string | null }> = [];
    adapter.onSubmissionEvent((e) => events.push(e));
    adapter.start();

    // Foreign event source must be ignored.
    mockWin.dispatchMessage(
      {
        channel: LEETCODE_BRIDGE_CHANNEL,
        type: 'LEETCODE_SUBMISSION_CHECK',
        payload: {
          submissionId: '777',
          state: 'SUCCESS',
          statusCode: 10,
          statusMsg: 'Accepted',
        },
      },
      {},
    );
    expect(events).toHaveLength(0);

    // Real submit event.
    mockWin.dispatchMessage({
      channel: LEETCODE_BRIDGE_CHANNEL,
      type: 'LEETCODE_SUBMIT_INITIATED',
      payload: {
        submissionId: '777',
        slug: 'two-sum',
        typedCode: '// intercepted copy',
        lang: 'cpp',
        timestamp: '2026-12-29T10:00:00.000Z',
      },
    });

    // Duplicate final check events should only emit once.
    const checkMsg = {
      channel: LEETCODE_BRIDGE_CHANNEL,
      type: 'LEETCODE_SUBMISSION_CHECK',
      payload: {
        submissionId: '777',
        state: 'SUCCESS',
        statusCode: 10,
        statusMsg: 'Accepted',
        lang: 'cpp',
        runtimeDisplay: '3 ms',
        memoryDisplay: '14.1 MB',
        runtimePercentile: 95,
        memoryPercentile: 80,
        timestamp: '2026-12-29T10:00:02.000Z',
      },
    };
    mockWin.dispatchMessage(checkMsg);
    mockWin.dispatchMessage(checkMsg);

    expect(events).toHaveLength(2);
    expect(events[1]?.verdict).toBe('accepted');

    const normalized = await adapter.buildNormalizedSubmission({
      url: 'https://leetcode.com/problems/two-sum/',
      submissionId: '777',
    });

    expect(normalized).not.toBeNull();
    expect(normalized?.problemId).toBe('1');
    expect(normalized?.title).toBe('Two Sum');
    expect(normalized?.difficulty).toBe('easy');
    expect(normalized?.language).toBe('cpp');
    expect(normalized?.fileExtension).toBe('cpp');
    expect(normalized?.verdict).toBe('accepted');
    expect(normalized?.sourceCode).toBe(serverCode);
    expect(normalized?.codeProvenance).toBe('server_submission_api');
    expect(normalized?.topics).toEqual(['Array', 'Hash Table']);
    expect(isSyncableSubmission(normalized!)).toBe(true);

    adapter.stop();
  });

  it('falls back to intercepted submit POST payload when submissionDetails fails', async () => {
    const mockWin = createMockWindow();
    const mockFetch = vi.fn(async () => jsonResponse({}, 401));
    const exactSubmittedCode = 'class Solution:\n    def solve(self): return 42';

    const adapter = new LeetCodeAdapter({
      apiOptions: { fetchImpl: mockFetch },
      windowTarget: mockWin,
    });
    adapter.start();

    mockWin.dispatchMessage({
      channel: LEETCODE_BRIDGE_CHANNEL,
      type: 'LEETCODE_SUBMIT_INITIATED',
      payload: {
        submissionId: '888',
        slug: 'two-sum',
        typedCode: exactSubmittedCode,
        lang: 'python3',
        timestamp: '2026-12-29T10:05:00.000Z',
      },
    });
    mockWin.dispatchMessage({
      channel: LEETCODE_BRIDGE_CHANNEL,
      type: 'LEETCODE_SUBMISSION_CHECK',
      payload: {
        submissionId: '888',
        state: 'SUCCESS',
        statusCode: 10,
        statusMsg: 'Accepted',
        lang: 'python3',
        runtimeDisplay: null,
        memoryDisplay: null,
        runtimePercentile: null,
        memoryPercentile: null,
        timestamp: '2026-12-29T10:05:02.000Z',
      },
    });

    const normalized = await adapter.buildNormalizedSubmission({
      url: 'https://leetcode.com/problems/two-sum/',
      submissionId: '888',
    });

    expect(normalized?.sourceCode).toBe(exactSubmittedCode);
    expect(normalized?.codeProvenance).toBe('intercepted_submit_body');
    expect(normalized?.verdict).toBe('accepted');
    expect(normalized?.language).toBe('python');
    // problemId is unavailable because questionData returned 401 — honestly null!
    expect(normalized?.problemId).toBeNull();
    expect(isSyncableSubmission(normalized!)).toBe(false);

    adapter.stop();
  });

  it('handles failed submissions and missing code honestly without faking Accepted', async () => {
    const mockWin = createMockWindow();
    const mockFetch = vi.fn(async () => jsonResponse({ data: { submissionDetails: null } }));

    const adapter = new LeetCodeAdapter({
      apiOptions: { fetchImpl: mockFetch },
      windowTarget: mockWin,
    });
    adapter.start();

    mockWin.dispatchMessage({
      channel: LEETCODE_BRIDGE_CHANNEL,
      type: 'LEETCODE_SUBMISSION_CHECK',
      payload: {
        submissionId: '999',
        state: 'SUCCESS',
        statusCode: 11,
        statusMsg: 'Wrong Answer',
        lang: 'java',
        runtimeDisplay: null,
        memoryDisplay: null,
        runtimePercentile: null,
        memoryPercentile: null,
        timestamp: '2026-12-29T10:10:00.000Z',
      },
    });

    const normalized = await adapter.buildNormalizedSubmission({
      url: 'https://leetcode.com/problems/two-sum/',
      submissionId: '999',
    });

    expect(normalized?.verdict).toBe('wrong_answer');
    expect(normalized?.sourceCode).toBeNull();
    expect(normalized?.codeProvenance).toBeNull();
    expect(isSyncableSubmission(normalized!)).toBe(false);

    adapter.stop();
  });

  it('resolves metadata on /submissions/detail/{id}/ pages using submissionDetails', async () => {
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { operationName?: string };
      if (body.operationName === 'submissionDetails') {
        return jsonResponse({
          data: {
            submissionDetails: {
              code: 'int main() { return 0; }',
              timestamp: 1700000000,
              statusCode: 10,
              lang: { name: 'cpp' },
              question: {
                questionFrontendId: '15',
                title: '3Sum',
                titleSlug: '3sum',
                difficulty: 'Medium',
                topicTags: [{ name: 'Two Pointers' }],
              },
            },
          },
        });
      }
      return jsonResponse({
        data: {
          question: {
            questionFrontendId: '15',
            title: '3Sum',
            titleSlug: '3sum',
            difficulty: 'Medium',
            topicTags: [{ name: 'Two Pointers' }, { name: 'Sorting' }],
          },
        },
      });
    });

    const adapter = new LeetCodeAdapter({ apiOptions: { fetchImpl: mockFetch } });
    const metadata = await adapter.extractProblemMetadata(
      'https://leetcode.com/submissions/detail/123456/',
    );

    expect(metadata?.problemId).toBe('15');
    expect(metadata?.title).toBe('3Sum');
    expect(metadata?.slug).toBe('3sum');
    expect(metadata?.difficulty).toBe('medium');
    expect(metadata?.topics).toEqual(['Two Pointers', 'Sorting']);
  });
});
