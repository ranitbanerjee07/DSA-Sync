import type { SubmissionSyncPort, SyncOutcome } from '@/sync/types';
import type { SyncableSubmission, UserSettings } from '@/types';
import { normalizeError } from '@/utils/errors';
import { createLogger } from '@/utils/logger';
import { GitHubApiClient } from './client';
import { createOrUpdateRepositoryFile } from './fileService';

const logger = createLogger('GitHubSyncEngine');

function slugSegment(input: string): string {
  const cleaned = input
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return cleaned || 'uncategorized';
}

export function buildSubmissionFilePath(
  submission: SyncableSubmission,
  settings: UserSettings,
): string {
  const root = settings.github.rootFolder
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const topic = slugSegment(submission.canonicalTopic ?? submission.topics[0] ?? 'Uncategorized');
  const problemFolder = slugSegment(`${submission.platform}-${submission.slug}`);
  const fileName = `solution.${submission.fileExtension}`;

  const parts: string[] = [];
  if (root) parts.push(root);

  if (settings.topicOrganization === 'topic-first') {
    parts.push(topic, problemFolder, fileName);
  } else if (settings.topicOrganization === 'platform-first') {
    parts.push(submission.platform, topic, `${slugSegment(submission.slug)}`, fileName);
  } else {
    parts.push(problemFolder, fileName);
  }

  return parts.join('/');
}

export interface GitHubSyncEngineOptions {
  getToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

/**
 * Platform-independent GitHub synchronization engine.
 * Contains ZERO imports or conditionals tied to LeetCode, Codeforces, or GeeksforGeeks.
 */
export class GitHubSyncEngine implements SubmissionSyncPort {
  constructor(private readonly options: GitHubSyncEngineOptions) {}

  async syncSubmission(
    submission: SyncableSubmission,
    settings: UserSettings,
  ): Promise<SyncOutcome> {
    if (!settings.github.owner.trim() || !settings.github.name.trim()) {
      return {
        status: 'error',
        code: 'VALIDATION_ERROR',
        message: 'GitHub repository owner and name must be configured in Settings.',
        recoverable: true,
      };
    }

    if (settings.confirmBeforeUpload) {
      return {
        status: 'needs_confirmation',
        submissionId: submission.submissionId,
      };
    }

    const token = await this.options.getToken();
    if (!token) {
      return {
        status: 'error',
        code: 'AUTH_REQUIRED',
        message: 'GitHub is not connected. Add a Fine-Grained PAT in Settings.',
        recoverable: true,
      };
    }

    const client = new GitHubApiClient({
      token,
      fetchImpl: this.options.fetchImpl,
    });

    const targetPath = buildSubmissionFilePath(submission, settings);
    const commitMessage = `Add ${submission.title} (${submission.language})`;

    try {
      const result = await createOrUpdateRepositoryFile(client, {
        owner: settings.github.owner,
        repo: settings.github.name,
        branch: settings.github.branch || 'main',
        path: targetPath,
        content: submission.sourceCode,
        message: commitMessage,
      });

      logger.info('Synced submission file to GitHub.', {
        path: result.path,
        action: result.action,
        commitSha: result.commitSha,
      });

      return {
        status: 'synced',
        result: {
          commitSha: result.commitSha,
          commitUrl: result.commitUrl,
          filesCommitted: [result.path],
          committedAt: new Date().toISOString(),
        },
      };
    } catch (error) {
      const normalized = normalizeError(error);
      logger.error('GitHub sync failed.', {
        code: normalized.code,
        message: normalized.message,
      });
      return {
        status: 'error',
        code: normalized.code,
        message: normalized.message,
        recoverable: normalized.recoverable,
      };
    }
  }
}
