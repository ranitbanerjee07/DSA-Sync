import { defaultAdapterRegistry, metadataToProblemContext } from '@/adapters';
import { extractCodeforcesMetadataFromUrl } from '@/adapters/codeforces/parser';
import { extractGeeksforGeeksMetadataFromUrl } from '@/adapters/geeksforgeeks/parser';
import { extractLeetCodeMetadataFromUrl } from '@/adapters/leetcode/parser';
import type { PlatformId, ProblemContext } from '@/types';

/**
 * Delegates platform identification to the shared AdapterRegistry.
 */
export function detectPlatformFromUrl(url: string): PlatformId | null {
  return defaultAdapterRegistry.resolvePlatform(url)?.id ?? null;
}

/**
 * Synchronous URL-only context detector backed by the platform adapter parsers.
 * Does NOT fetch platform APIs, scrape DOM, or fabricate verdicts/difficulty.
 */
export function detectProblemContextFromUrl(url: string): ProblemContext | null {
  const adapter = defaultAdapterRegistry.resolveProblemAdapter(url);
  if (!adapter) {
    return null;
  }

  const metadata =
    adapter.id === 'leetcode'
      ? extractLeetCodeMetadataFromUrl(url)
      : adapter.id === 'codeforces'
        ? extractCodeforcesMetadataFromUrl(url)
        : extractGeeksforGeeksMetadataFromUrl(url);

  if (!metadata) {
    return null;
  }

  return metadataToProblemContext(metadata, {
    submissionStatus: 'not_detected',
    submissionId: null,
  });
}

export function buildRepositoryUrl(owner: string, name: string): string | null {
  const cleanOwner = owner.trim();
  const cleanName = name.trim();
  if (!cleanOwner || !cleanName) {
    return null;
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(cleanOwner) || !/^[A-Za-z0-9_.-]+$/.test(cleanName)) {
    return null;
  }
  return `https://github.com/${cleanOwner}/${cleanName}`;
}
