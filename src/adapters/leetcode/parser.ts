import type { Difficulty, ProblemMetadata, SubmissionVerdict } from '@/types';
import { hasHostname, humanizeSlug, parseUrl } from '@/adapters/base/urlHelpers';
import {
  LEETCODE_BRIDGE_CHANNEL,
  type LeetCodeBridgeMessage,
  type LeetCodeCheckResponseRaw,
  type LeetCodeQuestionDataRaw,
  type LeetCodeSubmissionDetailsRaw,
  type LeetCodeTopicTag,
  type ParsedLeetCodeQuestion,
  type ParsedLeetCodeSubmissionDetails,
} from './types';

export const LEETCODE_HOSTS = ['leetcode.com', 'www.leetcode.com'] as const;

export function isLeetCodeUrl(url: string): boolean {
  return hasHostname(url, LEETCODE_HOSTS);
}

export function parseLeetCodeProblemSlug(url: string): string | null {
  if (!isLeetCodeUrl(url)) {
    return null;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const match = parsed.pathname.match(/^\/problems\/([^/]+)(?:\/|$)/);
  return match?.[1] ?? null;
}

/**
 * Extracts a numeric submission ID from either:
 * - /submissions/detail/123456789/
 * - /problems/two-sum/submissions/123456789/
 */
export function parseLeetCodeSubmissionIdFromUrl(url: string): string | null {
  if (!isLeetCodeUrl(url)) {
    return null;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const detailMatch = parsed.pathname.match(/^\/submissions\/detail\/(\d+)(?:\/|$)/);
  if (detailMatch?.[1]) {
    return detailMatch[1];
  }
  const problemSubMatch = parsed.pathname.match(/^\/problems\/[^/]+\/submissions\/(\d+)(?:\/|$)/);
  return problemSubMatch?.[1] ?? null;
}

export function isSupportedLeetCodePage(url: string): boolean {
  return parseLeetCodeProblemSlug(url) !== null || parseLeetCodeSubmissionIdFromUrl(url) !== null;
}

export function parseLeetCodeSlugFromSubmitUrl(url: string): string | null {
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const match = parsed.pathname.match(/^\/problems\/([^/]+)\/submit\/?$/);
  return match?.[1] ?? null;
}

export function parseLeetCodeSubmissionIdFromCheckUrl(url: string): string | null {
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const match = parsed.pathname.match(/^\/submissions\/detail\/(\d+)\/check\/?$/);
  return match?.[1] ?? null;
}

export function isLeetCodeRunCodeUrl(url: string): boolean {
  const parsed = parseUrl(url);
  if (!parsed) {
    return false;
  }
  return /\/interpret_solution\/?$/.test(parsed.pathname);
}

export function mapLeetCodeDifficulty(raw: string | null | undefined): Difficulty {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === 'easy') return 'easy';
  if (normalized === 'medium') return 'medium';
  if (normalized === 'hard') return 'hard';
  return 'unknown';
}

/**
 * Maps LeetCode submission status_msg / status_code to normalized verdict.
 * Official status_code mappings:
 *  10 = Accepted
 *  11 = Wrong Answer
 *  12 = Memory Limit Exceeded
 *  13 = Output Limit Exceeded
 *  14 = Time Limit Exceeded
 *  15 = Runtime Error
 *  20 = Compile Error
 */
export function mapLeetCodeStatus(
  statusMsg: string | null | undefined,
  statusCode: number | null | undefined,
): SubmissionVerdict {
  const msg = statusMsg?.trim().toLowerCase();
  if (msg) {
    if (msg === 'accepted') return 'accepted';
    if (msg === 'wrong answer') return 'wrong_answer';
    if (msg === 'time limit exceeded') return 'time_limit_exceeded';
    if (msg.includes('runtime error')) return 'runtime_error';
    if (msg.includes('compile error')) return 'compile_error';
    if (msg.includes('memory limit') || msg.includes('output limit')) return 'unknown';
  }

  switch (statusCode) {
    case 10:
      return 'accepted';
    case 11:
      return 'wrong_answer';
    case 14:
      return 'time_limit_exceeded';
    case 15:
      return 'runtime_error';
    case 20:
      return 'compile_error';
    case 12:
    case 13:
      return 'unknown';
    default:
      return 'not_detected';
  }
}

export function parseTopicTags(tags: Array<LeetCodeTopicTag | null> | null | undefined): string[] {
  if (!Array.isArray(tags)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const name = tag?.name?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

export function extractLeetCodeMetadataFromUrl(url: string): ProblemMetadata | null {
  const slug = parseLeetCodeProblemSlug(url);
  if (slug) {
    return {
      platform: 'leetcode',
      problemId: null, // Populated via GraphQL questionData.
      title: humanizeSlug(slug),
      slug,
      url,
      difficulty: 'unknown',
      topics: [],
      rating: null,
    };
  }

  // On /submissions/detail/{id}/ pages, problem slug is unavailable from URL alone.
  const submissionId = parseLeetCodeSubmissionIdFromUrl(url);
  if (submissionId) {
    return {
      platform: 'leetcode',
      problemId: null,
      title: null,
      slug: null,
      url,
      difficulty: 'unknown',
      topics: [],
      rating: null,
    };
  }

  return null;
}

export function parseQuestionDataResponse(
  raw: LeetCodeQuestionDataRaw | null | undefined,
): ParsedLeetCodeQuestion | null {
  const q = raw?.data?.question;
  if (!q) {
    return null;
  }

  const problemId = q.questionFrontendId?.trim() || q.questionId?.trim() || null;
  const title = q.title?.trim() || null;
  const slug = q.titleSlug?.trim() || null;

  return {
    problemId,
    title,
    slug,
    difficulty: mapLeetCodeDifficulty(q.difficulty),
    topics: parseTopicTags(q.topicTags),
    statementHtml: typeof q.content === 'string' && q.content.trim() ? q.content : null,
  };
}

export function unixSecondsToIso(timestamp: number | null | undefined): string | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }
  return new Date(timestamp * 1000).toISOString();
}

export function parseSubmissionDetailsResponse(
  raw: LeetCodeSubmissionDetailsRaw | null | undefined,
): ParsedLeetCodeSubmissionDetails | null {
  const details = raw?.data?.submissionDetails;
  if (!details) {
    return null;
  }

  const code = typeof details.code === 'string' && details.code.length > 0 ? details.code : null;
  const languageRaw = details.lang?.name?.trim() || details.lang?.verboseName?.trim() || null;
  const q = details.question;

  return {
    code,
    submissionTimestamp: unixSecondsToIso(details.timestamp),
    verdict: mapLeetCodeStatus(null, details.statusCode ?? null),
    languageRaw,
    metrics: {
      runtimeDisplay: details.runtimeDisplay?.trim() || null,
      runtimePercentile:
        typeof details.runtimePercentile === 'number' && Number.isFinite(details.runtimePercentile)
          ? details.runtimePercentile
          : null,
      memoryDisplay: details.memoryDisplay?.trim() || null,
      memoryPercentile:
        typeof details.memoryPercentile === 'number' && Number.isFinite(details.memoryPercentile)
          ? details.memoryPercentile
          : null,
    },
    question: {
      problemId: q?.questionFrontendId?.trim() || q?.questionId?.trim() || null,
      title: q?.title?.trim() || null,
      slug: q?.titleSlug?.trim() || null,
      difficulty: mapLeetCodeDifficulty(q?.difficulty),
      topics: parseTopicTags(q?.topicTags),
    },
  };
}

/**
 * Returns a final verdict payload only when state === 'SUCCESS'.
 * Pending/started polling responses return null so we never emit fake verdicts.
 */
export function parseCheckResponse(raw: LeetCodeCheckResponseRaw | null | undefined): {
  verdict: SubmissionVerdict;
  statusCode: number | null;
  statusMsg: string | null;
  lang: string | null;
  runtimeDisplay: string | null;
  memoryDisplay: string | null;
  runtimePercentile: number | null;
  memoryPercentile: number | null;
} | null {
  if (!raw || typeof raw.state !== 'string') {
    return null;
  }
  if (raw.state.toUpperCase() !== 'SUCCESS') {
    return null;
  }

  const statusCode = typeof raw.status_code === 'number' ? raw.status_code : null;
  const statusMsg = typeof raw.status_msg === 'string' ? raw.status_msg : null;

  return {
    verdict: mapLeetCodeStatus(statusMsg, statusCode),
    statusCode,
    statusMsg,
    lang: typeof raw.lang === 'string' ? raw.lang : null,
    runtimeDisplay: typeof raw.status_runtime === 'string' ? raw.status_runtime : null,
    memoryDisplay: typeof raw.status_memory === 'string' ? raw.status_memory : null,
    runtimePercentile:
      typeof raw.runtime_percentile === 'number' ? raw.runtime_percentile : null,
    memoryPercentile:
      typeof raw.memory_percentile === 'number' ? raw.memory_percentile : null,
  };
}

export function extractCsrfTokenFromCookie(cookieString: string): string | null {
  const match = cookieString.match(/(?:^|;\s*)csrftoken=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export function isAuthErrorMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  return /(not authenticated|unauthenticated|login required|user is not signed in|permission denied|csrf)/i.test(
    message,
  );
}

export function isLeetCodeBridgeMessage(data: unknown): data is LeetCodeBridgeMessage {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const msg = data as Record<string, unknown>;
  if (msg.channel !== LEETCODE_BRIDGE_CHANNEL || !msg.payload || typeof msg.payload !== 'object') {
    return false;
  }
  const payload = msg.payload as Record<string, unknown>;
  if (msg.type === 'LEETCODE_SUBMIT_INITIATED') {
    return typeof payload.submissionId === 'string' && payload.submissionId.length > 0;
  }
  if (msg.type === 'LEETCODE_SUBMISSION_CHECK') {
    return (
      typeof payload.submissionId === 'string' &&
      payload.submissionId.length > 0 &&
      typeof payload.state === 'string'
    );
  }
  return false;
}
