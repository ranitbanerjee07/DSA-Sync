import { logStore, settingsStore, syncStateStore } from '@/storage';
import { createLogger, setLogSink } from '@/utils/logger';
import { handleMessage } from './messageRouter';

setLogSink((entry) => logStore.append(entry));

const logger = createLogger('Background');

chrome.runtime.onInstalled.addListener((details) => {
  void (async () => {
    try {
      await settingsStore.get();
      logger.info('Extension installed/updated.', { reason: details.reason });
    } catch (error) {
      logger.error('Initialization failed during onInstalled.', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void syncStateStore.removeTabContext(tabId).catch((error) => {
    logger.warn('Failed to clear closed tab context.', {
      tabId,
      error: error instanceof Error ? error.message : String(error),
    });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  void handleMessage(message, sender)
    .then((response) => sendResponse(response))
    .catch((error) => {
      logger.error('Unhandled error in message listener.', {
        error: error instanceof Error ? error.message : String(error),
      });
      sendResponse({
        ok: false,
        error: {
          code: 'UNKNOWN_ERROR',
          message: 'An unexpected error occurred in the service worker.',
          recoverable: true,
        },
      });
    });

  // Keep message channel open for async sendResponse.
  return true;
});
