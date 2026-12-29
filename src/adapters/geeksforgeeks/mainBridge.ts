import {
  isGfgCompileRunUrl,
  isGfgProblemMetaUrl,
  isGfgResultUrl,
  isGfgSubmitUrl,
  parseGeeksforGeeksProblemSlug,
  parseGfgProblemMetadataResponse,
  parseGfgResultResponse,
  parseGfgSubmitRequestBody,
  parseGfgSubmitResponse,
} from './parser';
import { GFG_BRIDGE_CHANNEL } from './types';

declare global {
  interface Window {
    __DSA_SYNC_GFG_BRIDGE_INSTALLED__?: boolean;
  }
}

function resolveAbsoluteUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl, window.location.origin).href;
  } catch {
    return rawUrl;
  }
}

function resolveFetchUrl(input: RequestInfo | URL): string | null {
  if (typeof input === 'string') return resolveAbsoluteUrl(input);
  if (input instanceof URL) return input.href;
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return null;
}

function resolveFetchMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request && input.method) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function postToIsolatedWorld(message: unknown): void {
  window.postMessage(message, window.location.origin);
}

function emitSubmit(url: string, requestBody: unknown, responseJson: unknown): void {
  const parsedBody = parseGfgSubmitRequestBody(requestBody);
  const parsedResp = parseGfgSubmitResponse(responseJson);
  const pageSlug = parseGeeksforGeeksProblemSlug(window.location.href);

  postToIsolatedWorld({
    channel: GFG_BRIDGE_CHANNEL,
    type: 'GFG_SUBMIT_INITIATED',
    payload: {
      submissionId: parsedResp.submissionId,
      slug: parsedBody.slug ?? pageSlug,
      problemId: parsedBody.problemId,
      userCode: parsedBody.userCode,
      languageRaw: parsedBody.languageRaw,
      timestamp: new Date().toISOString(),
    },
  });

  // Some GFG endpoints return the final result immediately in the submit response.
  const immediateResult = parseGfgResultResponse(responseJson);
  if (immediateResult) {
    postToIsolatedWorld({
      channel: GFG_BRIDGE_CHANNEL,
      type: 'GFG_SUBMISSION_RESULT',
      payload: {
        submissionId: immediateResult.submissionId ?? parsedResp.submissionId,
        slug: parsedBody.slug ?? pageSlug,
        problemId: immediateResult.problemId ?? parsedBody.problemId,
        verdict: immediateResult.verdict,
        userCode: immediateResult.userCode,
        languageRaw: immediateResult.languageRaw ?? parsedBody.languageRaw,
        runtimeDisplay: immediateResult.metrics.runtimeDisplay,
        memoryDisplay: immediateResult.metrics.memoryDisplay,
        timestamp: immediateResult.timestamp ?? new Date().toISOString(),
      },
    });
  }
  void url;
}

function emitResult(responseJson: unknown): void {
  const parsed = parseGfgResultResponse(responseJson);
  if (!parsed) {
    // Pending / queued delayed verdict — wait for final poll response.
    return;
  }
  postToIsolatedWorld({
    channel: GFG_BRIDGE_CHANNEL,
    type: 'GFG_SUBMISSION_RESULT',
    payload: {
      submissionId: parsed.submissionId,
      slug: parseGeeksforGeeksProblemSlug(window.location.href),
      problemId: parsed.problemId,
      verdict: parsed.verdict,
      userCode: parsed.userCode,
      languageRaw: parsed.languageRaw,
      runtimeDisplay: parsed.metrics.runtimeDisplay,
      memoryDisplay: parsed.metrics.memoryDisplay,
      timestamp: parsed.timestamp ?? new Date().toISOString(),
    },
  });
}

function emitProblemMeta(responseJson: unknown): void {
  const meta = parseGfgProblemMetadataResponse(responseJson);
  if (!meta) return;
  postToIsolatedWorld({
    channel: GFG_BRIDGE_CHANNEL,
    type: 'GFG_PROBLEM_META',
    payload: meta,
  });
}

function emitAuthError(status: number, endpoint: string): void {
  postToIsolatedWorld({
    channel: GFG_BRIDGE_CHANNEL,
    type: 'GFG_AUTH_ERROR',
    payload: {
      status,
      endpoint,
      timestamp: new Date().toISOString(),
    },
  });
}

/**
 * Passive MAIN-world fetch + XMLHttpRequest observer for GeeksforGeeks.
 * - Preserves original request/response behavior and errors.
 * - Explicitly ignores Compile & Run requests.
 * - Never touches GitHub tokens or chrome.storage.
 */
function installGfgBridge(): void {
  if (window.__DSA_SYNC_GFG_BRIDGE_INSTALLED__) {
    return;
  }
  window.__DSA_SYNC_GFG_BRIDGE_INSTALLED__ = true;

  if (typeof window.fetch === 'function') {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async function patchedGfgFetch(
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      const fullUrl = resolveFetchUrl(input);
      const method = resolveFetchMethod(input, init);
      const ignored = !fullUrl || isGfgCompileRunUrl(fullUrl);
      const isSubmit = !ignored && method === 'POST' && isGfgSubmitUrl(fullUrl);
      const isResult = !ignored && isGfgResultUrl(fullUrl);
      const isMeta = !ignored && method === 'GET' && isGfgProblemMetaUrl(fullUrl);
      const submitBody = isSubmit ? init?.body : null;

      const response = await originalFetch(input, init);

      if ((isSubmit || isResult) && (response.status === 401 || response.status === 403)) {
        emitAuthError(response.status, fullUrl);
        return response;
      }

      if (response.ok && (isSubmit || isResult || isMeta)) {
        const cloned = response.clone();
        void cloned
          .json()
          .then((data: unknown) => {
            if (isSubmit) emitSubmit(fullUrl, submitBody, data);
            else if (isResult) emitResult(data);
            else if (isMeta) emitProblemMeta(data);
          })
          .catch(() => {
            // Non-JSON or aborted response — ignore silently.
          });
      }

      return response;
    };
  }

  // Also observe XMLHttpRequest because some GFG IDE bundles still use XHR/axios.
  if (typeof XMLHttpRequest !== 'undefined') {
    const xhrMeta = new WeakMap<XMLHttpRequest, { url: string; method: string }>();
    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function patchedOpen(
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ) {
      const rawUrl = url instanceof URL ? url.href : String(url);
      xhrMeta.set(this, { url: resolveAbsoluteUrl(rawUrl), method: method.toUpperCase() });
      return originalOpen.call(this, method, url, async ?? true, username, password);
    };

    XMLHttpRequest.prototype.send = function patchedSend(
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null,
    ) {
      const meta = xhrMeta.get(this);
      if (meta && !isGfgCompileRunUrl(meta.url)) {
        const isSubmit = meta.method === 'POST' && isGfgSubmitUrl(meta.url);
        const isResult = isGfgResultUrl(meta.url);
        const isMeta = meta.method === 'GET' && isGfgProblemMetaUrl(meta.url);

        if (isSubmit || isResult || isMeta) {
          this.addEventListener('load', () => {
            if ((isSubmit || isResult) && (this.status === 401 || this.status === 403)) {
              emitAuthError(this.status, meta.url);
              return;
            }
            if (this.status < 200 || this.status >= 300) {
              return;
            }
            try {
              const text = this.responseType === '' || this.responseType === 'text'
                ? this.responseText
                : null;
              const data = this.responseType === 'json'
                ? this.response
                : text
                  ? JSON.parse(text)
                  : null;
              if (!data) return;
              if (isSubmit) emitSubmit(meta.url, body, data);
              else if (isResult) emitResult(data);
              else if (isMeta) emitProblemMeta(data);
            } catch {
              // Ignore malformed/non-JSON responses.
            }
          });
        }
      }
      return originalSend.call(this, body);
    };
  }
}

installGfgBridge();
