export const LEETCODE_BRIDGE_CHANNEL = '__DSA_SYNC_LC_BRIDGE__' as const;

export interface LeetCodeSubmitBridgeMessage {
  channel: typeof LEETCODE_BRIDGE_CHANNEL;
  type: 'LEETCODE_SUBMIT_INITIATED';
  payload: {
    submissionId: string;
    slug: string | null;
    typedCode: string | null;
    lang: string | null;
    timestamp: string;
  };
}

export interface LeetCodeCheckBridgeMessage {
  channel: typeof LEETCODE_BRIDGE_CHANNEL;
  type: 'LEETCODE_SUBMISSION_CHECK';
  payload: {
    submissionId: string;
    state: string;
    statusCode: number | null;
    statusMsg: string | null;
    lang: string | null;
    runtimeDisplay: string | null;
    memoryDisplay: string | null;
    runtimePercentile: number | null;
    memoryPercentile: number | null;
    timestamp: string;
  };
}

export type LeetCodeBridgeMessage =
  | LeetCodeSubmitBridgeMessage
  | LeetCodeCheckBridgeMessage;

export interface LeetCodeTopicTag {
  name?: string | null;
  slug?: string | null;
}

export interface LeetCodeQuestionDataRaw {
  data?: {
    question?: {
      questionId?: string | null;
      questionFrontendId?: string | null;
      title?: string | null;
      titleSlug?: string | null;
      difficulty?: string | null;
      content?: string | null;
      topicTags?: Array<LeetCodeTopicTag | null> | null;
    } | null;
  } | null;
  errors?: Array<{ message?: string }>;
}

export interface LeetCodeSubmissionDetailsRaw {
  data?: {
    submissionDetails?: {
      code?: string | null;
      timestamp?: number | null;
      statusCode?: number | null;
      runtimeDisplay?: string | null;
      memoryDisplay?: string | null;
      runtimePercentile?: number | null;
      memoryPercentile?: number | null;
      lang?: {
        name?: string | null;
        verboseName?: string | null;
      } | null;
      question?: {
        questionId?: string | null;
        questionFrontendId?: string | null;
        title?: string | null;
        titleSlug?: string | null;
        difficulty?: string | null;
        topicTags?: Array<LeetCodeTopicTag | null> | null;
      } | null;
    } | null;
  } | null;
  errors?: Array<{ message?: string }>;
}

export interface LeetCodeCheckResponseRaw {
  state?: string | null;
  status_code?: number | null;
  status_msg?: string | null;
  lang?: string | null;
  status_runtime?: string | null;
  status_memory?: string | null;
  runtime_percentile?: number | null;
  memory_percentile?: number | null;
  task_finish_time?: number | null;
}

export interface ParsedLeetCodeQuestion {
  problemId: string | null;
  title: string | null;
  slug: string | null;
  difficulty: 'easy' | 'medium' | 'hard' | 'unknown';
  topics: string[];
  statementHtml: string | null;
}

export interface ParsedLeetCodeSubmissionDetails {
  code: string | null;
  submissionTimestamp: string | null;
  verdict:
    | 'accepted'
    | 'not_detected'
    | 'wrong_answer'
    | 'time_limit_exceeded'
    | 'runtime_error'
    | 'compile_error'
    | 'unknown';
  languageRaw: string | null;
  metrics: {
    runtimeDisplay: string | null;
    runtimePercentile: number | null;
    memoryDisplay: string | null;
    memoryPercentile: number | null;
  };
  question: {
    problemId: string | null;
    title: string | null;
    slug: string | null;
    difficulty: 'easy' | 'medium' | 'hard' | 'unknown';
    topics: string[];
  };
}
