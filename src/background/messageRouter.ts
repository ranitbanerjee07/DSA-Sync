import { DEFAULT_GITHUB_CONNECTION, DEFAULT_SYNC_STATE } from '@/config/constants';
import { getMissingSyncFields, isSyncableSubmission } from '@/adapters/base/normalizeSubmission';
import {
  GitHubApiClient,
  GitHubSyncEngine,
  getAuthenticatedUser,
  githubAuthStore,
  listAccessibleRepositories,
  validateRepositoryAccess,
} from '@/github';
import { isExtensionMessage } from '@/messaging/validation';
import { logStore, settingsStore, syncStateStore } from '@/storage';
import type { ExtensionMessage, ExtensionResponse, StatusSnapshot } from '@/types';
import { AppError, toErrorPayload } from '@/utils/errors';
import { createLogger } from '@/utils/logger';
import { detectProblemContextFromUrl } from '@/utils/platformDetector';

const logger = createLogger('MessageRouter');

const githubSyncEngine = new GitHubSyncEngine({
  getToken: () => githubAuthStore.getToken(),
});

async function createAuthorizedClient(): Promise<GitHubApiClient> {
  const token = await githubAuthStore.getToken();
  if (!token) {
    throw new AppError('AUTH_REQUIRED', 'GitHub is not connected. Add a Fine-Grained PAT in Settings.');
  }
  return new GitHubApiClient({ token });
}

export async function resolveProblemContext(tabId?: number) {
  if (tabId !== undefined) {
    const storedContext = await syncStateStore.getTabContext(tabId);
    if (storedContext) {
      return storedContext;
    }

    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.url) {
        return detectProblemContextFromUrl(tab.url);
      }
    } catch {
      // Tab may have been closed or URL may be restricted without activeTab access.
    }
  }
  return null;
}

export async function handleMessage(
  rawMessage: unknown,
  sender: chrome.runtime.MessageSender,
): Promise<ExtensionResponse<unknown>> {
  if (!isExtensionMessage(rawMessage)) {
    logger.warn('Received invalid runtime message.');
    return {
      ok: false,
      error: {
        code: 'INVALID_MESSAGE',
        message: 'Malformed or unsupported extension message.',
        recoverable: false,
      },
    };
  }

  const message: ExtensionMessage = rawMessage;

  try {
    switch (message.type) {
      case 'PING':
        return { ok: true, data: { alive: true, timestamp: new Date().toISOString() } };

      case 'GET_SETTINGS': {
        const settings = await settingsStore.get();
        return { ok: true, data: settings };
      }

      case 'UPDATE_SETTINGS': {
        const updated = await settingsStore.update(message.payload);
        logger.info('Settings updated.', {
          owner: updated.github.owner || null,
          repo: updated.github.name || null,
          branch: updated.github.branch,
          topicOrganization: updated.topicOrganization,
        });
        return { ok: true, data: updated };
      }

      case 'RESET_SETTINGS': {
        const defaults = await settingsStore.reset();
        logger.info('Settings reset to defaults.');
        return { ok: true, data: defaults };
      }

      case 'GET_STATUS': {
        const targetTabId = message.payload?.tabId ?? sender.tab?.id;
        const [problemContext, githubConnection, syncState, settings] = await Promise.all([
          resolveProblemContext(targetTabId),
          syncStateStore.getGitHubConnection(),
          syncStateStore.getSyncState(),
          settingsStore.get(),
        ]);

        const snapshot: StatusSnapshot = {
          problemContext,
          githubConnection,
          syncState,
          settings,
        };
        return { ok: true, data: snapshot };
      }

      case 'PAGE_CONTEXT_UPDATED': {
        const tabId = sender.tab?.id;
        if (tabId !== undefined) {
          await syncStateStore.setTabContext(tabId, message.payload);
          logger.debug('Updated tab context.', {
            tabId,
            platform: message.payload?.platform ?? null,
            problemSlug: message.payload?.problemSlug ?? null,
            verdict: message.payload?.submissionStatus ?? null,
          });
        }
        return { ok: true, data: { recorded: tabId !== undefined } };
      }

      case 'SUBMISSION_DETECTED': {
        const submission = message.payload;
        const tabId = sender.tab?.id;
        if (tabId !== undefined) {
          await Promise.all([
            syncStateStore.setCapturedSubmission(tabId, submission),
            syncStateStore.setTabContext(tabId, {
              platform: submission.platform,
              problemId: submission.problemId,
              problemSlug: submission.slug,
              title: submission.title,
              url: submission.url,
              difficulty: submission.difficulty,
              submissionStatus: submission.verdict,
              submissionId: submission.submissionId,
              detectedAt: submission.submissionTimestamp ?? new Date().toISOString(),
            }),
          ]);
        }
        logger.info('Captured submission.', {
          platform: submission.platform,
          submissionId: submission.submissionId,
          slug: submission.slug,
          verdict: submission.verdict,
          language: submission.language,
          hasCode: Boolean(submission.sourceCode),
          codeProvenance: submission.codeProvenance,
        });
        return {
          ok: true,
          data: {
            recorded: true,
            verdict: submission.verdict,
            hasCode: Boolean(submission.sourceCode),
          },
        };
      }

      case 'GITHUB_CONNECT': {
        const rawToken = message.payload.token.trim();
        if (!rawToken) {
          throw new AppError('VALIDATION_ERROR', 'Please enter a GitHub Fine-Grained PAT.');
        }

        const client = new GitHubApiClient({ token: rawToken });
        let user;
        try {
          user = await getAuthenticatedUser(client);
        } catch (error) {
          const payload = toErrorPayload(error);
          await syncStateStore.setGitHubConnection({
            status: 'error',
            username: null,
            lastCheckedAt: new Date().toISOString(),
            errorMessage: payload.message,
          });
          throw error;
        }

        await githubAuthStore.setToken(rawToken);
        const connection = {
          status: 'connected' as const,
          username: user.login,
          lastCheckedAt: new Date().toISOString(),
          errorMessage: null,
        };
        await syncStateStore.setGitHubConnection(connection);
        logger.info('GitHub connected.', { username: user.login });

        // Never return the raw token back to the UI.
        return { ok: true, data: connection };
      }

      case 'GITHUB_DISCONNECT': {
        await Promise.all([
          githubAuthStore.clearToken(),
          syncStateStore.setGitHubConnection(DEFAULT_GITHUB_CONNECTION),
          syncStateStore.setSyncState(DEFAULT_SYNC_STATE),
        ]);
        logger.info('GitHub disconnected and local token cleared.');
        return { ok: true, data: DEFAULT_GITHUB_CONNECTION };
      }

      case 'GITHUB_LIST_REPOS': {
        const client = await createAuthorizedClient();
        const repos = await listAccessibleRepositories(client);
        return { ok: true, data: repos };
      }

      case 'GITHUB_VALIDATE_REPO': {
        const client = await createAuthorizedClient();
        const result = await validateRepositoryAccess(
          client,
          message.payload.owner,
          message.payload.name,
          message.payload.branch,
        );
        logger.info('Validated GitHub repository access.', {
          repo: `${result.owner}/${result.name}`,
          branch: result.branch,
          valid: result.valid,
          canPush: result.canPush,
          isEmpty: result.isEmpty,
        });
        return { ok: true, data: result };
      }

      case 'MANUAL_SYNC_REQUEST': {
        const tabId = message.payload?.tabId ?? sender.tab?.id;
        const captured =
          tabId !== undefined ? await syncStateStore.getCapturedSubmission(tabId) : null;
        if (!captured) {
          throw new AppError(
            'VALIDATION_ERROR',
            'No captured submission on this tab yet. Submit or open an accepted solution first.',
          );
        }

        if (!isSyncableSubmission(captured)) {
          const missing = getMissingSyncFields(captured);
          throw new AppError(
            'VALIDATION_ERROR',
            `Submission is not ready to sync (missing/non-accepted: ${missing.join(', ')}).`,
          );
        }

        const settings = await settingsStore.get();
        await syncStateStore.setSyncState({
          status: 'syncing',
          lastSyncedAt: null,
          lastProblemTitle: captured.title,
          lastCommitUrl: null,
          lastError: null,
        });

        const outcome = await githubSyncEngine.syncSubmission(captured, settings);
        if (outcome.status === 'synced') {
          await syncStateStore.setSyncState({
            status: 'synced',
            lastSyncedAt: outcome.result.committedAt,
            lastProblemTitle: captured.title,
            lastCommitUrl: outcome.result.commitUrl,
            lastError: null,
          });
          return { ok: true, data: outcome };
        }

        if (outcome.status === 'needs_confirmation') {
          await syncStateStore.setSyncState({
            status: 'needs_confirmation',
            lastSyncedAt: null,
            lastProblemTitle: captured.title,
            lastCommitUrl: null,
            lastError: null,
          });
          return { ok: true, data: outcome };
        }

        if (outcome.status === 'error') {
          await syncStateStore.setSyncState({
            status: 'error',
            lastSyncedAt: null,
            lastProblemTitle: captured.title,
            lastCommitUrl: null,
            lastError: outcome.message,
          });
          throw new AppError(outcome.code as AppError['code'], outcome.message, {
            recoverable: outcome.recoverable,
          });
        }

        return { ok: true, data: outcome };
      }

      case 'GET_LOGS': {
        const logs = await logStore.getAll();
        return { ok: true, data: logs };
      }

      case 'CLEAR_LOGS': {
        await logStore.clear();
        return { ok: true, data: { cleared: true } };
      }
    }
  } catch (error) {
    const payload = toErrorPayload(error);
    if (payload.code !== 'NOT_IMPLEMENTED') {
      logger.error('Message handler failed.', {
        type: message.type,
        code: payload.code,
        message: payload.message,
      });
    }
    return { ok: false, error: payload };
  }
}
