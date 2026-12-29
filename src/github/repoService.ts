import type {
  GitHubRepoSummary,
  GitHubRepoValidationResult,
  GitHubUser,
} from '@/types';
import { AppError } from '@/utils/errors';
import type { GitHubApiClient } from './client';

interface RawGitHubUser {
  login: string;
  id: number;
  name?: string | null;
  avatar_url?: string | null;
}

interface RawGitHubRepo {
  name: string;
  full_name: string;
  owner?: { login?: string };
  default_branch: string;
  private: boolean;
  size?: number;
  html_url: string;
  permissions?: {
    admin?: boolean;
    maintain?: boolean;
    push?: boolean;
    triage?: boolean;
    pull?: boolean;
  };
}

interface RawGitHubBranch {
  name: string;
}

function validateRepoIdentifier(owner: string, repo: string): { owner: string; repo: string } {
  const cleanOwner = owner.trim();
  const cleanRepo = repo.trim();
  if (!cleanOwner || !cleanRepo) {
    throw new AppError('VALIDATION_ERROR', 'Repository owner and name are required.');
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(cleanOwner) || !/^[A-Za-z0-9_.-]+$/.test(cleanRepo)) {
    throw new AppError('VALIDATION_ERROR', 'Repository owner or name contains invalid characters.');
  }
  return { owner: cleanOwner, repo: cleanRepo };
}

function mapRepoSummary(raw: RawGitHubRepo): GitHubRepoSummary {
  return {
    owner: raw.owner?.login ?? raw.full_name.split('/')[0] ?? '',
    name: raw.name,
    fullName: raw.full_name,
    defaultBranch: raw.default_branch,
    private: Boolean(raw.private),
    canPush: Boolean(raw.permissions?.push ?? raw.permissions?.admin ?? raw.permissions?.maintain),
    isEmpty: (raw.size ?? 0) === 0,
    htmlUrl: raw.html_url,
  };
}

export async function getAuthenticatedUser(client: GitHubApiClient): Promise<GitHubUser> {
  const raw = await client.request<RawGitHubUser>('/user');
  return {
    login: raw.login,
    id: raw.id,
    name: raw.name ?? null,
    avatarUrl: raw.avatar_url ?? null,
  };
}

export async function listAccessibleRepositories(
  client: GitHubApiClient,
): Promise<GitHubRepoSummary[]> {
  const repos = await client.request<RawGitHubRepo[]>(
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
  );
  if (!Array.isArray(repos)) {
    return [];
  }
  return repos.map(mapRepoSummary);
}

export async function listBranches(
  client: GitHubApiClient,
  owner: string,
  repo: string,
): Promise<string[]> {
  const clean = validateRepoIdentifier(owner, repo);
  const branches = await client.request<RawGitHubBranch[]>(
    `/repos/${encodeURIComponent(clean.owner)}/${encodeURIComponent(clean.repo)}/branches?per_page=100`,
  );
  return Array.isArray(branches) ? branches.map((b) => b.name) : [];
}

/**
 * Validates that:
 * 1. The target repository exists and is readable by the token.
 * 2. The token indicates push/write permission (`permissions.push`).
 * 3. The target branch exists (or clearly reports an empty repository).
 *
 * Note: For Fine-Grained PATs, GitHub validates fine-grained `Contents: write`
 * definitively on write operations; we surface both `canPush` and branch checks.
 */
export async function validateRepositoryAccess(
  client: GitHubApiClient,
  owner: string,
  repo: string,
  branch: string,
): Promise<GitHubRepoValidationResult> {
  const clean = validateRepoIdentifier(owner, repo);
  const targetBranch = branch.trim() || 'main';

  const rawRepo = await client.request<RawGitHubRepo>(
    `/repos/${encodeURIComponent(clean.owner)}/${encodeURIComponent(clean.repo)}`,
  );
  const summary = mapRepoSummary(rawRepo);
  const availableBranches = await listBranches(client, clean.owner, clean.repo);
  const isEmpty = availableBranches.length === 0;
  const branchExists = availableBranches.includes(targetBranch);

  if (!summary.canPush && rawRepo.permissions !== undefined) {
    return {
      valid: false,
      owner: summary.owner,
      name: summary.name,
      branch: targetBranch,
      defaultBranch: summary.defaultBranch,
      private: summary.private,
      canPush: false,
      branchExists,
      isEmpty,
      availableBranches,
      message: 'Token can read this repository but lacks write (push) permission.',
    };
  }

  if (isEmpty) {
    return {
      valid: true,
      owner: summary.owner,
      name: summary.name,
      branch: targetBranch,
      defaultBranch: summary.defaultBranch,
      private: summary.private,
      canPush: summary.canPush || rawRepo.permissions === undefined,
      branchExists: false,
      isEmpty: true,
      availableBranches,
      message: `Repository "${summary.fullName}" is empty. The first uploaded file will initialize branch "${targetBranch}".`,
    };
  }

  if (!branchExists) {
    return {
      valid: false,
      owner: summary.owner,
      name: summary.name,
      branch: targetBranch,
      defaultBranch: summary.defaultBranch,
      private: summary.private,
      canPush: summary.canPush || rawRepo.permissions === undefined,
      branchExists: false,
      isEmpty: false,
      availableBranches,
      message: `Branch "${targetBranch}" was not found. Available branches: ${availableBranches.join(', ')}.`,
    };
  }

  return {
    valid: true,
    owner: summary.owner,
    name: summary.name,
    branch: targetBranch,
    defaultBranch: summary.defaultBranch,
    private: summary.private,
    canPush: summary.canPush || rawRepo.permissions === undefined,
    branchExists: true,
    isEmpty: false,
    availableBranches,
    message: `Verified access to ${summary.fullName} (branch "${targetBranch}").`,
  };
}
