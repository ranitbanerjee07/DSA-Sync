import { AppError } from '@/utils/errors';
import { redactString } from '@/utils/logger';

export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';

export interface GitHubClientOptions {
  token: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export interface GitHubRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * Minimal, typed GitHub REST API client.
 * Never logs Authorization headers or raw token values, and redacts any
 * token-like strings from surfaced error messages.
 */
export class GitHubApiClient {
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(options: GitHubClientOptions) {
    const cleanToken = options.token.trim();
    if (!cleanToken) {
      throw new AppError('AUTH_REQUIRED', 'GitHub authorization token is missing.');
    }
    this.token = cleanToken;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.baseUrl = (options.baseUrl ?? GITHUB_API_BASE).replace(/\/+$/, '');
  }

  async request<T>(path: string, options: GitHubRequestOptions = {}): Promise<T> {
    if (typeof this.fetchImpl !== 'function') {
      throw new AppError('NETWORK_ERROR', 'Fetch API is unavailable in this environment.');
    }

    const url = `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const method = options.method ?? 'GET';

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      ...options.headers,
    };

    const init: RequestInit = {
      method,
      headers,
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, init);
    } catch (error) {
      const detail = error instanceof Error ? redactString(error.message) : 'Network failure';
      throw new AppError(
        'NETWORK_ERROR',
        `Unable to reach GitHub API: ${detail}`,
        { recoverable: true, cause: error },
      );
    }

    if (response.ok) {
      if (response.status === 204) {
        return undefined as T;
      }
      try {
        return (await response.json()) as T;
      } catch (error) {
        throw new AppError('NETWORK_ERROR', 'GitHub API returned invalid JSON.', {
          recoverable: true,
          cause: error,
        });
      }
    }

    let apiMessage = '';
    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload?.message === 'string') {
        apiMessage = redactString(payload.message);
      }
    } catch {
      apiMessage = '';
    }

    const suffix = apiMessage ? `: ${apiMessage}` : '';

    if (response.status === 401) {
      throw new AppError(
        'AUTH_REQUIRED',
        `GitHub token is invalid, expired, or revoked (HTTP 401)${suffix}.`,
        { recoverable: true },
      );
    }

    if (response.status === 403) {
      const remaining = response.headers?.get?.('x-ratelimit-remaining');
      const resetHeader = response.headers?.get?.('x-ratelimit-reset');
      if (remaining === '0') {
        const resetAt =
          resetHeader && Number.isFinite(Number(resetHeader))
            ? new Date(Number(resetHeader) * 1000).toISOString()
            : 'later';
        throw new AppError(
          'RATE_LIMITED',
          `GitHub API rate limit exceeded. Try again after ${resetAt}.`,
          { recoverable: true },
        );
      }
      throw new AppError(
        'PERMISSION_DENIED',
        `GitHub denied access (HTTP 403)${suffix}. Ensure your Fine-Grained PAT has Contents: Read and write on this repository.`,
        { recoverable: true },
      );
    }

    if (response.status === 404) {
      throw new AppError(
        'NOT_FOUND',
        `GitHub resource not found or inaccessible with this token (HTTP 404)${suffix}.`,
        { recoverable: true },
      );
    }

    if (response.status === 409 || response.status === 422) {
      throw new AppError(
        'CONFLICT',
        `GitHub rejected the request (HTTP ${response.status})${suffix}.`,
        { recoverable: true },
      );
    }

    throw new AppError(
      'NETWORK_ERROR',
      `GitHub API failed with HTTP ${response.status}${suffix}.`,
      { recoverable: response.status >= 500 || response.status === 429 },
    );
  }
}
