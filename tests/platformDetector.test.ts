import { describe, expect, it } from 'vitest';
import {
  buildRepositoryUrl,
  detectPlatformFromUrl,
  detectProblemContextFromUrl,
} from '@/utils/platformDetector';

describe('platformDetector', () => {
  it('detects supported platforms accurately', () => {
    expect(detectPlatformFromUrl('https://leetcode.com/problems/two-sum/')).toBe('leetcode');
    expect(detectPlatformFromUrl('https://codeforces.com/contest/1900/problem/A')).toBe('codeforces');
    expect(
      detectPlatformFromUrl('https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1'),
    ).toBe('geeksforgeeks');
    expect(detectPlatformFromUrl('https://example.com/problems/two-sum')).toBeNull();
    expect(detectPlatformFromUrl('not-a-url')).toBeNull();
  });

  it('extracts honest URL-derived context without fabricating accepted verdicts', () => {
    const lc = detectProblemContextFromUrl('https://leetcode.com/problems/two-sum/description/');
    expect(lc).not.toBeNull();
    expect(lc?.platform).toBe('leetcode');
    expect(lc?.problemSlug).toBe('two-sum');
    expect(lc?.title).toBe('Two Sum');
    expect(lc?.difficulty).toBe('unknown');
    expect(lc?.submissionStatus).toBe('not_detected');
    expect(lc?.submissionId).toBeNull();

    const cfContest = detectProblemContextFromUrl('https://codeforces.com/contest/1899/problem/c');
    expect(cfContest?.platform).toBe('codeforces');
    expect(cfContest?.problemId).toBe('1899C');

    const cfProblemset = detectProblemContextFromUrl(
      'https://codeforces.com/problemset/problem/4/A',
    );
    expect(cfProblemset?.problemId).toBe('4A');

    const gfg = detectProblemContextFromUrl(
      'https://www.geeksforgeeks.org/problems/kadanes-algorithm-1587115620/1',
    );
    expect(gfg?.platform).toBe('geeksforgeeks');
    expect(gfg?.title).toBe('Kadanes Algorithm');
    expect(gfg?.submissionStatus).toBe('not_detected');
  });

  it('returns null for non-problem pages', () => {
    expect(detectProblemContextFromUrl('https://leetcode.com/problemset/')).toBeNull();
    expect(detectProblemContextFromUrl('https://codeforces.com/profile/tourist')).toBeNull();
    expect(detectProblemContextFromUrl('https://www.geeksforgeeks.org/explore')).toBeNull();
  });

  it('builds safe GitHub repository URLs', () => {
    expect(buildRepositoryUrl('octocat', 'dsa-solutions')).toBe(
      'https://github.com/octocat/dsa-solutions',
    );
    expect(buildRepositoryUrl('  ', 'dsa')).toBeNull();
    expect(buildRepositoryUrl('bad owner', 'repo')).toBeNull();
  });
});
