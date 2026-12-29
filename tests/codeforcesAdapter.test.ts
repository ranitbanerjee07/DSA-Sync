import { describe, expect, it, vi } from 'vitest';
import { CodeforcesAdapter, isSyncableSubmission } from '@/adapters';
import {
  buildCodeforcesSubmissionUrls,
  decodeHtmlEntities,
  extractProgramSourceFromHtml,
  isCloudflareChallengeHtml,
  mapCodeforcesRatingToDifficulty,
  mapCodeforcesVerdict,
  parseCodeforcesProblemRef,
  parseCodeforcesSubmissionRecord,
  parseCodeforcesSubmissionRef,
} from '@/adapters/codeforces/parser';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html' },
  });
}

describe('Codeforces parsers', () => {
  it('parses problemset, contest, gym, and submission URLs accurately', () => {
    expect(parseCodeforcesProblemRef('https://codeforces.com/problemset/problem/1900/A')).toEqual({
      contestId: '1900',
      index: 'A',
      problemId: '1900A',
      kind: 'problemset',
    });
    expect(parseCodeforcesProblemRef('https://codeforces.com/contest/1899/problem/c')).toEqual({
      contestId: '1899',
      index: 'C',
      problemId: '1899C',
      kind: 'contest',
    });
    expect(parseCodeforcesProblemRef('https://codeforces.com/gym/102951/problem/A')).toEqual({
      contestId: '102951',
      index: 'A',
      problemId: '102951A',
      kind: 'gym',
    });
    expect(parseCodeforcesProblemRef('https://codeforces.com/profile/tourist')).toBeNull();

    expect(parseCodeforcesSubmissionRef('https://codeforces.com/contest/1899/submission/234567')).toEqual({
      contestId: '1899',
      submissionId: '234567',
      kind: 'contest',
    });
    expect(parseCodeforcesSubmissionRef('https://codeforces.com/gym/102951/submission/999')).toEqual({
      contestId: '102951',
      submissionId: '999',
      kind: 'gym',
    });
    expect(parseCodeforcesSubmissionRef('https://codeforces.com/problemset/submission/4/12345')).toEqual({
      contestId: '4',
      submissionId: '12345',
      kind: 'problemset',
    });
  });

  it('builds gym-first URLs for gym contests and contest-first otherwise', () => {
    expect(buildCodeforcesSubmissionUrls('102951', '999', 'gym')[0]).toBe(
      'https://codeforces.com/gym/102951/submission/999',
    );
    expect(buildCodeforcesSubmissionUrls('1899', '234', 'contest')[0]).toBe(
      'https://codeforces.com/contest/1899/submission/234',
    );
  });

  it('maps all required Codeforces verdict enums honestly', () => {
    expect(mapCodeforcesVerdict('OK')).toBe('accepted');
    expect(mapCodeforcesVerdict('WRONG_ANSWER')).toBe('wrong_answer');
    expect(mapCodeforcesVerdict('COMPILATION_ERROR')).toBe('compile_error');
    expect(mapCodeforcesVerdict('RUNTIME_ERROR')).toBe('runtime_error');
    expect(mapCodeforcesVerdict('TIME_LIMIT_EXCEEDED')).toBe('time_limit_exceeded');
    expect(mapCodeforcesVerdict('TESTING')).toBe('not_detected');
    expect(mapCodeforcesVerdict('MEMORY_LIMIT_EXCEEDED')).toBe('unknown');
    expect(mapCodeforcesVerdict(undefined)).toBe('not_detected');
  });

  it('maps numeric ratings to difficulty bands while preserving unknown', () => {
    expect(mapCodeforcesRatingToDifficulty(800)).toBe('easy');
    expect(mapCodeforcesRatingToDifficulty(1199)).toBe('easy');
    expect(mapCodeforcesRatingToDifficulty(1200)).toBe('medium');
    expect(mapCodeforcesRatingToDifficulty(1800)).toBe('medium');
    expect(mapCodeforcesRatingToDifficulty(1900)).toBe('hard');
    expect(mapCodeforcesRatingToDifficulty(null)).toBe('unknown');
  });

  it('extracts exact source code and decodes HTML entities from #program-source-text', () => {
    const html = `
      <html><body>
        <pre id="program-source-text" class="prettyprint linenums">#include &lt;iostream&gt;
int main() {
    std::cout &lt;&lt; &quot;a &amp; b&#39;s&quot; &lt;&lt; &#x27;\\n&#x27;;
}</pre>
      </body></html>
    `;
    const code = extractProgramSourceFromHtml(html);
    expect(code).toContain('#include <iostream>');
    expect(code).toContain('std::cout << "a & b\'s" << \'\\n\';');
    expect(decodeHtmlEntities('&lt;div&gt;&amp;&quot;&#65;&lt;/div&gt;')).toBe('<div>&"A</div>');
  });

  it('detects Cloudflare challenge HTML and refuses to parse fake code', () => {
    const cfHtml = '<html><head><title>Just a moment...</title></head><body>__cf_chl_opt</body></html>';
    expect(isCloudflareChallengeHtml(cfHtml)).toBe(true);
    expect(extractProgramSourceFromHtml(cfHtml)).toBeNull();
  });

  it('parses official user.status submission records accurately', () => {
    const record = parseCodeforcesSubmissionRecord({
      id: 234567890,
      contestId: 1899,
      creationTimeSeconds: 1700000000,
      problem: {
        contestId: 1899,
        index: 'C',
        name: 'Yarik and Array',
        rating: 1100,
        tags: ['dp', 'greedy'],
      },
      programmingLanguage: 'GNU C++20 (64)',
      verdict: 'OK',
      timeConsumedMillis: 62,
      memoryConsumedBytes: 1572864,
    });

    expect(record?.submissionId).toBe('234567890');
    expect(record?.problemId).toBe('1899C');
    expect(record?.name).toBe('Yarik and Array');
    expect(record?.rating).toBe(1100);
    expect(record?.difficulty).toBe('easy');
    expect(record?.verdict).toBe('accepted');
    expect(record?.topics).toEqual(['dp', 'greedy']);
    expect(record?.metrics.runtimeDisplay).toBe('62 ms');
    expect(record?.metrics.memoryDisplay).toBe('1536 KB');
    expect(record?.submissionTimestamp).toBe('2023-11-14T22:13:20.000Z');
  });
});

describe('CodeforcesAdapter end-to-end (mocked API & HTML)', () => {
  it('normalizes an Accepted contest submission with Tier 1 HTML source retrieval', async () => {
    const expectedCode = '#include <iostream>\nint main() { std::cout << 42; }\n';
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/user.status')) {
        return jsonResponse({
          status: 'OK',
          result: [
            {
              id: 555001,
              contestId: 1899,
              creationTimeSeconds: 1700000000,
              problem: {
                contestId: 1899,
                index: 'C',
                name: 'Yarik and Array',
                rating: 1100,
                tags: ['dp', 'greedy'],
              },
              programmingLanguage: 'GNU C++20 (64)',
              verdict: 'OK',
              timeConsumedMillis: 46,
              memoryConsumedBytes: 1024000,
            },
          ],
        });
      }
      if (url.includes('/api/contest.standings')) {
        return jsonResponse({
          status: 'OK',
          result: {
            problems: [
              { contestId: 1899, index: 'C', name: 'Yarik and Array', rating: 1100, tags: ['dp', 'greedy'] },
            ],
          },
        });
      }
      if (url.includes('/contest/1899/submission/555001')) {
        return htmlResponse(
          `<pre id="program-source-text">#include &lt;iostream&gt;\nint main() { std::cout &lt;&lt; 42; }\n</pre>`,
        );
      }
      return htmlResponse('', 404);
    });

    const adapter = new CodeforcesAdapter({
      handleOverride: 'test_user',
      apiOptions: { fetchImpl: mockFetch, minIntervalMs: 0 },
    });

    const sub = await adapter.buildNormalizedSubmission({
      url: 'https://codeforces.com/contest/1899/problem/C',
      submissionId: '555001',
    });

    expect(sub).not.toBeNull();
    expect(sub?.problemId).toBe('1899C');
    expect(sub?.title).toBe('Yarik and Array');
    expect(sub?.rating).toBe(1100);
    expect(sub?.difficulty).toBe('easy');
    expect(sub?.language).toBe('cpp');
    expect(sub?.fileExtension).toBe('cpp');
    expect(sub?.verdict).toBe('accepted');
    expect(sub?.sourceCode).toBe(expectedCode);
    expect(sub?.codeProvenance).toBe('server_submission_page');
    expect(sub?.topics).toEqual(['dp', 'greedy']);
    expect(isSyncableSubmission(sub!)).toBe(true);
  });

  it('falls back to pending submit-form snapshot when Cloudflare blocks HTML fetch', async () => {
    const exactCode = 'print(sum(map(int, input().split())))\n';
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/user.status')) {
        return jsonResponse({
          status: 'OK',
          result: [
            {
              id: 777001,
              contestId: 4,
              creationTimeSeconds: 1700000100,
              problem: { contestId: 4, index: 'A', name: 'Watermelon', rating: 800, tags: ['math'] },
              programmingLanguage: 'Python 3',
              verdict: 'OK',
              timeConsumedMillis: 30,
              memoryConsumedBytes: 512000,
            },
          ],
        });
      }
      if (url.includes('/api/contest.standings')) {
        return jsonResponse({
          status: 'OK',
          result: { problems: [{ contestId: 4, index: 'A', name: 'Watermelon', rating: 800, tags: ['math'] }] },
        });
      }
      // Cloudflare challenge response.
      return htmlResponse('<title>Just a moment...</title>__cf_chl_opt', 403);
    });

    const adapter = new CodeforcesAdapter({
      handleOverride: 'test_user',
      apiOptions: { fetchImpl: mockFetch, minIntervalMs: 0 },
    });
    adapter.addPendingSnapshot({
      contestId: '4',
      index: 'A',
      problemId: '4A',
      sourceCode: exactCode,
      languageRaw: 'Python 3',
      capturedAt: new Date().toISOString(),
      capturedAtMs: Date.now(),
    });

    const emitted: Array<{ verdict: string; submissionId: string | null }> = [];
    adapter.onSubmissionEvent((e) => emitted.push(e));

    // Poll twice to confirm duplicate suppression.
    await adapter.pollUserStatusOnce();
    await adapter.pollUserStatusOnce();
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({ verdict: 'accepted', submissionId: '777001' });

    const sub = await adapter.buildNormalizedSubmission({
      url: 'https://codeforces.com/problemset/problem/4/A',
      submissionId: '777001',
    });

    expect(sub?.sourceCode).toBe(exactCode);
    expect(sub?.codeProvenance).toBe('submit_form_snapshot');
    expect(sub?.verdict).toBe('accepted');
    expect(isSyncableSubmission(sub!)).toBe(true);
  });

  it('handles failed verdicts (WA/CE/RE/TLE) honestly and gym submissions without ratings', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/user.status')) {
        return jsonResponse({
          status: 'OK',
          result: [
            {
              id: 888001,
              contestId: 102951,
              creationTimeSeconds: 1700000200,
              problem: { contestId: 102951, index: 'A', name: 'Maximum Distance', tags: [] },
              programmingLanguage: 'GNU C++17',
              verdict: 'WRONG_ANSWER',
              timeConsumedMillis: 15,
              memoryConsumedBytes: 256000,
            },
          ],
        });
      }
      if (url.includes('/api/contest.standings')) {
        return jsonResponse({ status: 'FAILED', comment: 'Private' }, 400);
      }
      return htmlResponse('', 404);
    });

    const adapter = new CodeforcesAdapter({
      handleOverride: 'test_user',
      apiOptions: { fetchImpl: mockFetch, minIntervalMs: 0 },
    });

    const sub = await adapter.buildNormalizedSubmission({
      url: 'https://codeforces.com/gym/102951/problem/A',
      submissionId: '888001',
    });

    expect(sub?.problemId).toBe('102951A');
    expect(sub?.url).toBe('https://codeforces.com/gym/102951/problem/A');
    expect(sub?.rating).toBeNull();
    expect(sub?.difficulty).toBe('unknown');
    expect(sub?.verdict).toBe('wrong_answer');
    expect(sub?.sourceCode).toBeNull();
    expect(isSyncableSubmission(sub!)).toBe(false);
  });
});
