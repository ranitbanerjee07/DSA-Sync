import type {
  GitHubExistingFile,
  GitHubFileWriteInput,
  GitHubFileWriteResult,
} from '@/types';
import { AppError } from '@/utils/errors';
import type { GitHubApiClient } from './client';
import { encodeGitHubPath, encodeUtf8Base64 } from './encoding';

interface RawContentGetResponse {
  path: string;
  sha: string;
  html_url?: string | null;
}

interface RawContentPutResponse {
  content?: {
    path?: string;
    sha?: string;
  };
  commit?: {
    sha?: string;
    html_url?: string;
  };
}

export function sanitizeRepoFilePath(rawPath: string): string {
  const cleaned = rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');

  if (!cleaned) {
    throw new AppError('VALIDATION_ERROR', 'File path cannot be empty.');
  }
  const segments = cleaned.split('/');
  if (segments.some((s) => s === '..' || s === '.' || s.length === 0)) {
    throw new AppError('VALIDATION_ERROR', `Invalid repository file path: "${rawPath}".`);
  }
  return cleaned;
}

export async function getRepositoryFile(
  client: GitHubApiClient,
  owner: string,
  repo: string,
  filePath: string,
  branch: string,
): Promise<GitHubExistingFile | null> {
  const safePath = sanitizeRepoFilePath(filePath);
  const encodedPath = encodeGitHubPath(safePath);
  const query = branch.trim() ? `?ref=${encodeURIComponent(branch.trim())}` : '';

  try {
    const raw = await client.request<RawContentGetResponse>(
      `/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/contents/${encodedPath}${query}`,
    );
    return {
      path: raw.path,
      sha: raw.sha,
      htmlUrl: raw.html_url ?? null,
    };
  } catch (error) {
    if (error instanceof AppError && error.code === 'NOT_FOUND') {
      return null;
    }
    throw error;
  }
}

/**
 * Creates a new file or updates an existing file via the GitHub Contents API.
 * - Uses UTF-8 safe Base64 encoding.
 * - Automatically looks up the existing file SHA when not provided so updates
 *   succeed cleanly and new files omit `sha`.
 */
export async function createOrUpdateRepositoryFile(
  client: GitHubApiClient,
  input: GitHubFileWriteInput,
): Promise<GitHubFileWriteResult> {
  const safePath = sanitizeRepoFilePath(input.path);
  const owner = input.owner.trim();
  const repo = input.repo.trim();
  const branch = input.branch.trim() || 'main';
  const commitMessage = input.message.trim() || `Add ${safePath}`;

  if (!owner || !repo) {
    throw new AppError('VALIDATION_ERROR', 'Repository owner and name are required.');
  }

  let existingSha = input.sha;
  if (existingSha === undefined) {
    const existing = await getRepositoryFile(client, owner, repo, safePath, branch);
    existingSha = existing?.sha;
  }

  const encodedPath = encodeGitHubPath(safePath);
  const payload: Record<string, unknown> = {
    message: commitMessage,
    content: encodeUtf8Base64(input.content),
    branch,
  };
  if (existingSha) {
    payload.sha = existingSha;
  }

  const raw = await client.request<RawContentPutResponse>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

  return {
    path: raw.content?.path ?? safePath,
    sha: raw.content?.sha ?? '',
    commitSha: raw.commit?.sha ?? '',
    commitUrl: raw.commit?.html_url ?? `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(branch)}/${encodedPath}`,
    action: existingSha ? 'updated' : 'created',
  };
}
