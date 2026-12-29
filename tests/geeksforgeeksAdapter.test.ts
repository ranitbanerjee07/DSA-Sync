import { describe, expect, it, vi } from 'vitest';
import { GeeksforGeeksAdapter, isSyncableSubmission } from '@/adapters';
import {
  extractGfgMetadataFromNextData,
  isGfgCompileRunUrl,
  isGfgProblemMetaUrl,
  isGfgResultUrl,
  isGfgSubmitUrl,
  isSupportedGeeksforGeeksPage,
  mapGfgDifficulty,
  mapGfgVerdict,
  parseGfgProblemMetadataResponse,
  parseGfgResultResponse,
  parseGfgSubmitRequestBody,
  parseGfgSubmitResponse,
} from '@/adapters/geeksforgeeks/parser';
import { GFG_BRIDGE_CHANNEL } from '@/adapters/geeksforgeeks/types';

function createMockWindow(href = 'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1') {
  const listeners = new Map<string, Set<(event: MessageEvent) => void>>();
  const mockWindow: {
    location: { href: string; origin: string };
    addEventListener(type: string, cb: (event: MessageEvent) => void): void;
    removeEventListener(type: string, cb: (event: MessageEvent) => void): void;
    dispatchMessage(data: unknown, source?: unknown): void;
  } = {
    location: { href, origin: 'https://www.geeksforgeeks.org' },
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

describe('GeeksforGeeks parsers', () => {
  it('supports problem pages including legacy practice domain and rejects non-problem pages', () => {
    expect(
      isSupportedGeeksforGeeksPage(
        'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1',
      ),
    ).toBe(true);
    expect(
      isSupportedGeeksforGeeksPage(
        'https://practice.geeksforgeeks.org/problems/subarray-with-given-sum/0',
      ),
    ).toBe(true);
    expect(isSupportedGeeksforGeeksPage('https://www.geeksforgeeks.org/explore')).toBe(false);
    expect(isSupportedGeeksforGeeksPage('https://www.geeksforgeeks.org/dsa/arrays/')).toBe(false);
    expect(isSupportedGeeksforGeeksPage('https://example.com/problems/foo/1')).toBe(false);
  });

  it('classifies submit, result, metadata, and compile/run endpoints cleanly', () => {
    expect(
      isGfgSubmitUrl('https://practiceapi.geeksforgeeks.org/api/latest/problems/submission/submit/'),
    ).toBe(true);
    expect(
      isGfgResultUrl(
        'https://practiceapi.geeksforgeeks.org/api/latest/problems/submission/submit/result/',
      ),
    ).toBe(true);
    expect(
      isGfgSubmitUrl(
        'https://practiceapi.geeksforgeeks.org/api/latest/problems/submission/submit/result/',
      ),
    ).toBe(false);
    expect(
      isGfgCompileRunUrl(
        'https://practiceapi.geeksforgeeks.org/api/latest/problems/submission/compile/',
      ),
    ).toBe(true);
    expect(
      isGfgSubmitUrl(
        'https://practiceapi.geeksforgeeks.org/api/latest/problems/submission/compile/',
      ),
    ).toBe(false);
    expect(
      isGfgProblemMetaUrl(
        'https://practiceapi.geeksforgeeks.org/api/latest/problems/kadanes-algorithm-1587115620/',
      ),
    ).toBe(true);
  });

  it('maps difficulty tiers accurately', () => {
    expect(mapGfgDifficulty('School')).toBe('easy');
    expect(mapGfgDifficulty('Basic')).toBe('easy');
    expect(mapGfgDifficulty('Easy')).toBe('easy');
    expect(mapGfgDifficulty('Medium')).toBe('medium');
    expect(mapGfgDifficulty('Hard')).toBe('hard');
    expect(mapGfgDifficulty(null)).toBe('unknown');
  });

  it('distinguishes delayed pending states, Accepted, and failed verdicts honestly', () => {
    // Pending / queued responses must return null.
    expect(mapGfgVerdict({ status: 'PENDING' })).toBeNull();
    expect(mapGfgVerdict({ status: 'IN_QUEUE' })).toBeNull();
    expect(mapGfgVerdict({ status: 'SUCCESS', is_final: false })).toBeNull();
    expect(mapGfgVerdict({ status: 'SUCCESS' })).toBeNull();

    // Critical: status SUCCESS with view_mode wrong must NOT be marked Accepted!
    expect(mapGfgVerdict({ status: 'SUCCESS', view_mode: 'wrong' })).toBe('wrong_answer');
    expect(mapGfgVerdict({ status: 'SUCCESS', view_mode: 'correct' })).toBe('accepted');
    expect(mapGfgVerdict({ correct: true })).toBe('accepted');
    expect(mapGfgVerdict({ error_code: 1, status: 'FAILED' })).toBe('compile_error');
    expect(mapGfgVerdict({ status: 'Runtime Error' })).toBe('runtime_error');
    expect(mapGfgVerdict({ status: 'Time Limit Exceeded' })).toBe('time_limit_exceeded');
  });

  it('parses JSON and URL-encoded submit request bodies', () => {
    const jsonParsed = parseGfgSubmitRequestBody(
      JSON.stringify({
        user_code: 'class Solution { public: int solve() { return 1; } };',
        language: 'cpp',
        problem_id: 12345,
        slug: 'kadanes-algorithm-1587115620',
      }),
    );
    expect(jsonParsed.userCode).toContain('int solve()');
    expect(jsonParsed.languageRaw).toBe('cpp');
    expect(jsonParsed.problemId).toBe('12345');

    const formParams = new URLSearchParams({
      code: 'def solve(): return 1',
      lang: 'python3',
      pid: '999',
    });
    const formParsed = parseGfgSubmitRequestBody(formParams.toString());
    expect(formParsed.userCode).toBe('def solve(): return 1');
    expect(formParsed.languageRaw).toBe('python3');
    expect(formParsed.problemId).toBe('999');

    expect(parseGfgSubmitResponse({ results: { submission_id: 'sub-77' } })).toEqual({
      submissionId: 'sub-77',
    });
  });

  it('parses result payloads and metadata responses (including __NEXT_DATA__)', () => {
    const result = parseGfgResultResponse({
      status: 'SUCCESS',
      view_mode: 'correct',
      results: {
        submission_id: '9001',
        problem_id: '701210',
        user_code: 'class Solution {}',
        language: 'java',
        time: '0.14',
        memory: '42000',
      },
    });
    expect(result?.verdict).toBe('accepted');
    expect(result?.submissionId).toBe('9001');
    expect(result?.userCode).toBe('class Solution {}');
    expect(result?.metrics.runtimeDisplay).toBe('0.14 s');
    expect(result?.metrics.memoryDisplay).toBe('42000 KB');

    const meta = parseGfgProblemMetadataResponse({
      results: {
        id: 701210,
        problem_name: "Kadane's Algorithm",
        slug: 'kadanes-algorithm-1587115620',
        problem_level: 'Medium',
        topic_tags: ['Arrays', { name: 'Dynamic Programming' }],
      },
    });
    expect(meta?.problemId).toBe('701210');
    expect(meta?.difficulty).toBe('medium');
    expect(meta?.topics).toEqual(['Arrays', 'Dynamic Programming']);

    const nextMeta = extractGfgMetadataFromNextData(
      JSON.stringify({
        props: {
          pageProps: {
            initialState: {
              problemData: {
                id: 701210,
                problem_name: "Kadane's Algorithm",
                slug: 'kadanes-algorithm-1587115620',
                difficulty: 'Medium',
                tags: { topic_tags: ['Arrays'] },
              },
            },
          },
        },
      }),
    );
    expect(nextMeta?.title).toBe("Kadane's Algorithm");
    expect(nextMeta?.topics).toEqual(['Arrays']);
  });
});

describe('GeeksforGeeksAdapter lifecycle & edge cases', () => {
  const problemUrl = 'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1';
  const slug = 'kadanes-algorithm-1587115620';

  it('captures Accepted submission and falls back to exact intercepted submit POST payload when result omits code', async () => {
    const mockWin = createMockWindow(problemUrl);
    const exactCode = 'class Solution { public: long long maxSubarraySum(vector<int>& arr) { return 0; } };';
    const adapter = new GeeksforGeeksAdapter({
      windowTarget: mockWin,
      apiOptions: {
        fetchImpl: vi.fn(async () =>
          jsonResponse({
            results: {
              id: 701210,
              problem_name: "Kadane's Algorithm",
              slug,
              problem_level: 'Medium',
              topic_tags: ['Arrays', 'Dynamic Programming'],
            },
          }),
        ),
      },
    });

    const events: Array<{ type: string; verdict: string }> = [];
    adapter.onSubmissionEvent((e) => events.push(e));
    adapter.start();

    // Foreign event source must be ignored.
    mockWin.dispatchMessage(
      {
        channel: GFG_BRIDGE_CHANNEL,
        type: 'GFG_SUBMISSION_RESULT',
        payload: { submissionId: '1', slug, verdict: 'accepted' },
      },
      {},
    );
    expect(events).toHaveLength(0);

    mockWin.dispatchMessage({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_SUBMIT_INITIATED',
      payload: {
        submissionId: 'gfg-101',
        slug,
        problemId: '701210',
        userCode: exactCode,
        languageRaw: 'cpp',
        timestamp: '2026-12-29T10:20:00.000Z',
      },
    });

    const resultMsg = {
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_SUBMISSION_RESULT',
      payload: {
        submissionId: 'gfg-101',
        slug,
        problemId: '701210',
        verdict: 'accepted',
        userCode: null,
        languageRaw: 'cpp',
        runtimeDisplay: '0.12 s',
        memoryDisplay: null,
        timestamp: '2026-12-29T10:20:03.000Z',
      },
    };
    // Duplicate final result polling must only emit once.
    mockWin.dispatchMessage(resultMsg);
    mockWin.dispatchMessage(resultMsg);

    expect(events).toHaveLength(2);
    expect(events[1]?.verdict).toBe('accepted');

    const normalized = await adapter.buildNormalizedSubmission({
      url: problemUrl,
      submissionId: 'gfg-101',
    });

    expect(normalized?.problemId).toBe('701210');
    expect(normalized?.title).toBe("Kadane's Algorithm");
    expect(normalized?.difficulty).toBe('medium');
    expect(normalized?.language).toBe('cpp');
    expect(normalized?.verdict).toBe('accepted');
    expect(normalized?.sourceCode).toBe(exactCode);
    expect(normalized?.codeProvenance).toBe('intercepted_submit_body');
    expect(normalized?.topics).toEqual(['Arrays', 'Dynamic Programming']);
    expect(isSyncableSubmission(normalized!)).toBe(true);

    adapter.stop();
  });

  it('prefers server-returned code over intercepted submit payload when available', async () => {
    const mockWin = createMockWindow(problemUrl);
    const serverCode = 'class Solution:\n    def maxSubArraySum(self, arr): return 1';
    const adapter = new GeeksforGeeksAdapter({
      windowTarget: mockWin,
      apiOptions: { fetchImpl: vi.fn(async () => jsonResponse({}, 404)) },
    });
    adapter.start();

    mockWin.dispatchMessage({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_PROBLEM_META',
      payload: {
        problemId: '701210',
        title: "Kadane's Algorithm",
        slug,
        difficulty: 'medium',
        topics: ['Arrays'],
      },
    });
    mockWin.dispatchMessage({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_SUBMIT_INITIATED',
      payload: {
        submissionId: 'gfg-202',
        slug,
        problemId: '701210',
        userCode: '# local copy',
        languageRaw: 'python3',
        timestamp: '2026-12-29T10:25:00.000Z',
      },
    });
    mockWin.dispatchMessage({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_SUBMISSION_RESULT',
      payload: {
        submissionId: 'gfg-202',
        slug,
        problemId: '701210',
        verdict: 'accepted',
        userCode: serverCode,
        languageRaw: 'python3',
        runtimeDisplay: '0.35 s',
        memoryDisplay: null,
        timestamp: '2026-12-29T10:25:03.000Z',
      },
    });

    const normalized = await adapter.buildNormalizedSubmission({
      url: problemUrl,
      submissionId: 'gfg-202',
    });
    expect(normalized?.sourceCode).toBe(serverCode);
    expect(normalized?.codeProvenance).toBe('server_submission_api');
    expect(isSyncableSubmission(normalized!)).toBe(true);

    adapter.stop();
  });

  it('handles failed verdicts, missing code, and auth errors honestly', async () => {
    const mockWin = createMockWindow(problemUrl);
    const adapter = new GeeksforGeeksAdapter({
      windowTarget: mockWin,
      apiOptions: { fetchImpl: vi.fn(async () => jsonResponse({}, 401)) },
    });
    adapter.start();

    mockWin.dispatchMessage({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_AUTH_ERROR',
      payload: {
        status: 401,
        endpoint: 'https://practiceapi.geeksforgeeks.org/api/latest/problems/submission/submit/',
        timestamp: '2026-12-29T10:30:00.000Z',
      },
    });
    expect(adapter.getLastAuthError()).toMatch(/authentication required/i);

    mockWin.dispatchMessage({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_SUBMISSION_RESULT',
      payload: {
        submissionId: 'gfg-303',
        slug,
        problemId: null,
        verdict: 'wrong_answer',
        userCode: null,
        languageRaw: 'java',
        runtimeDisplay: null,
        memoryDisplay: null,
        timestamp: '2026-12-29T10:31:00.000Z',
      },
    });

    const normalized = await adapter.buildNormalizedSubmission({
      url: problemUrl,
      submissionId: 'gfg-303',
    });
    expect(normalized?.verdict).toBe('wrong_answer');
    expect(normalized?.sourceCode).toBeNull();
    expect(normalized?.codeProvenance).toBeNull();
    expect(isSyncableSubmission(normalized!)).toBe(false);

    adapter.stop();
  });
});
