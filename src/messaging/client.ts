import type { ExtensionMessage, ExtensionResponse } from '@/types';
import { AppError } from '@/utils/errors';

export async function sendMessage<T>(message: ExtensionMessage): Promise<T> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    throw new AppError(
      'MESSAGING_ERROR',
      'Chrome runtime messaging is unavailable in this environment.',
      { recoverable: false },
    );
  }

  let response: ExtensionResponse<T> | undefined;
  try {
    response = (await chrome.runtime.sendMessage(message)) as ExtensionResponse<T> | undefined;
  } catch (error) {
    throw new AppError('MESSAGING_ERROR', 'Failed to communicate with background service worker.', {
      recoverable: true,
      cause: error,
    });
  }

  if (!response) {
    throw new AppError('MESSAGING_ERROR', 'No response received from background service worker.', {
      recoverable: true,
    });
  }

  if (!response.ok) {
    throw new AppError(
      response.error.code as AppError['code'],
      response.error.message,
      { recoverable: response.error.recoverable },
    );
  }

  return response.data;
}
