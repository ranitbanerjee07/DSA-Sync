export interface GitHubUser {
  login: string;
  id: number;
  name: string | null;
  avatarUrl: string | null;
}

export interface GitHubRepoSummary {
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
  isEmpty: boolean;
  htmlUrl: string;
}

export interface GitHubRepoValidationResult {
  valid: boolean;
  owner: string;
  name: string;
  branch: string;
  defaultBranch: string;
  private: boolean;
  canPush: boolean;
  branchExists: boolean;
  isEmpty: boolean;
  availableBranches: string[];
  message: string;
}

export interface GitHubExistingFile {
  path: string;
  sha: string;
  htmlUrl: string | null;
}

export interface GitHubFileWriteInput {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  content: string;
  message: string;
  sha?: string;
}

export interface GitHubFileWriteResult {
  path: string;
  sha: string;
  commitSha: string;
  commitUrl: string;
  action: 'created' | 'updated';
}
