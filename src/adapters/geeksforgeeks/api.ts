import { AppError } from '@/utils/errors';
import { parseGfgProblemMetadataResponse } from './parser';
import type { ParsedGfgMetadata } from './types';

export const GFG_PRACTICE_API_BASE = 'https://practiceapi.geeksforgeeks.org/api/latest/problems';

export interface GfgApiOptions {
  fetchImpl?: typeof fetch;
}

/**
 * Best-effort lookup of GeeksforGeeks problem metadata from `practiceapi`.
 * Note: GFG does not offer an official public API; endpoint paths and schemas
 * may change over time. Failures degrade gracefully to `__NEXT_DATA__` or URL
 * metadata without fabricating fields.
 */
export async function fetchGfgProblemMetadata(
  slug: string,
  options?: GfgApiOptions,
): Promise<ParsedGfgMetadata | null> {
  const cleanSlug = slug.trim();
  if (!cleanSlug) {
    return null;
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new AppError('NETWORK_ERROR', 'Fetch API is unavailable in this environment.');
  }

  const url = `${GFG_PRACTICE_API_BASE}/${encodeURIComponent(cleanSlug)}/`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    throw new AppError('NETWORK_ERROR', 'Failed to reach GeeksforGeeks problem API.', {
      recoverable: true,
      cause: error,
    });
  }

  if (response.status === 401 || response.status === 403) {
    throw new AppError(
      'AUTH_REQUIRED',
      `GeeksforGeeks authentication required or access denied (HTTP ${response.status}).`,
      { recoverable: true },
    );
  }

  if (!response.ok) {
    throw new AppError(
      'NETWORK_ERROR',
      `GeeksforGeeks metadata API returned HTTP ${response.status}.`,
      { recoverable: response.status >= 500 || response.status === 429 },
    );
  }

  try {
    const json = (await response.json()) as unknown;
    return parseGfgProblemMetadataResponse(json);
  } catch (error) {
    throw new AppError('NETWORK_ERROR', 'Invalid JSON returned from GeeksforGeeks metadata API.', {
      recoverable: true,
      cause: error,
    });
  }
}
