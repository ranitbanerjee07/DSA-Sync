import type {
  PlatformId,
  ProblemMetadata,
  RetrievedSourceCode,
  Submission,
  SubmissionVerdict,
} from './submission';

export type SubmissionEventType = 'submit_initiated' | 'verdict_updated';

export interface SubmissionEvent {
  platform: PlatformId;
  type: SubmissionEventType;
  url: string;
  submissionId: string | null;
  verdict: SubmissionVerdict;
  timestamp: string;
}

export type SubmissionEventListener = (event: SubmissionEvent) => void;

export interface BuildSubmissionInput {
  url: string;
  submissionId?: string | null;
  languageRaw?: string | null;
}

/**
 * Shared contract implemented by every coding platform adapter.
 * Adapters encapsulate all platform-specific URL, DOM, and API logic and
 * return normalized platform-independent models.
 */
export interface PlatformAdapter {
  readonly id: PlatformId;
  readonly displayName: string;

  /** Returns true if the URL belongs to this platform's domain. */
  matchesPlatform(url: string): boolean;

  /** Returns true if the URL represents a supported problem page on this platform. */
  isSupportedProblemPage(url: string): boolean;

  /** Extracts currently available problem metadata honestly (null fields when unavailable). */
  extractProblemMetadata(url: string): Promise<ProblemMetadata | null>;

  /** Registers a listener for submission lifecycle events and returns an unsubscribe function. */
  onSubmissionEvent(listener: SubmissionEventListener): () => void;

  /** Detects the verdict for a submission (returns 'not_detected' until live adapter phase). */
  detectSubmissionVerdict(submissionId?: string | null): Promise<SubmissionVerdict>;

  /** Identifies and normalizes the programming language, or null if unavailable/unknown. */
  identifyLanguage(rawLanguage?: string | null): Promise<string | null>;

  /** Retrieves the exact submitted source code, or null when unavailable. */
  retrieveSubmittedCode(submissionId?: string | null): Promise<RetrievedSourceCode | null>;

  /** Builds a normalized Submission object from the current context and available signals. */
  buildNormalizedSubmission(input: BuildSubmissionInput): Promise<Submission | null>;
}
