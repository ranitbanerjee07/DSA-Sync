import type { Difficulty, ProblemMetadata, SubmissionVerdict } from '@/types';
import { hasHostname, humanizeSlug, parseUrl } from '@/adapters/base/urlHelpers';
import {
  GFG_BRIDGE_CHANNEL,
  type GfgBridgeMessage,
  type ParsedGfgMetadata,
  type ParsedGfgResult,
  type ParsedGfgSubmitBody,
} from './types';

export const GEEKSFORGEEKS_HOSTS = [
  'www.geeksforgeeks.org',
  'geeksforgeeks.org',
  'practice.geeksforgeeks.org',
] as const;

export const GFG_API_HOSTS = [
  'practiceapi.geeksforgeeks.org',
  ...GEEKSFORGEEKS_HOSTS,
] as const;

export function isGeeksforGeeksUrl(url: string): boolean {
  return hasHostname(url, GEEKSFORGEEKS_HOSTS);
}

export function isGfgApiUrl(url: string): boolean {
  return hasHostname(url, GFG_API_HOSTS);
}

export function parseGeeksforGeeksProblemSlug(url: string): string | null {
  if (!isGeeksforGeeksUrl(url)) {
    return null;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const match = parsed.pathname.match(/^\/problems\/([^/]+)(?:\/|$)/);
  return match?.[1] ?? null;
}

export function isSupportedGeeksforGeeksPage(url: string): boolean {
  return parseGeeksforGeeksProblemSlug(url) !== null;
}

/**
 * Identifies GFG Compile & Run / sample test calls so they are strictly ignored.
 */
export function isGfgCompileRunUrl(url: string): boolean {
  if (!isGfgApiUrl(url)) {
    return false;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return false;
  }
  return /\/(compile|test|run)\b/i.test(parsed.pathname);
}

export function isGfgSubmitUrl(url: string): boolean {
  if (!isGfgApiUrl(url) || isGfgCompileRunUrl(url)) {
    return false;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return false;
  }
  const path = parsed.pathname.toLowerCase();
  if (path.includes('/result')) {
    return false;
  }
  return /\/submission\/submit\/?$/.test(path) || /\/problems\/[^/]+\/submit\/?$/.test(path);
}

export function isGfgResultUrl(url: string): boolean {
  if (!isGfgApiUrl(url) || isGfgCompileRunUrl(url)) {
    return false;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return false;
  }
  const path = parsed.pathname.toLowerCase();
  return /\/submission\/(?:submit\/)?result\/?/.test(path) || /\/submission\/status\/?/.test(path);
}

export function isGfgProblemMetaUrl(url: string): boolean {
  if (!isGfgApiUrl(url)) {
    return false;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return false;
  }
  return /\/api\/[^/]+\/problems\/[^/]+\/?$/.test(parsed.pathname);
}

export function mapGfgDifficulty(raw: string | null | undefined): Difficulty {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized) {
    return 'unknown';
  }
  if (normalized === 'school' || normalized === 'basic' || normalized === 'easy') {
    return 'easy';
  }
  if (normalized === 'medium') {
    return 'medium';
  }
  if (normalized === 'hard') {
    return 'hard';
  }
  return 'unknown';
}

function asString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Extracts normalized verdict strictly from final evaluation fields.
 * Returns `null` while evaluation is still pending/queued (delayed verdicts).
 *
 * IMPORTANT: Never treats `status: "SUCCESS"` alone as Accepted — GFG can
 * return `status: "SUCCESS"` for a finished API call whose `view_mode` is
 * `"wrong"` or `"compile_error"`.
 */
export function mapGfgVerdict(raw: Record<string, unknown>): SubmissionVerdict | null {
  // Respect explicit non-final flag.
  if (raw.is_final === false) {
    return null;
  }

  const results = asRecord(raw.results) ?? asRecord(raw.data) ?? raw;
  const statusStr = (asString(results.status) ?? asString(raw.status) ?? '').toLowerCase();
  const viewMode = (asString(results.view_mode) ?? asString(raw.view_mode) ?? '').toLowerCase();
  const subStatus = (asString(results.sub_status) ?? asString(raw.sub_status) ?? '').toLowerCase();
  const message = (
    asString(results.message) ??
    asString(results.error_message) ??
    asString(raw.message) ??
    ''
  ).toLowerCase();
  const compileMessage = (
    asString(results.compile_message) ??
    asString(results.compResult) ??
    ''
  ).trim();
  const correctFlag = results.correct ?? raw.correct;
  const errorCode = results.error_code ?? raw.error_code;

  // Still judging / queued.
  if (
    /^(pending|queued|in[_\s-]?queue|processing|started|running|judging)$/.test(statusStr) ||
    /^(pending|queued|processing)$/.test(viewMode)
  ) {
    return null;
  }

  const combinedText = `${viewMode} ${statusStr} ${subStatus} ${message}`.trim();

  // Explicit accepted signals.
  if (
    viewMode === 'correct' ||
    correctFlag === true ||
    statusStr === 'correct' ||
    statusStr === 'accepted' ||
    (statusStr === 'success' && (viewMode === 'correct' || correctFlag === true))
  ) {
    return 'accepted';
  }

  // Specific failure modes.
  if (
    errorCode === 1 ||
    /compil(e|ation)\s*error/.test(combinedText) ||
    (compileMessage.length > 0 && /error:/i.test(compileMessage) && correctFlag !== true)
  ) {
    return 'compile_error';
  }

  if (
    errorCode === 2 ||
    /runtime\s*error|segmentation\s*fault|sigsegv|sigabrt|sigfpe/.test(combinedText)
  ) {
    return 'runtime_error';
  }

  if (/time\s*limit\s*exceeded|\btle\b/.test(combinedText)) {
    return 'time_limit_exceeded';
  }

  if (
    viewMode === 'wrong' ||
    viewMode === 'incorrect' ||
    viewMode === 'wrong_answer' ||
    statusStr === 'wrong' ||
    statusStr === 'wrong_answer' ||
    statusStr === 'incorrect' ||
    /wrong\s*answer|incorrect/.test(combinedText) ||
    correctFlag === false
  ) {
    return 'wrong_answer';
  }

  // Completed API call without a positive correctness signal or recognized error.
  if (statusStr === 'success' && !viewMode && correctFlag === undefined) {
    return null;
  }

  if (viewMode || statusStr) {
    return 'unknown';
  }

  return null;
}

export function parseGfgSubmitRequestBody(body: unknown): ParsedGfgSubmitBody {
  const empty: ParsedGfgSubmitBody = {
    userCode: null,
    languageRaw: null,
    problemId: null,
    slug: null,
  };

  if (!body) {
    return empty;
  }

  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (!trimmed) {
      return empty;
    }

    // Try JSON first.
    if (trimmed.startsWith('{')) {
      try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        return {
          userCode:
            typeof obj.user_code === 'string'
              ? obj.user_code
              : typeof obj.code === 'string'
                ? obj.code
                : null,
          languageRaw: asString(obj.language) ?? asString(obj.lang),
          problemId: asString(obj.problem_id) ?? asString(obj.pid) ?? asString(obj.content_id),
          slug: asString(obj.slug) ?? asString(obj.problem_slug),
        };
      } catch {
        return empty;
      }
    }

    // Try URL-encoded form body.
    try {
      const params = new URLSearchParams(trimmed);
      const userCode = params.get('user_code') ?? params.get('code');
      if (userCode !== null || params.has('language') || params.has('lang')) {
        return {
          userCode,
          languageRaw: asString(params.get('language') ?? params.get('lang')),
          problemId: asString(params.get('problem_id') ?? params.get('pid')),
          slug: asString(params.get('slug') ?? params.get('problem_slug')),
        };
      }
    } catch {
      return empty;
    }

    return empty;
  }

  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    return {
      userCode: body.get('user_code') ?? body.get('code'),
      languageRaw: asString(body.get('language') ?? body.get('lang')),
      problemId: asString(body.get('problem_id') ?? body.get('pid')),
      slug: asString(body.get('slug') ?? body.get('problem_slug')),
    };
  }

  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const rawCode = body.get('user_code') ?? body.get('code');
    return {
      userCode: typeof rawCode === 'string' ? rawCode : null,
      languageRaw: asString(body.get('language') ?? body.get('lang')),
      problemId: asString(body.get('problem_id') ?? body.get('pid')),
      slug: asString(body.get('slug') ?? body.get('problem_slug')),
    };
  }

  return empty;
}

export function parseGfgSubmitResponse(data: unknown): {
  submissionId: string | null;
} {
  const root = asRecord(data);
  if (!root) {
    return { submissionId: null };
  }
  const nested = asRecord(root.results) ?? asRecord(root.data) ?? root;
  const submissionId =
    asString(nested.submission_id) ??
    asString(nested.tracking_id) ??
    asString(nested.request_id) ??
    asString(root.submission_id) ??
    asString(root.tracking_id) ??
    asString(root.request_id);

  return { submissionId };
}

export function parseGfgResultResponse(data: unknown): ParsedGfgResult | null {
  const root = asRecord(data);
  if (!root) {
    return null;
  }

  const verdict = mapGfgVerdict(root);
  if (verdict === null) {
    return null;
  }

  const nested = asRecord(root.results) ?? asRecord(root.data) ?? root;
  const rawCode =
    typeof nested.user_code === 'string' && nested.user_code.length > 0
      ? nested.user_code
      : typeof nested.code === 'string' && nested.code.length > 0
        ? nested.code
        : typeof root.user_code === 'string' && root.user_code.length > 0
          ? root.user_code
          : null;

  const submissionId =
    asString(nested.submission_id) ??
    asString(nested.tracking_id) ??
    asString(root.submission_id) ??
    asString(root.tracking_id);

  const problemId =
    asString(nested.problem_id) ?? asString(root.problem_id) ?? asString(nested.pid);

  const timeRaw = asString(nested.time) ?? asString(nested.execution_time) ?? asString(root.time);
  const runtimeDisplay = timeRaw
    ? /[a-z]/i.test(timeRaw)
      ? timeRaw
      : `${timeRaw} s`
    : null;

  const memRaw = asString(nested.memory) ?? asString(root.memory);
  const memoryDisplay = memRaw
    ? /[a-z]/i.test(memRaw)
      ? memRaw
      : `${memRaw} KB`
    : null;

  return {
    submissionId,
    problemId,
    verdict,
    userCode: rawCode,
    languageRaw: asString(nested.language) ?? asString(nested.lang) ?? asString(root.language),
    metrics: {
      runtimeDisplay,
      runtimePercentile: null,
      memoryDisplay,
      memoryPercentile: null,
    },
    timestamp: asString(nested.timestamp) ?? asString(nested.created_at),
  };
}

function parseGfgTopics(rawTags: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushTag = (value: unknown) => {
    const str = asString(value);
    if (!str) return;
    const key = str.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(str);
    }
  };

  if (Array.isArray(rawTags)) {
    for (const item of rawTags) {
      if (typeof item === 'string') {
        pushTag(item);
      } else {
        const obj = asRecord(item);
        if (obj) {
          pushTag(obj.name ?? obj.tag_name ?? obj.slug);
        }
      }
    }
    return out;
  }

  const obj = asRecord(rawTags);
  if (obj && Array.isArray(obj.topic_tags)) {
    return parseGfgTopics(obj.topic_tags);
  }

  return out;
}

export function parseGfgProblemMetadataResponse(data: unknown): ParsedGfgMetadata | null {
  const root = asRecord(data);
  if (!root) {
    return null;
  }
  const problem = asRecord(root.results) ?? asRecord(root.data) ?? root;

  const problemId = asString(problem.id) ?? asString(problem.problem_id);
  const title =
    asString(problem.problem_name) ?? asString(problem.title) ?? asString(problem.name);
  const slug = asString(problem.slug) ?? asString(problem.problem_slug);
  const difficulty = mapGfgDifficulty(
    asString(problem.problem_level) ?? asString(problem.difficulty),
  );
  const topics = parseGfgTopics(problem.topic_tags ?? problem.tags);

  if (!problemId && !title && !slug) {
    return null;
  }

  return {
    problemId,
    title,
    slug,
    difficulty,
    topics,
  };
}

export function extractGfgMetadataFromNextData(rawJson: string): ParsedGfgMetadata | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const props = asRecord(parsed.props);
    const pageProps = asRecord(props?.pageProps);
    if (!pageProps) {
      return null;
    }
    const candidate =
      pageProps.initialState ?? pageProps.problemData ?? pageProps.problem ?? pageProps;
    const obj = asRecord(candidate);
    if (!obj) {
      return null;
    }

    const problem =
      asRecord(obj.problemData) ??
      asRecord(obj.problem) ??
      asRecord(asRecord(obj.problems)?.problemData) ??
      obj;

    return parseGfgProblemMetadataResponse(problem);
  } catch {
    return null;
  }
}

export function extractGeeksforGeeksMetadataFromUrl(url: string): ProblemMetadata | null {
  const rawSlug = parseGeeksforGeeksProblemSlug(url);
  if (!rawSlug) {
    return null;
  }

  const cleanTitleSlug = rawSlug.replace(/\d+$/, '').replace(/-+$/, '') || rawSlug;

  return {
    platform: 'geeksforgeeks',
    problemId: null,
    title: humanizeSlug(cleanTitleSlug),
    slug: rawSlug,
    url,
    difficulty: 'unknown',
    topics: [],
    rating: null,
  };
}

export function isGfgBridgeMessage(data: unknown): data is GfgBridgeMessage {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const msg = data as Record<string, unknown>;
  if (msg.channel !== GFG_BRIDGE_CHANNEL || !msg.payload || typeof msg.payload !== 'object') {
    return false;
  }
  return (
    msg.type === 'GFG_SUBMIT_INITIATED' ||
    msg.type === 'GFG_SUBMISSION_RESULT' ||
    msg.type === 'GFG_PROBLEM_META' ||
    msg.type === 'GFG_AUTH_ERROR'
  );
}
