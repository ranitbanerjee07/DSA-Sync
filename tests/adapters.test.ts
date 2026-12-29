import { describe, expect, it } from 'vitest';
import {
  CodeforcesAdapter,
  GeeksforGeeksAdapter,
  LeetCodeAdapter,
  createDefaultAdapterRegistry,
} from '@/adapters';
import type { PlatformAdapter } from '@/types';

const REQUIRED_METHODS: ReadonlyArray<keyof PlatformAdapter> = [
  'matchesPlatform',
  'isSupportedProblemPage',
  'extractProblemMetadata',
  'onSubmissionEvent',
  'detectSubmissionVerdict',
  'identifyLanguage',
  'retrieveSubmittedCode',
  'buildNormalizedSubmission',
];

describe('PlatformAdapter contract & registry', () => {
  const registry = createDefaultAdapterRegistry();
  const adapters = registry.getAll();

  it('registers all three coding platforms', () => {
    expect(adapters).toHaveLength(3);
    expect(registry.getById('leetcode')).toBeInstanceOf(LeetCodeAdapter);
    expect(registry.getById('codeforces')).toBeInstanceOf(CodeforcesAdapter);
    expect(registry.getById('geeksforgeeks')).toBeInstanceOf(GeeksforGeeksAdapter);
  });

  it('implements the complete PlatformAdapter interface on every adapter', () => {
    for (const adapter of adapters) {
      expect(typeof adapter.id).toBe('string');
      expect(typeof adapter.displayName).toBe('string');
      for (const method of REQUIRED_METHODS) {
        expect(typeof adapter[method]).toBe('function');
      }
    }
  });

  it('identifies platforms accurately and rejects unsupported domains', () => {
    expect(registry.resolvePlatform('https://leetcode.com/explore/')?.id).toBe('leetcode');
    expect(registry.resolvePlatform('https://www.leetcode.com/problems/two-sum/')?.id).toBe(
      'leetcode',
    );
    expect(registry.resolvePlatform('https://codeforces.com/contests')?.id).toBe('codeforces');
    expect(registry.resolvePlatform('https://www.geeksforgeeks.org/explore')?.id).toBe(
      'geeksforgeeks',
    );
    expect(registry.resolvePlatform('https://github.com/octocat')?.id).toBeUndefined();
    expect(registry.resolvePlatform('not-a-valid-url')).toBeNull();
  });

  it('resolves supported problem pages vs non-problem pages on each platform', () => {
    expect(
      registry.resolveProblemAdapter('https://leetcode.com/problems/two-sum/description/')?.id,
    ).toBe('leetcode');
    expect(registry.resolveProblemAdapter('https://leetcode.com/problemset/')).toBeNull();

    expect(
      registry.resolveProblemAdapter('https://codeforces.com/problemset/problem/1900/A')?.id,
    ).toBe('codeforces');
    expect(
      registry.resolveProblemAdapter('https://codeforces.com/contest/1899/problem/C')?.id,
    ).toBe('codeforces');
    expect(
      registry.resolveProblemAdapter('https://codeforces.com/gym/102951/problem/A')?.id,
    ).toBe('codeforces');
    expect(registry.resolveProblemAdapter('https://codeforces.com/profile/tourist')).toBeNull();

    expect(
      registry.resolveProblemAdapter(
        'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1',
      )?.id,
    ).toBe('geeksforgeeks');
    expect(registry.resolveProblemAdapter('https://www.geeksforgeeks.org/dsa/arrays/')).toBeNull();
  });

  it('returns honest unavailable fields without fake accepted verdicts or source code', async () => {
    const cases = [
      {
        adapter: new LeetCodeAdapter(),
        url: 'https://leetcode.com/problems/two-sum/',
        expectedSlug: 'two-sum',
        expectedProblemId: null,
      },
      {
        adapter: new CodeforcesAdapter(),
        url: 'https://codeforces.com/contest/1899/problem/c',
        expectedSlug: '1899C',
        expectedProblemId: '1899C',
      },
      {
        adapter: new GeeksforGeeksAdapter(),
        url: 'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1',
        expectedSlug: 'kadanes-algorithm-1587115620',
        expectedProblemId: null,
      },
    ] as const;

    for (const c of cases) {
      const metadata = await c.adapter.extractProblemMetadata(c.url);
      expect(metadata).not.toBeNull();
      expect(metadata?.platform).toBe(c.adapter.id);
      expect(metadata?.slug).toBe(c.expectedSlug);
      expect(metadata?.problemId).toBe(c.expectedProblemId);
      expect(metadata?.difficulty).toBe('unknown');
      expect(metadata?.topics).toEqual([]);
      expect(metadata?.rating).toBeNull();

      expect(await c.adapter.detectSubmissionVerdict('123')).toBe('not_detected');
      expect(await c.adapter.retrieveSubmittedCode('123')).toBeNull();

      const submission = await c.adapter.buildNormalizedSubmission({
        url: c.url,
        languageRaw: 'GNU C++20',
      });
      expect(submission).not.toBeNull();
      expect(submission?.platform).toBe(c.adapter.id);
      expect(submission?.verdict).toBe('not_detected');
      expect(submission?.sourceCode).toBeNull();
      expect(submission?.codeProvenance).toBeNull();
      expect(submission?.submissionTimestamp).toBeNull();
      expect(submission?.language).toBe('cpp');
      expect(submission?.fileExtension).toBe('cpp');
      expect(submission?.topics).toEqual([]);

      const unsubscribe = c.adapter.onSubmissionEvent(() => {});
      expect(typeof unsubscribe).toBe('function');
      unsubscribe();
    }
  });

  it('normalizes language names accurately across platforms', async () => {
    const adapter = new LeetCodeAdapter();
    expect(await adapter.identifyLanguage('python3')).toBe('python');
    expect(await adapter.identifyLanguage('GNU C++20 (64)')).toBe('cpp');
    expect(await adapter.identifyLanguage('Java 21')).toBe('java');
    expect(await adapter.identifyLanguage('TypeScript')).toBe('typescript');
    expect(await adapter.identifyLanguage('unknown-esoteric-lang')).toBeNull();
    expect(await adapter.identifyLanguage(null)).toBeNull();
  });

  it('returns null metadata and submission for non-problem URLs', async () => {
    const lc = new LeetCodeAdapter();
    expect(await lc.extractProblemMetadata('https://leetcode.com/problemset/')).toBeNull();
    expect(
      await lc.buildNormalizedSubmission({ url: 'https://leetcode.com/problemset/' }),
    ).toBeNull();
  });
});
