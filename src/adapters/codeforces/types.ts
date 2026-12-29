import type { Difficulty, SubmissionMetrics, SubmissionVerdict } from '@/types';

export type CodeforcesProblemKind = 'problemset' | 'contest' | 'gym';

export interface CodeforcesProblemRef {
  contestId: string;
  index: string;
  problemId: string;
  kind: CodeforcesProblemKind;
}

export interface CodeforcesSubmissionRef {
  contestId: string;
  submissionId: string;
  kind: CodeforcesProblemKind;
}

export interface CodeforcesApiProblemRaw {
  contestId?: number;
  index?: string;
  name?: string;
  type?: string;
  rating?: number;
  tags?: string[];
}

export interface CodeforcesApiAuthorRaw {
  contestId?: number;
  members?: Array<{ handle?: string }>;
  participantType?: string;
  ghost?: boolean;
}

export interface CodeforcesApiSubmissionRaw {
  id?: number;
  contestId?: number;
  creationTimeSeconds?: number;
  problem?: CodeforcesApiProblemRaw;
  author?: CodeforcesApiAuthorRaw;
  programmingLanguage?: string;
  verdict?: string;
  timeConsumedMillis?: number;
  memoryConsumedBytes?: number;
}

export interface CodeforcesUserStatusResponseRaw {
  status?: string;
  comment?: string;
  result?: CodeforcesApiSubmissionRaw[];
}

export interface CodeforcesContestStandingsResponseRaw {
  status?: string;
  comment?: string;
  result?: {
    contest?: {
      id?: number;
      name?: string;
      type?: string;
    };
    problems?: CodeforcesApiProblemRaw[];
  };
}

export interface CodeforcesSubmissionRecord {
  submissionId: string;
  contestId: string | null;
  index: string | null;
  problemId: string | null;
  name: string | null;
  rating: number | null;
  difficulty: Difficulty;
  topics: string[];
  languageRaw: string | null;
  verdict: SubmissionVerdict;
  rawVerdict: string | null;
  submissionTimestamp: string | null;
  metrics: SubmissionMetrics;
  kind: CodeforcesProblemKind;
}

export interface CodeforcesPendingSnapshot {
  contestId: string | null;
  index: string | null;
  problemId: string | null;
  sourceCode: string;
  languageRaw: string | null;
  capturedAt: string;
  capturedAtMs: number;
}

export type CodeforcesHtmlFetchResult =
  | { ok: true; html: string; url: string }
  | {
      ok: false;
      reason: 'cloudflare_challenge' | 'auth_required' | 'not_found' | 'network_error';
      status?: number;
      message: string;
    };
