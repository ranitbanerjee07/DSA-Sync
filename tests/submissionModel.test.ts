import { describe, expect, it } from 'vitest';
import {
  createNormalizedSubmission,
  getMissingSyncFields,
  isSyncableSubmission,
} from '@/adapters';
import { normalizeLanguage } from '@/config/languages';

describe('Normalized Submission model', () => {
  it('fills unavailable fields honestly with null, unknown, not_detected, and empty arrays', () => {
    const sub = createNormalizedSubmission({
      platform: 'leetcode',
      url: 'https://leetcode.com/problems/two-sum/',
    });

    expect(sub.platform).toBe('leetcode');
    expect(sub.problemId).toBeNull();
    expect(sub.title).toBeNull();
    expect(sub.slug).toBeNull();
    expect(sub.url).toBe('https://leetcode.com/problems/two-sum/');
    expect(sub.difficulty).toBe('unknown');
    expect(sub.language).toBeNull();
    expect(sub.languageRaw).toBeNull();
    expect(sub.fileExtension).toBeNull();
    expect(sub.submissionId).toBeNull();
    expect(sub.verdict).toBe('not_detected');
    expect(sub.sourceCode).toBeNull();
    expect(sub.codeProvenance).toBeNull();
    expect(sub.submissionTimestamp).toBeNull();
    expect(sub.topics).toEqual([]);
    expect(sub.rating).toBeNull();
    expect(sub.metrics).toBeNull();
    expect(sub.problemStatement).toBeNull();
  });

  it('deduplicates topics case-insensitively and preserves source provenance only when code exists', () => {
    const withoutCode = createNormalizedSubmission({
      platform: 'codeforces',
      url: 'https://codeforces.com/contest/1899/problem/C',
      codeProvenance: 'server_submission_page',
      topics: ['  dp ', 'DP', 'greedy', '', 'Greedy'],
    });
    expect(withoutCode.codeProvenance).toBeNull();
    expect(withoutCode.topics).toEqual(['dp', 'greedy']);

    const withCode = createNormalizedSubmission({
      platform: 'codeforces',
      url: 'https://codeforces.com/contest/1899/problem/C',
      sourceCode: '#include <iostream>\nint main() {}',
      codeProvenance: 'server_submission_page',
    });
    expect(withCode.codeProvenance).toBe('server_submission_page');
  });

  it('marks incomplete submissions as not syncable and reports missing fields accurately', () => {
    const partial = createNormalizedSubmission({
      platform: 'geeksforgeeks',
      url: 'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1',
      title: 'Kadanes Algorithm',
      slug: 'kadanes-algorithm-1587115620',
      languageRaw: 'java',
    });

    expect(isSyncableSubmission(partial)).toBe(false);
    expect(getMissingSyncFields(partial)).toEqual([
      'problemId',
      'submissionId',
      'verdict:accepted',
      'sourceCode',
      'submissionTimestamp',
    ]);
  });

  it('accepts a complete accepted submission as syncable', () => {
    const complete = createNormalizedSubmission({
      platform: 'leetcode',
      problemId: '1',
      title: 'Two Sum',
      slug: 'two-sum',
      url: 'https://leetcode.com/problems/two-sum/',
      difficulty: 'easy',
      languageRaw: 'python3',
      submissionId: '123456789',
      verdict: 'accepted',
      sourceCode: 'class Solution:\n    pass',
      codeProvenance: 'server_submission_api',
      submissionTimestamp: '2026-12-29T10:00:00.000Z',
      topics: ['Array', 'Hash Table'],
    });

    expect(getMissingSyncFields(complete)).toEqual([]);
    expect(isSyncableSubmission(complete)).toBe(true);
    expect(complete.language).toBe('python');
    expect(complete.fileExtension).toBe('py');
  });

  it('handles language normalization cleanly for versioned compiler strings', () => {
    expect(normalizeLanguage('GNU C++20 (64)')?.canonical).toBe('cpp');
    expect(normalizeLanguage('PyPy 3-64')?.extension).toBe('py');
    expect(normalizeLanguage('Node.js')?.extension).toBe('js');
    expect(normalizeLanguage('Rust 2021')?.canonical).toBe('rust');
    expect(normalizeLanguage('')).toBeNull();
  });
});
