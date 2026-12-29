import type { Difficulty, SubmissionMetrics, SubmissionVerdict } from '@/types';

export const GFG_BRIDGE_CHANNEL = '__DSA_SYNC_GFG_BRIDGE__' as const;

export interface GfgSubmitBridgeMessage {
  channel: typeof GFG_BRIDGE_CHANNEL;
  type: 'GFG_SUBMIT_INITIATED';
  payload: {
    submissionId: string | null;
    slug: string | null;
    problemId: string | null;
    userCode: string | null;
    languageRaw: string | null;
    timestamp: string;
  };
}

export interface GfgResultBridgeMessage {
  channel: typeof GFG_BRIDGE_CHANNEL;
  type: 'GFG_SUBMISSION_RESULT';
  payload: {
    submissionId: string | null;
    slug: string | null;
    problemId: string | null;
    verdict: SubmissionVerdict;
    userCode: string | null;
    languageRaw: string | null;
    runtimeDisplay: string | null;
    memoryDisplay: string | null;
    timestamp: string;
  };
}

export interface GfgProblemMetaBridgeMessage {
  channel: typeof GFG_BRIDGE_CHANNEL;
  type: 'GFG_PROBLEM_META';
  payload: {
    problemId: string | null;
    title: string | null;
    slug: string | null;
    difficulty: Difficulty;
    topics: string[];
  };
}

export interface GfgAuthErrorBridgeMessage {
  channel: typeof GFG_BRIDGE_CHANNEL;
  type: 'GFG_AUTH_ERROR';
  payload: {
    status: number;
    endpoint: string;
    timestamp: string;
  };
}

export type GfgBridgeMessage =
  | GfgSubmitBridgeMessage
  | GfgResultBridgeMessage
  | GfgProblemMetaBridgeMessage
  | GfgAuthErrorBridgeMessage;

export interface ParsedGfgSubmitBody {
  userCode: string | null;
  languageRaw: string | null;
  problemId: string | null;
  slug: string | null;
}

export interface ParsedGfgResult {
  submissionId: string | null;
  problemId: string | null;
  verdict: SubmissionVerdict;
  userCode: string | null;
  languageRaw: string | null;
  metrics: SubmissionMetrics;
  timestamp: string | null;
}

export interface ParsedGfgMetadata {
  problemId: string | null;
  title: string | null;
  slug: string | null;
  difficulty: Difficulty;
  topics: string[];
}
