import { describe, expect, it } from 'vitest';
import { isExtensionMessage } from '@/messaging/validation';

describe('messaging validation', () => {
  it('accepts valid messages', () => {
    expect(isExtensionMessage({ type: 'PING' })).toBe(true);
    expect(isExtensionMessage({ type: 'GET_SETTINGS' })).toBe(true);
    expect(isExtensionMessage({ type: 'UPDATE_SETTINGS', payload: { autoSync: false } })).toBe(true);
    expect(isExtensionMessage({ type: 'PAGE_CONTEXT_UPDATED', payload: null })).toBe(true);
    expect(
      isExtensionMessage({
        type: 'PAGE_CONTEXT_UPDATED',
        payload: {
          platform: 'leetcode',
          url: 'https://leetcode.com/problems/two-sum/',
        },
      }),
    ).toBe(true);
  });

  it('rejects malformed or unknown messages', () => {
    expect(isExtensionMessage(null)).toBe(false);
    expect(isExtensionMessage({})).toBe(false);
    expect(isExtensionMessage({ type: 'DELETE_EVERYTHING' })).toBe(false);
    expect(isExtensionMessage({ type: 'UPDATE_SETTINGS' })).toBe(false);
    expect(isExtensionMessage({ type: 'PAGE_CONTEXT_UPDATED', payload: { url: 'only-url' } })).toBe(
      false,
    );
  });
});
