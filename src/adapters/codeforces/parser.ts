import type { Difficulty, ProblemMetadata, SubmissionVerdict } from '@/types';
import { hasHostname, parseUrl } from '@/adapters/base/urlHelpers';
import type {
  CodeforcesApiProblemRaw,
  CodeforcesApiSubmissionRaw,
  CodeforcesProblemKind,
  CodeforcesProblemRef,
  CodeforcesSubmissionRecord,
  CodeforcesSubmissionRef,
} from './types';

export const CODEFORCES_HOSTS = ['codeforces.com', 'www.codeforces.com'] as const;

export function isCodeforcesUrl(url: string): boolean {
  return hasHostname(url, CODEFORCES_HOSTS);
}

export function isGymContestId(contestId: string | number | null | undefined): boolean {
  const numeric = Number(contestId);
  return Number.isFinite(numeric) && numeric >= 100000;
}

export function parseCodeforcesProblemRef(url: string): CodeforcesProblemRef | null {
  if (!isCodeforcesUrl(url)) {
    return null;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const pathname = parsed.pathname;

  const problemsetMatch = pathname.match(/^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)(?:\/|$)/);
  if (problemsetMatch?.[1] && problemsetMatch[2]) {
    const contestId = problemsetMatch[1];
    const index = problemsetMatch[2].toUpperCase();
    return {
      contestId,
      index,
      problemId: `${contestId}${index}`,
      kind: isGymContestId(contestId) ? 'gym' : 'problemset',
    };
  }

  const contestMatch = pathname.match(/^\/(contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)(?:\/|$)/);
  if (contestMatch?.[1] && contestMatch[2] && contestMatch[3]) {
    const kind: CodeforcesProblemKind = contestMatch[1] === 'gym' ? 'gym' : 'contest';
    const contestId = contestMatch[2];
    const index = contestMatch[3].toUpperCase();
    return {
      contestId,
      index,
      problemId: `${contestId}${index}`,
      kind,
    };
  }

  return null;
}

export function parseCodeforcesSubmissionRef(url: string): CodeforcesSubmissionRef | null {
  if (!isCodeforcesUrl(url)) {
    return null;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return null;
  }
  const pathname = parsed.pathname;

  const contestMatch = pathname.match(/^\/(contest|gym)\/(\d+)\/submission\/(\d+)(?:\/|$)/);
  if (contestMatch?.[1] && contestMatch[2] && contestMatch[3]) {
    return {
      kind: contestMatch[1] === 'gym' ? 'gym' : 'contest',
      contestId: contestMatch[2],
      submissionId: contestMatch[3],
    };
  }

  const problemsetMatch = pathname.match(/^\/problemset\/submission\/(\d+)\/(\d+)(?:\/|$)/);
  if (problemsetMatch?.[1] && problemsetMatch[2]) {
    return {
      kind: isGymContestId(problemsetMatch[1]) ? 'gym' : 'problemset',
      contestId: problemsetMatch[1],
      submissionId: problemsetMatch[2],
    };
  }

  return null;
}

export function isSupportedCodeforcesPage(url: string): boolean {
  return parseCodeforcesProblemRef(url) !== null || parseCodeforcesSubmissionRef(url) !== null;
}

export function isCodeforcesSubmitPage(url: string): boolean {
  if (!isCodeforcesUrl(url)) {
    return false;
  }
  const parsed = parseUrl(url);
  if (!parsed) {
    return false;
  }
  return (
    /^\/(?:contest|gym)\/\d+\/submit\/?$/.test(parsed.pathname) ||
    /^\/problemset\/submit\/?$/.test(parsed.pathname)
  );
}

export function extractContestIdFromSubmitUrl(url: string): {
  contestId: string | null;
  kind: CodeforcesProblemKind;
} {
  const parsed = parseUrl(url);
  if (!parsed) {
    return { contestId: null, kind: 'problemset' };
  }
  const match = parsed.pathname.match(/^\/(contest|gym)\/(\d+)\/submit\/?$/);
  if (match?.[1] && match[2]) {
    return {
      contestId: match[2],
      kind: match[1] === 'gym' ? 'gym' : 'contest',
    };
  }
  return { contestId: null, kind: 'problemset' };
}

export function buildCodeforcesProblemUrl(
  contestId: string,
  index: string,
  kind: CodeforcesProblemKind = 'contest',
): string {
  if (kind === 'gym' || isGymContestId(contestId)) {
    return `https://codeforces.com/gym/${contestId}/problem/${index}`;
  }
  if (kind === 'problemset') {
    return `https://codeforces.com/problemset/problem/${contestId}/${index}`;
  }
  return `https://codeforces.com/contest/${contestId}/problem/${index}`;
}

export function buildCodeforcesSubmissionUrls(
  contestId: string,
  submissionId: string,
  kind: CodeforcesProblemKind = 'contest',
): string[] {
  const gymUrl = `https://codeforces.com/gym/${contestId}/submission/${submissionId}`;
  const contestUrl = `https://codeforces.com/contest/${contestId}/submission/${submissionId}`;
  const problemsetUrl = `https://codeforces.com/problemset/submission/${contestId}/${submissionId}`;

  if (kind === 'gym' || isGymContestId(contestId)) {
    return [gymUrl, contestUrl];
  }
  if (kind === 'problemset') {
    return [contestUrl, problemsetUrl];
  }
  return [contestUrl, problemsetUrl];
}

export function mapCodeforcesVerdict(rawVerdict: string | null | undefined): SubmissionVerdict {
  if (!rawVerdict) {
    return 'not_detected';
  }
  switch (rawVerdict.trim().toUpperCase()) {
    case 'OK':
      return 'accepted';
    case 'WRONG_ANSWER':
      return 'wrong_answer';
    case 'COMPILATION_ERROR':
      return 'compile_error';
    case 'RUNTIME_ERROR':
      return 'runtime_error';
    case 'TIME_LIMIT_EXCEEDED':
      return 'time_limit_exceeded';
    case 'TESTING':
      return 'not_detected';
    case 'MEMORY_LIMIT_EXCEEDED':
    case 'IDLENESS_LIMIT_EXCEEDED':
    case 'CHALLENGED':
    case 'PARTIAL':
    case 'SKIPPED':
    case 'FAILED':
    case 'PRESENTATION_ERROR':
    case 'SECURITY_VIOLATED':
    case 'CRASHED':
    case 'INPUT_PREPARATION_CRASHED':
    case 'REJECTED':
      return 'unknown';
    default:
      return 'unknown';
  }
}

export function mapCodeforcesRatingToDifficulty(
  rating: number | null | undefined,
): Difficulty {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) {
    return 'unknown';
  }
  if (rating < 1200) return 'easy';
  if (rating < 1900) return 'medium';
  return 'hard';
}

export function extractCodeforcesMetadataFromUrl(url: string): ProblemMetadata | null {
  const ref = parseCodeforcesProblemRef(url);
  if (ref) {
    return {
      platform: 'codeforces',
      problemId: ref.problemId,
      title: `Problem ${ref.problemId}`,
      slug: ref.problemId,
      url,
      difficulty: 'unknown',
      topics: [],
      rating: null,
    };
  }

  const subRef = parseCodeforcesSubmissionRef(url);
  if (subRef) {
    return {
      platform: 'codeforces',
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

export function parseCodeforcesProblem(
  raw: CodeforcesApiProblemRaw | null | undefined,
): {
  contestId: string | null;
  index: string | null;
  problemId: string | null;
  name: string | null;
  rating: number | null;
  difficulty: Difficulty;
  topics: string[];
} | null {
  if (!raw) {
    return null;
  }
  const contestId = typeof raw.contestId === 'number' ? String(raw.contestId) : null;
  const index = typeof raw.index === 'string' && raw.index.trim() ? raw.index.trim().toUpperCase() : null;
  const rating = typeof raw.rating === 'number' && Number.isFinite(raw.rating) ? raw.rating : null;
  const topics = Array.isArray(raw.tags)
    ? raw.tags.map((t) => t.trim()).filter(Boolean)
    : [];

  return {
    contestId,
    index,
    problemId: contestId && index ? `${contestId}${index}` : null,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null,
    rating,
    difficulty: mapCodeforcesRatingToDifficulty(rating),
    topics,
  };
}

export function parseCodeforcesSubmissionRecord(
  raw: CodeforcesApiSubmissionRaw | null | undefined,
): CodeforcesSubmissionRecord | null {
  if (!raw || typeof raw.id !== 'number') {
    return null;
  }

  const contestId =
    typeof raw.contestId === 'number'
      ? String(raw.contestId)
      : typeof raw.problem?.contestId === 'number'
        ? String(raw.problem.contestId)
        : null;
  const index =
    typeof raw.problem?.index === 'string' && raw.problem.index.trim()
      ? raw.problem.index.trim().toUpperCase()
      : null;
  const rating =
    typeof raw.problem?.rating === 'number' && Number.isFinite(raw.problem.rating)
      ? raw.problem.rating
      : null;

  const memoryBytes =
    typeof raw.memoryConsumedBytes === 'number' && Number.isFinite(raw.memoryConsumedBytes)
      ? raw.memoryConsumedBytes
      : null;
  const memoryDisplay =
    memoryBytes !== null ? `${Math.round(memoryBytes / 1024)} KB` : null;

  const runtimeMs =
    typeof raw.timeConsumedMillis === 'number' && Number.isFinite(raw.timeConsumedMillis)
      ? raw.timeConsumedMillis
      : null;
  const runtimeDisplay = runtimeMs !== null ? `${runtimeMs} ms` : null;

  const timestamp =
    typeof raw.creationTimeSeconds === 'number' &&
    Number.isFinite(raw.creationTimeSeconds) &&
    raw.creationTimeSeconds > 0
      ? new Date(raw.creationTimeSeconds * 1000).toISOString()
      : null;

  return {
    submissionId: String(raw.id),
    contestId,
    index,
    problemId: contestId && index ? `${contestId}${index}` : null,
    name: typeof raw.problem?.name === 'string' && raw.problem.name.trim()
      ? raw.problem.name.trim()
      : null,
    rating,
    difficulty: mapCodeforcesRatingToDifficulty(rating),
    topics: Array.isArray(raw.problem?.tags)
      ? raw.problem.tags.map((t) => t.trim()).filter(Boolean)
      : [],
    languageRaw:
      typeof raw.programmingLanguage === 'string' && raw.programmingLanguage.trim()
        ? raw.programmingLanguage.trim()
        : null,
    verdict: mapCodeforcesVerdict(raw.verdict),
    rawVerdict: typeof raw.verdict === 'string' ? raw.verdict : null,
    submissionTimestamp: timestamp,
    metrics: {
      runtimeDisplay,
      runtimePercentile: null,
      memoryDisplay,
      memoryPercentile: null,
    },
    kind: isGymContestId(contestId) ? 'gym' : 'contest',
  };
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _match;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _match;
    });
}

export function isCloudflareChallengeHtml(html: string): boolean {
  if (!html) {
    return false;
  }
  return (
    /(__cf_chl_|cf-challenge|challenge-platform|cf_chl_opt)/i.test(html) ||
    /<title>\s*Just a moment\.{3}\s*<\/title>/i.test(html)
  );
}

/**
 * Extracts exact submitted source code strictly from Codeforces'
 * `<pre id="program-source-text">` element.
 * Returns null if the element is missing (e.g., private submission, login page,
 * or Cloudflare challenge).
 */
export function extractProgramSourceFromHtml(html: string): string | null {
  if (!html || isCloudflareChallengeHtml(html)) {
    return null;
  }

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const pre = doc.querySelector('#program-source-text');
    if (pre && pre.textContent !== null && pre.textContent.length > 0) {
      return pre.textContent;
    }
    return null;
  }

  // Fallback for Node.js unit-test environment where DOMParser is unavailable.
  const match = html.match(/<pre[^>]*\bid=["']program-source-text["'][^>]*>([\s\S]*?)<\/pre>/i);
  if (!match || match[1] === undefined) {
    return null;
  }
  const decoded = decodeHtmlEntities(match[1]);
  return decoded.length > 0 ? decoded : null;
}

/**
 * Reads the logged-in Codeforces handle strictly from the header profile link.
 */
export function extractHandleFromDocument(doc: Document): string | null {
  const headerLinks = doc.querySelectorAll('#header .lang-chooser a[href^="/profile/"]');
  for (const link of Array.from(headerLinks)) {
    const href = link.getAttribute('href') ?? '';
    const match = href.match(/^\/profile\/([^/?#]+)/);
    if (match?.[1]) {
      return decodeURIComponent(match[1]);
    }
  }
  return null;
}

/**
 * Targeted fallback: extracts only the problem title from Codeforces' problem header.
 * Never scrapes unrelated page content.
 */
export function extractProblemNameFromDocument(doc: Document): string | null {
  const titleEl = doc.querySelector('.problem-statement .header .title');
  const text = titleEl?.textContent?.trim();
  if (!text) {
    return null;
  }
  // Strip leading index prefix such as "A. " or "C1. ".
  return text.replace(/^[A-Za-z0-9]+\.\s*/, '').trim() || text;
}
