export type PlatformId = 'leetcode' | 'codeforces' | 'geeksforgeeks';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'unknown';

export type SubmissionVerdict =
  | 'accepted'
  | 'not_detected'
  | 'wrong_answer'
  | 'time_limit_exceeded'
  | 'runtime_error'
  | 'compile_error'
  | 'unknown';

export type CodeProvenance =
  | 'server_submission_api'
  | 'server_submission_page'
  | 'intercepted_submit_body'
  | 'submit_form_snapshot';

export interface ProblemMetadata {
  platform: PlatformId;
  problemId: string | null;
  title: string | null;
  slug: string | null;
  url: string;
  difficulty: Difficulty;
  topics: string[];
  rating: number | null;
}

export interface ProblemContext {
  platform: PlatformId;
  problemId: string | null;
  problemSlug: string | null;
  title: string | null;
  url: string;
  difficulty: Difficulty;
  submissionStatus: SubmissionVerdict;
  submissionId: string | null;
  detectedAt: string;
}

export interface SubmissionMetrics {
  runtimeDisplay: string | null;
  runtimePercentile: number | null;
  memoryDisplay: string | null;
  memoryPercentile: number | null;
}

export interface ProblemStatement {
  format: 'html' | 'markdown' | 'text';
  content: string;
}

export interface RetrievedSourceCode {
  sourceCode: string;
  provenance: CodeProvenance;
}

/**
 * Canonical platform-independent Submission model.
 * Unavailable fields must be represented honestly as `null`, `'unknown'`,
 * `'not_detected'`, or `[]` — never fabricated placeholders.
 */
export interface Submission {
  platform: PlatformId;
  problemId: string | null;
  title: string | null;
  slug: string | null;
  url: string;
  difficulty: Difficulty;
  language: string | null;
  languageRaw: string | null;
  fileExtension: string | null;
  submissionId: string | null;
  verdict: SubmissionVerdict;
  sourceCode: string | null;
  codeProvenance: CodeProvenance | null;
  codeHash: string | null;
  submissionTimestamp: string | null;
  topics: string[];
  canonicalTopic: string | null;
  rating: number | null;
  metrics: SubmissionMetrics | null;
  problemStatement: ProblemStatement | null;
}

/**
 * Alias retained for compatibility with earlier architecture references.
 */
export type NormalizedSubmission = Submission;

/**
 * Narrowed submission guaranteed to carry the required fields for syncing
 * an accepted solution to GitHub.
 */
export interface SyncableSubmission extends Submission {
  problemId: string;
  title: string;
  slug: string;
  language: string;
  fileExtension: string;
  submissionId: string;
  verdict: 'accepted';
  sourceCode: string;
  submissionTimestamp: string;
}
