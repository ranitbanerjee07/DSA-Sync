import { AppError } from '@/utils/errors';
import {
  extractCsrfTokenFromCookie,
  isAuthErrorMessage,
  parseQuestionDataResponse,
  parseSubmissionDetailsResponse,
} from './parser';
import type {
  LeetCodeQuestionDataRaw,
  LeetCodeSubmissionDetailsRaw,
  ParsedLeetCodeQuestion,
  ParsedLeetCodeSubmissionDetails,
} from './types';

export const LEETCODE_GRAPHQL_URL = 'https://leetcode.com/graphql/';

const QUESTION_DATA_QUERY = `
  query questionData($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      questionId
      questionFrontendId
      title
      titleSlug
      difficulty
      content
      topicTags {
        name
        slug
      }
    }
  }
`;

const SUBMISSION_DETAILS_QUERY = `
  query submissionDetails($submissionId: Int!) {
    submissionDetails(submissionId: $submissionId) {
      code
      timestamp
      statusCode
      runtimeDisplay
      memoryDisplay
      runtimePercentile
      memoryPercentile
      lang {
        name
        verboseName
      }
      question {
        questionId
        questionFrontendId
        title
        titleSlug
        difficulty
        topicTags {
          name
          slug
        }
      }
    }
  }
`;

export interface LeetCodeApiOptions {
  fetchImpl?: typeof fetch;
  cookieString?: string;
}

function resolveCookieString(override?: string): string {
  if (override !== undefined) {
    return override;
  }
  if (typeof document !== 'undefined' && typeof document.cookie === 'string') {
    return document.cookie;
  }
  return '';
}

async function postGraphQL<T>(
  operationName: string,
  query: string,
  variables: Record<string, unknown>,
  options?: LeetCodeApiOptions,
): Promise<T> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new AppError('NETWORK_ERROR', 'Fetch API is unavailable in this environment.');
  }

  const csrfToken = extractCsrfTokenFromCookie(resolveCookieString(options?.cookieString));
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (csrfToken) {
    headers['x-csrftoken'] = csrfToken;
  }

  let response: Response;
  try {
    response = await fetchFn(LEETCODE_GRAPHQL_URL, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        operationName,
        query,
        variables,
      }),
    });
  } catch (error) {
    throw new AppError('NETWORK_ERROR', `Failed to reach LeetCode GraphQL API (${operationName}).`, {
      recoverable: true,
      cause: error,
    });
  }

  if (response.status === 401 || response.status === 403) {
    throw new AppError(
      'AUTH_REQUIRED',
      `LeetCode authentication required or access denied (HTTP ${response.status}). Please sign in to leetcode.com.`,
      { recoverable: true },
    );
  }

  if (!response.ok) {
    throw new AppError(
      'NETWORK_ERROR',
      `LeetCode GraphQL request (${operationName}) failed with HTTP ${response.status}.`,
      { recoverable: response.status >= 500 || response.status === 429 },
    );
  }

  let json: T & { errors?: Array<{ message?: string }> };
  try {
    json = (await response.json()) as T & { errors?: Array<{ message?: string }> };
  } catch (error) {
    throw new AppError('NETWORK_ERROR', `Invalid JSON returned from LeetCode (${operationName}).`, {
      recoverable: true,
      cause: error,
    });
  }

  if (Array.isArray(json.errors) && json.errors.length > 0) {
    const firstMsg = json.errors[0]?.message ?? 'GraphQL error';
    if (isAuthErrorMessage(firstMsg)) {
      throw new AppError(
        'AUTH_REQUIRED',
        `LeetCode authentication required: ${firstMsg}`,
        { recoverable: true },
      );
    }
    throw new AppError('NETWORK_ERROR', `LeetCode GraphQL error (${operationName}): ${firstMsg}`, {
      recoverable: true,
    });
  }

  return json;
}

export async function fetchLeetCodeQuestion(
  titleSlug: string,
  options?: LeetCodeApiOptions,
): Promise<ParsedLeetCodeQuestion | null> {
  const cleanSlug = titleSlug.trim();
  if (!cleanSlug) {
    return null;
  }

  const raw = await postGraphQL<LeetCodeQuestionDataRaw>(
    'questionData',
    QUESTION_DATA_QUERY,
    { titleSlug: cleanSlug },
    options,
  );
  return parseQuestionDataResponse(raw);
}

export async function fetchLeetCodeSubmissionDetails(
  submissionId: string,
  options?: LeetCodeApiOptions,
): Promise<ParsedLeetCodeSubmissionDetails | null> {
  const numericId = Number(submissionId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return null;
  }

  const raw = await postGraphQL<LeetCodeSubmissionDetailsRaw>(
    'submissionDetails',
    SUBMISSION_DETAILS_QUERY,
    { submissionId: numericId },
    options,
  );
  return parseSubmissionDetailsResponse(raw);
}
