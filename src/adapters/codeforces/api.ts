import { AppError } from '@/utils/errors';
import {
  isCloudflareChallengeHtml,
  parseCodeforcesProblem,
  parseCodeforcesSubmissionRecord,
} from './parser';
import type {
  CodeforcesContestStandingsResponseRaw,
  CodeforcesHtmlFetchResult,
  CodeforcesSubmissionRecord,
  CodeforcesUserStatusResponseRaw,
} from './types';

export const CODEFORCES_API_BASE = 'https://codeforces.com/api';

// Codeforces official limit is 5 req/sec; stay conservative (<= 0.5 req/sec).
const MIN_API_INTERVAL_MS = 2000;
let lastApiCallAt = 0;

export interface CodeforcesApiOptions {
  fetchImpl?: typeof fetch;
  minIntervalMs?: number;
}

async function waitForRateLimit(minIntervalMs: number): Promise<void> {
  if (minIntervalMs <= 0) {
    return;
  }
  const now = Date.now();
  const elapsed = now - lastApiCallAt;
  if (elapsed < minIntervalMs) {
    await new Promise((resolve) => setTimeout(resolve, minIntervalMs - elapsed));
  }
  lastApiCallAt = Date.now();
}

export async function fetchCodeforcesUserStatus(
  handle: string,
  count = 15,
  options?: CodeforcesApiOptions,
): Promise<CodeforcesSubmissionRecord[]> {
  const cleanHandle = handle.trim();
  if (!cleanHandle) {
    return [];
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new AppError('NETWORK_ERROR', 'Fetch API is unavailable in this environment.');
  }

  await waitForRateLimit(options?.minIntervalMs ?? MIN_API_INTERVAL_MS);

  const url = `${CODEFORCES_API_BASE}/user.status?handle=${encodeURIComponent(cleanHandle)}&from=1&count=${Math.max(1, Math.min(count, 50))}`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    throw new AppError('NETWORK_ERROR', 'Failed to reach Codeforces user.status API.', {
      recoverable: true,
      cause: error,
    });
  }

  if (!response.ok) {
    throw new AppError(
      'NETWORK_ERROR',
      `Codeforces user.status failed with HTTP ${response.status}.`,
      { recoverable: response.status >= 500 || response.status === 429 },
    );
  }

  const json = (await response.json()) as CodeforcesUserStatusResponseRaw;
  if (json.status !== 'OK' || !Array.isArray(json.result)) {
    throw new AppError(
      'NETWORK_ERROR',
      json.comment ? `Codeforces API error: ${json.comment}` : 'Invalid user.status response.',
      { recoverable: true },
    );
  }

  return json.result
    .map(parseCodeforcesSubmissionRecord)
    .filter((item): item is CodeforcesSubmissionRecord => item !== null);
}

export async function fetchCodeforcesContestProblem(
  contestId: string,
  index: string,
  options?: CodeforcesApiOptions,
): Promise<ReturnType<typeof parseCodeforcesProblem>> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return null;
  }

  await waitForRateLimit(options?.minIntervalMs ?? MIN_API_INTERVAL_MS);

  const url = `${CODEFORCES_API_BASE}/contest.standings?contestId=${encodeURIComponent(contestId)}&from=1&count=1`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    return null;
  }

  try {
    const json = (await response.json()) as CodeforcesContestStandingsResponseRaw;
    if (json.status !== 'OK' || !Array.isArray(json.result?.problems)) {
      return null;
    }
    const targetIndex = index.trim().toUpperCase();
    const matched = json.result.problems.find(
      (p) => p.index?.trim().toUpperCase() === targetIndex,
    );
    return parseCodeforcesProblem(matched ?? null);
  } catch {
    return null;
  }
}

/**
 * Fetches a Codeforces submission view page using the browser's own session
 * cookies (`credentials: 'include'`). Detects Cloudflare challenges and auth
 * walls honestly — never attempts to bypass CAPTCHAs or WAF protections.
 */
export async function fetchCodeforcesSubmissionHtml(
  url: string,
  options?: CodeforcesApiOptions,
): Promise<CodeforcesHtmlFetchResult> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return {
      ok: false,
      reason: 'network_error',
      message: 'Fetch API is unavailable in this environment.',
    };
  }

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
  } catch (error) {
    return {
      ok: false,
      reason: 'network_error',
      message: error instanceof Error ? error.message : 'Network request failed.',
    };
  }

  if (response.status === 404) {
    return {
      ok: false,
      reason: 'not_found',
      status: 404,
      message: 'Submission page not found.',
    };
  }

  const html = await response.text().catch(() => '');

  if (response.status === 403 || response.status === 503) {
    if (isCloudflareChallengeHtml(html)) {
      return {
        ok: false,
        reason: 'cloudflare_challenge',
        status: response.status,
        message: 'Cloudflare challenge blocked submission HTML fetch.',
      };
    }
    return {
      ok: false,
      reason: 'auth_required',
      status: response.status,
      message: `Access denied (HTTP ${response.status}). Sign in to view this submission.`,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      reason: 'network_error',
      status: response.status,
      message: `Submission page fetch failed with HTTP ${response.status}.`,
    };
  }

  if (isCloudflareChallengeHtml(html)) {
    return {
      ok: false,
      reason: 'cloudflare_challenge',
      status: response.status,
      message: 'Cloudflare challenge returned instead of submission page.',
    };
  }

  return { ok: true, html, url };
}
