import {
  isLeetCodeRunCodeUrl,
  parseCheckResponse,
  parseLeetCodeSlugFromSubmitUrl,
  parseLeetCodeSubmissionIdFromCheckUrl,
} from './parser';
import {
  LEETCODE_BRIDGE_CHANNEL,
  type LeetCodeCheckResponseRaw,
} from './types';

declare global {
  interface Window {
    __DSA_SYNC_LC_BRIDGE_INSTALLED__?: boolean;
  }
}

function resolveRequestUrl(input: RequestInfo | URL): string | null {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.url;
  }
  return null;
}

function resolveAbsoluteUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl, window.location.origin).href;
  } catch {
    return rawUrl;
  }
}

function resolveRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) {
    return init.method.toUpperCase();
  }
  if (typeof Request !== 'undefined' && input instanceof Request && input.method) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function parseSubmitBody(init?: RequestInit): { typedCode: string | null; lang: string | null } {
  if (!init?.body || typeof init.body !== 'string') {
    return { typedCode: null, lang: null };
  }
  try {
    const parsed = JSON.parse(init.body) as Record<string, unknown>;
    return {
      typedCode: typeof parsed.typed_code === 'string' ? parsed.typed_code : null,
      lang: typeof parsed.lang === 'string' ? parsed.lang : null,
    };
  } catch {
    return { typedCode: null, lang: null };
  }
}

function postToIsolatedWorld(message: unknown): void {
  window.postMessage(message, window.location.origin);
}

/**
 * Passive MAIN-world fetch observer for LeetCode.
 * - Preserves original fetch arguments, return value, and errors.
 * - Explicitly ignores /interpret_solution/ (Run Code).
 * - Never reads or touches GitHub tokens or chrome.storage.
 */
function installLeetCodeBridge(): void {
  if (window.__DSA_SYNC_LC_BRIDGE_INSTALLED__ || typeof window.fetch !== 'function') {
    return;
  }
  window.__DSA_SYNC_LC_BRIDGE_INSTALLED__ = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async function patchedFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const rawUrl = resolveRequestUrl(input);
    const fullUrl = rawUrl ? resolveAbsoluteUrl(rawUrl) : null;
    const method = resolveRequestMethod(input, init);

    // Explicitly ignore Run Code requests so sample test runs never trigger sync events.
    const isRunCode = fullUrl ? isLeetCodeRunCodeUrl(fullUrl) : false;
    const submitSlug = !isRunCode && fullUrl && method === 'POST'
      ? parseLeetCodeSlugFromSubmitUrl(fullUrl)
      : null;
    const checkSubmissionId = !isRunCode && fullUrl && method === 'GET'
      ? parseLeetCodeSubmissionIdFromCheckUrl(fullUrl)
      : null;

    // Capture exact submit payload before the response returns.
    const submitPayload = submitSlug ? parseSubmitBody(init) : null;

    const response = await originalFetch(input, init);

    if (submitSlug && response.ok) {
      const cloned = response.clone();
      void cloned
        .json()
        .then((data: unknown) => {
          if (!data || typeof data !== 'object') {
            return;
          }
          const rawId = (data as Record<string, unknown>).submission_id;
          const submissionId =
            typeof rawId === 'number' || typeof rawId === 'string' ? String(rawId) : null;
          if (!submissionId) {
            return;
          }
          postToIsolatedWorld({
            channel: LEETCODE_BRIDGE_CHANNEL,
            type: 'LEETCODE_SUBMIT_INITIATED',
            payload: {
              submissionId,
              slug: submitSlug,
              typedCode: submitPayload?.typedCode ?? null,
              lang: submitPayload?.lang ?? null,
              timestamp: new Date().toISOString(),
            },
          });
        })
        .catch(() => {
          // Non-JSON or aborted response — ignore silently to avoid disturbing the page.
        });
    } else if (checkSubmissionId && response.ok) {
      const cloned = response.clone();
      void cloned
        .json()
        .then((data: unknown) => {
          const parsed = parseCheckResponse(data as LeetCodeCheckResponseRaw);
          if (!parsed) {
            // Still PENDING/STARTED — wait for the final SUCCESS polling response.
            return;
          }
          postToIsolatedWorld({
            channel: LEETCODE_BRIDGE_CHANNEL,
            type: 'LEETCODE_SUBMISSION_CHECK',
            payload: {
              submissionId: checkSubmissionId,
              state: 'SUCCESS',
              statusCode: parsed.statusCode,
              statusMsg: parsed.statusMsg,
              lang: parsed.lang,
              runtimeDisplay: parsed.runtimeDisplay,
              memoryDisplay: parsed.memoryDisplay,
              runtimePercentile: parsed.runtimePercentile,
              memoryPercentile: parsed.memoryPercentile,
              timestamp: new Date().toISOString(),
            },
          });
        })
        .catch(() => {
          // Ignore malformed or cancelled polling responses.
        });
    }

    return response;
  };
}

installLeetCodeBridge();
