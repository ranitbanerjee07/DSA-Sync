import {
  CodeforcesAdapter,
  GeeksforGeeksAdapter,
  LeetCodeAdapter,
  defaultAdapterRegistry,
  metadataToProblemContext,
} from '@/adapters';
import { sendMessage } from '@/messaging';
import type { PlatformAdapter, SubmissionEvent } from '@/types';
import { createLogger } from '@/utils/logger';

const logger = createLogger('ContentScript');

let lastReportedUrl = '';
let activeAdapter: PlatformAdapter | null = null;
let unsubscribeEvents: (() => void) | null = null;
let delayedRetryTimer: number | null = null;

function clearDelayedRetry(): void {
  if (delayedRetryTimer !== null) {
    window.clearTimeout(delayedRetryTimer);
    delayedRetryTimer = null;
  }
}

function startAdapterInstance(adapter: PlatformAdapter): void {
  if (
    adapter instanceof LeetCodeAdapter ||
    adapter instanceof CodeforcesAdapter ||
    adapter instanceof GeeksforGeeksAdapter
  ) {
    adapter.start();
  }
}

function stopAdapterInstance(adapter: PlatformAdapter): void {
  if (
    adapter instanceof LeetCodeAdapter ||
    adapter instanceof CodeforcesAdapter ||
    adapter instanceof GeeksforGeeksAdapter
  ) {
    adapter.stop();
  }
}

async function reportProblemContext(url: string, allowRetry = true): Promise<void> {
  const adapter = defaultAdapterRegistry.resolveProblemAdapter(url);
  if (!adapter) {
    await sendMessage({ type: 'PAGE_CONTEXT_UPDATED', payload: null }).catch(() => {});
    return;
  }

  const metadata = await adapter.extractProblemMetadata(url);
  if (!metadata) {
    await sendMessage({ type: 'PAGE_CONTEXT_UPDATED', payload: null }).catch(() => {});
    return;
  }

  // On submission detail pages for live adapters (LeetCode / Codeforces),
  // eagerly inspect the real submission record so the Popup reflects accurate status & code provenance.
  if (adapter instanceof LeetCodeAdapter || adapter instanceof CodeforcesAdapter) {
    const built = await adapter.buildNormalizedSubmission({ url });
    if (built?.submissionId) {
      if (built.verdict !== 'not_detected') {
        await sendMessage({ type: 'SUBMISSION_DETECTED', payload: built }).catch((err) => {
          logger.warn('Failed to forward inspected submission.', {
            error: err instanceof Error ? err.message : String(err),
          });
        });
        return;
      }

      await sendMessage({
        type: 'PAGE_CONTEXT_UPDATED',
        payload: metadataToProblemContext(metadata, {
          submissionStatus: built.verdict,
          submissionId: built.submissionId,
        }),
      }).catch(() => {});
      return;
    }
  }

  const context = metadataToProblemContext(metadata, {
    submissionStatus: 'not_detected',
    submissionId: null,
  });

  try {
    await sendMessage({
      type: 'PAGE_CONTEXT_UPDATED',
      payload: context,
    });
    logger.debug('Reported page context via adapter.', {
      platform: context.platform,
      slug: context.problemSlug,
      problemId: context.problemId,
      difficulty: context.difficulty,
    });
  } catch (error) {
    logger.warn('Could not report page context.', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  // Handle delayed SPA loading on LeetCode metadata fetch once.
  if (
    allowRetry &&
    adapter.id === 'leetcode' &&
    metadata.difficulty === 'unknown' &&
    metadata.problemId === null
  ) {
    clearDelayedRetry();
    delayedRetryTimer = window.setTimeout(() => {
      if (window.location.href === url) {
        void reportProblemContext(url, false);
      }
    }, 2500);
  }
}

async function handleSubmissionEvent(event: SubmissionEvent): Promise<void> {
  const adapter = defaultAdapterRegistry.getById(event.platform);
  if (!adapter) {
    return;
  }

  if (event.type === 'submit_initiated') {
    const metadata = await adapter.extractProblemMetadata(event.url);
    if (metadata) {
      await sendMessage({
        type: 'PAGE_CONTEXT_UPDATED',
        payload: metadataToProblemContext(metadata, {
          submissionStatus: 'not_detected',
          submissionId: event.submissionId,
        }),
      }).catch(() => {});
    }
    return;
  }

  if (event.type === 'verdict_updated') {
    const normalized = await adapter.buildNormalizedSubmission({
      url: event.url,
      submissionId: event.submissionId,
    });
    if (!normalized) {
      return;
    }

    try {
      await sendMessage({
        type: 'SUBMISSION_DETECTED',
        payload: normalized,
      });
      logger.info('Forwarded submission to background worker.', {
        platform: normalized.platform,
        submissionId: normalized.submissionId,
        verdict: normalized.verdict,
        hasCode: Boolean(normalized.sourceCode),
        provenance: normalized.codeProvenance,
      });
    } catch (error) {
      logger.warn('Failed to send detected submission.', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

function ensureAdapterStarted(url: string): void {
  const matching = defaultAdapterRegistry.resolvePlatform(url);
  if (!matching || matching === activeAdapter) {
    return;
  }

  if (activeAdapter) {
    unsubscribeEvents?.();
    unsubscribeEvents = null;
    stopAdapterInstance(activeAdapter);
    activeAdapter = null;
  }

  activeAdapter = matching;
  startAdapterInstance(matching);
  unsubscribeEvents = matching.onSubmissionEvent((event) => {
    void handleSubmissionEvent(event);
  });
}

async function onUrlChanged(force = false): Promise<void> {
  const currentUrl = window.location.href;
  if (!force && currentUrl === lastReportedUrl) {
    return;
  }
  lastReportedUrl = currentUrl;
  clearDelayedRetry();
  ensureAdapterStarted(currentUrl);
  await reportProblemContext(currentUrl, true);
}

function observeSpaNavigation(): void {
  let observedUrl = window.location.href;

  const observer = new MutationObserver(() => {
    if (window.location.href !== observedUrl) {
      observedUrl = window.location.href;
      void onUrlChanged(true);
    }
  });

  const targetNode = document.documentElement ?? document.body;
  if (targetNode) {
    observer.observe(targetNode, { childList: true, subtree: true });
  }

  window.addEventListener('popstate', () => {
    void onUrlChanged(true);
  });

  window.addEventListener('beforeunload', () => {
    clearDelayedRetry();
    unsubscribeEvents?.();
    unsubscribeEvents = null;
    if (activeAdapter) {
      stopAdapterInstance(activeAdapter);
      activeAdapter = null;
    }
  });
}

ensureAdapterStarted(window.location.href);
void onUrlChanged(true);
observeSpaNavigation();
