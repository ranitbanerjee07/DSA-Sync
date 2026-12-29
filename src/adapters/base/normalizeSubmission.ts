import { normalizeLanguage } from '@/config/languages';
import type {
  CodeProvenance,
  Difficulty,
  PlatformId,
  ProblemContext,
  ProblemMetadata,
  ProblemStatement,
  Submission,
  SubmissionMetrics,
  SubmissionVerdict,
  SyncableSubmission,
} from '@/types';

export interface NormalizeSubmissionParams {
  platform: PlatformId;
  url: string;
  problemId?: string | null;
  title?: string | null;
  slug?: string | null;
  difficulty?: Difficulty;
  languageRaw?: string | null;
  submissionId?: string | null;
  verdict?: SubmissionVerdict;
  sourceCode?: string | null;
  codeProvenance?: CodeProvenance | null;
  codeHash?: string | null;
  submissionTimestamp?: string | null;
  topics?: ReadonlyArray<string>;
  canonicalTopic?: string | null;
  rating?: number | null;
  metrics?: SubmissionMetrics | null;
  problemStatement?: ProblemStatement | null;
}

function normalizeTopics(topics?: ReadonlyArray<string>): string[] {
  if (!topics || topics.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of topics) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

/**
 * Constructs a normalized Submission while preserving honesty for missing data.
 * Never fabricates IDs, verdicts, difficulty, timestamps, topics, or source code.
 */
export function createNormalizedSubmission(params: NormalizeSubmissionParams): Submission {
  const languageSpec = normalizeLanguage(params.languageRaw);
  const rawLang = params.languageRaw?.trim() || null;

  return {
    platform: params.platform,
    problemId: params.problemId?.trim() || null,
    title: params.title?.trim() || null,
    slug: params.slug?.trim() || null,
    url: params.url,
    difficulty: params.difficulty ?? 'unknown',
    language: languageSpec?.canonical ?? null,
    languageRaw: rawLang,
    fileExtension: languageSpec?.extension ?? null,
    submissionId: params.submissionId?.trim() || null,
    verdict: params.verdict ?? 'not_detected',
    sourceCode: params.sourceCode ?? null,
    codeProvenance: params.sourceCode !== null && params.sourceCode !== undefined
      ? (params.codeProvenance ?? null)
      : null,
    codeHash: params.codeHash ?? null,
    submissionTimestamp: params.submissionTimestamp ?? null,
    topics: normalizeTopics(params.topics),
    canonicalTopic: params.canonicalTopic ?? null,
    rating: params.rating ?? null,
    metrics: params.metrics ?? null,
    problemStatement: params.problemStatement ?? null,
  };
}

export function metadataToProblemContext(
  metadata: ProblemMetadata,
  overrides?: Partial<Pick<ProblemContext, 'submissionStatus' | 'submissionId' | 'detectedAt'>>,
): ProblemContext {
  return {
    platform: metadata.platform,
    problemId: metadata.problemId,
    problemSlug: metadata.slug,
    title: metadata.title,
    url: metadata.url,
    difficulty: metadata.difficulty,
    submissionStatus: overrides?.submissionStatus ?? 'not_detected',
    submissionId: overrides?.submissionId ?? null,
    detectedAt: overrides?.detectedAt ?? new Date().toISOString(),
  };
}

export function getMissingSyncFields(submission: Submission): string[] {
  const missing: string[] = [];
  if (!submission.problemId) missing.push('problemId');
  if (!submission.title) missing.push('title');
  if (!submission.slug) missing.push('slug');
  if (!submission.language) missing.push('language');
  if (!submission.fileExtension) missing.push('fileExtension');
  if (!submission.submissionId) missing.push('submissionId');
  if (submission.verdict !== 'accepted') missing.push('verdict:accepted');
  if (!submission.sourceCode) missing.push('sourceCode');
  if (!submission.submissionTimestamp) missing.push('submissionTimestamp');
  return missing;
}

export function isSyncableSubmission(submission: Submission): submission is SyncableSubmission {
  return getMissingSyncFields(submission).length === 0;
}
