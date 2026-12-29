import type { SyncableSubmission, UserSettings } from '@/types';

/**
 * Platform-independent sync target contract.
 * Any GitHub synchronization engine MUST depend only on normalized
 * `SyncableSubmission` objects and `UserSettings` — never on platform adapters.
 */
export interface SyncCommitResult {
  commitSha: string;
  commitUrl: string;
  filesCommitted: string[];
  committedAt: string;
}

export type SyncOutcome =
  | { status: 'synced'; result: SyncCommitResult }
  | { status: 'skipped_duplicate'; reason: string }
  | { status: 'needs_confirmation'; submissionId: string }
  | { status: 'error'; code: string; message: string; recoverable: boolean };

export interface SubmissionSyncPort {
  syncSubmission(
    submission: SyncableSubmission,
    settings: UserSettings,
  ): Promise<SyncOutcome>;
}
