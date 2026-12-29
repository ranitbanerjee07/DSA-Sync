import { normalizeLanguage } from '@/config/languages';
import type {
  BuildSubmissionInput,
  PlatformAdapter,
  ProblemMetadata,
  RetrievedSourceCode,
  Submission,
  SubmissionEvent,
  SubmissionEventListener,
  SubmissionMetrics,
  SubmissionVerdict,
} from '@/types';
import { createNormalizedSubmission } from '@/adapters/base/normalizeSubmission';
import { AppError } from '@/utils/errors';
import { createLogger } from '@/utils/logger';
import { fetchGfgProblemMetadata, type GfgApiOptions } from './api';
import {
  extractGeeksforGeeksMetadataFromUrl,
  extractGfgMetadataFromNextData,
  isGeeksforGeeksUrl,
  isGfgBridgeMessage,
  isSupportedGeeksforGeeksPage,
  parseGeeksforGeeksProblemSlug,
} from './parser';
import type {
  GfgAuthErrorBridgeMessage,
  GfgProblemMetaBridgeMessage,
  GfgResultBridgeMessage,
  GfgSubmitBridgeMessage,
  ParsedGfgMetadata,
} from './types';

const logger = createLogger('GeeksforGeeksAdapter');

interface CachedSubmitPayload {
  submissionId: string | null;
  slug: string | null;
  problemId: string | null;
  userCode: string | null;
  languageRaw: string | null;
  timestamp: string;
}

interface CachedFinalResult {
  submissionId: string | null;
  slug: string | null;
  problemId: string | null;
  verdict: SubmissionVerdict;
  serverCode: string | null;
  languageRaw: string | null;
  metrics: SubmissionMetrics;
  timestamp: string;
}

export interface GeeksforGeeksAdapterOptions {
  apiOptions?: GfgApiOptions;
  windowTarget?: Window;
  documentTarget?: Document;
}

/**
 * Full GeeksforGeeks platform adapter.
 *
 * Strategy:
 * - Problem metadata: Intercepted `practiceapi` responses → Next.js `__NEXT_DATA__`
 *   → best-effort `practiceapi` GET → honest URL fallback.
 * - Submission & verdict detection: Passive MAIN-world fetch + XHR bridge observing
 *   submit & result endpoints (strictly ignoring Compile & Run). Waits for final
 *   verdicts and never treats `status: "SUCCESS"` alone as Accepted.
 * - Exact source retrieval:
 *   1. Server-returned code in result payload (`server_submission_api`).
 *   2. Exact outgoing submit POST body (`intercepted_submit_body`), correlated by
 *      submission ID or active problem slug.
 *   Never scrapes volatile editor DOM lines after verdict.
 */
export class GeeksforGeeksAdapter implements PlatformAdapter {
  readonly id = 'geeksforgeeks' as const;
  readonly displayName = 'GeeksforGeeks';

  private readonly apiOptions?: GfgApiOptions;
  private readonly windowTarget?: Window;
  private readonly documentTarget?: Document;
  private readonly listeners = new Set<SubmissionEventListener>();

  private readonly metadataCache = new Map<string, ParsedGfgMetadata>();
  private readonly submittedById = new Map<string, CachedSubmitPayload>();
  private readonly latestSubmitBySlug = new Map<string, CachedSubmitPayload>();
  private readonly resultById = new Map<string, CachedFinalResult>();
  private readonly latestResultBySlug = new Map<string, CachedFinalResult>();
  private readonly processedFinalKeys = new Set<string>();

  private lastKnownSubmissionId: string | null = null;
  private lastAuthError: string | null = null;
  private active = false;
  private messageListener: ((event: MessageEvent) => void) | null = null;

  constructor(options?: GeeksforGeeksAdapterOptions) {
    this.apiOptions = options?.apiOptions;
    this.windowTarget = options?.windowTarget;
    this.documentTarget = options?.documentTarget;
  }

  matchesPlatform(url: string): boolean {
    return isGeeksforGeeksUrl(url);
  }

  isSupportedProblemPage(url: string): boolean {
    return isSupportedGeeksforGeeksPage(url);
  }

  start(): void {
    const target = this.getWindowTarget();
    if (this.active || !target) {
      return;
    }

    this.active = true;
    this.messageListener = (event: MessageEvent) => {
      if (event.source !== target) {
        return;
      }
      if (!isGfgBridgeMessage(event.data)) {
        return;
      }

      switch (event.data.type) {
        case 'GFG_SUBMIT_INITIATED':
          this.handleSubmitInitiated(event.data);
          break;
        case 'GFG_SUBMISSION_RESULT':
          this.handleSubmissionResult(event.data);
          break;
        case 'GFG_PROBLEM_META':
          this.handleProblemMeta(event.data);
          break;
        case 'GFG_AUTH_ERROR':
          this.handleAuthError(event.data);
          break;
      }
    };

    target.addEventListener('message', this.messageListener);
    logger.debug('Started GeeksforGeeks bridge listener.');
  }

  stop(): void {
    const target = this.getWindowTarget();
    if (target && this.messageListener) {
      target.removeEventListener('message', this.messageListener);
    }
    this.messageListener = null;
    this.active = false;
  }

  onSubmissionEvent(listener: SubmissionEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getLastAuthError(): string | null {
    return this.lastAuthError;
  }

  async extractProblemMetadata(url: string): Promise<ProblemMetadata | null> {
    if (!this.isSupportedProblemPage(url)) {
      return null;
    }

    const slug = parseGeeksforGeeksProblemSlug(url);
    const fallback = extractGeeksforGeeksMetadataFromUrl(url);
    if (!slug) {
      return fallback;
    }

    // 1. Intercepted API metadata cache.
    const cached = this.metadataCache.get(slug);
    if (cached) {
      return {
        platform: 'geeksforgeeks',
        problemId: cached.problemId,
        title: cached.title ?? fallback?.title ?? null,
        slug: cached.slug ?? slug,
        url,
        difficulty: cached.difficulty,
        topics: cached.topics,
        rating: null,
      };
    }

    // 2. Embedded Next.js __NEXT_DATA__ script on current page.
    const doc = this.getDocumentTarget();
    if (doc && this.getWindowTarget()?.location.href === url) {
      const nextEl = doc.querySelector('#__NEXT_DATA__');
      const parsed = nextEl?.textContent ? extractGfgMetadataFromNextData(nextEl.textContent) : null;
      if (parsed) {
        this.metadataCache.set(slug, parsed);
        return {
          platform: 'geeksforgeeks',
          problemId: parsed.problemId,
          title: parsed.title ?? fallback?.title ?? null,
          slug: parsed.slug ?? slug,
          url,
          difficulty: parsed.difficulty,
          topics: parsed.topics,
          rating: null,
        };
      }
    }

    // 3. Best-effort practiceapi GET fallback.
    try {
      const fetched = await fetchGfgProblemMetadata(slug, this.apiOptions);
      if (fetched) {
        this.metadataCache.set(slug, fetched);
        return {
          platform: 'geeksforgeeks',
          problemId: fetched.problemId,
          title: fetched.title ?? fallback?.title ?? null,
          slug: fetched.slug ?? slug,
          url,
          difficulty: fetched.difficulty,
          topics: fetched.topics,
          rating: null,
        };
      }
    } catch (error) {
      if (error instanceof AppError && error.code === 'AUTH_REQUIRED') {
        this.lastAuthError = error.message;
        logger.warn('GeeksforGeeks authentication required for metadata.', { slug });
      } else {
        logger.warn('Could not fetch GeeksforGeeks metadata.', {
          slug,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return fallback;
  }

  async detectSubmissionVerdict(submissionId?: string | null): Promise<SubmissionVerdict> {
    const resolvedId = submissionId?.trim() || this.lastKnownSubmissionId;
    if (resolvedId) {
      const byId = this.resultById.get(resolvedId);
      if (byId) {
        return byId.verdict;
      }
    }

    const activeSlug = parseGeeksforGeeksProblemSlug(this.getWindowTarget()?.location.href ?? '');
    if (activeSlug) {
      const bySlug = this.latestResultBySlug.get(activeSlug);
      if (bySlug) {
        return bySlug.verdict;
      }
    }

    return 'not_detected';
  }

  async identifyLanguage(rawLanguage?: string | null): Promise<string | null> {
    return normalizeLanguage(rawLanguage)?.canonical ?? null;
  }

  async retrieveSubmittedCode(submissionId?: string | null): Promise<RetrievedSourceCode | null> {
    const resolvedId = submissionId?.trim() || this.lastKnownSubmissionId;
    const activeSlug = parseGeeksforGeeksProblemSlug(this.getWindowTarget()?.location.href ?? '');

    // 1. Primary: server-returned source code in the final result payload.
    const result =
      (resolvedId ? this.resultById.get(resolvedId) : undefined) ??
      (activeSlug ? this.latestResultBySlug.get(activeSlug) : undefined);

    if (result?.serverCode) {
      return {
        sourceCode: result.serverCode,
        provenance: 'server_submission_api',
      };
    }

    // 2. Secondary: exact outgoing submit POST payload.
    const submit =
      (resolvedId ? this.submittedById.get(resolvedId) : undefined) ??
      (activeSlug ? this.latestSubmitBySlug.get(activeSlug) : undefined);

    if (submit?.userCode) {
      return {
        sourceCode: submit.userCode,
        provenance: 'intercepted_submit_body',
      };
    }

    return null;
  }

  async buildNormalizedSubmission(input: BuildSubmissionInput): Promise<Submission | null> {
    if (!this.isSupportedProblemPage(input.url)) {
      return null;
    }

    const slug = parseGeeksforGeeksProblemSlug(input.url);
    const metadata = await this.extractProblemMetadata(input.url);
    const resolvedId = input.submissionId?.trim() || null;

    const result =
      (resolvedId ? this.resultById.get(resolvedId) : undefined) ??
      (slug ? this.latestResultBySlug.get(slug) : undefined);

    const effectiveId = resolvedId ?? result?.submissionId ?? null;
    const submit =
      (effectiveId ? this.submittedById.get(effectiveId) : undefined) ??
      (slug ? this.latestSubmitBySlug.get(slug) : undefined);

    let sourceCode: string | null = null;
    let codeProvenance: 'server_submission_api' | 'intercepted_submit_body' | null = null;

    if (result?.serverCode) {
      sourceCode = result.serverCode;
      codeProvenance = 'server_submission_api';
    } else if (submit?.userCode) {
      sourceCode = submit.userCode;
      codeProvenance = 'intercepted_submit_body';
    }

    const languageRaw =
      result?.languageRaw ?? submit?.languageRaw ?? input.languageRaw ?? null;

    return createNormalizedSubmission({
      platform: this.id,
      url: input.url,
      problemId: metadata?.problemId ?? result?.problemId ?? submit?.problemId ?? null,
      title: metadata?.title ?? null,
      slug: metadata?.slug ?? slug,
      difficulty: metadata?.difficulty ?? 'unknown',
      topics: metadata?.topics ?? [],
      rating: null,
      languageRaw,
      submissionId: effectiveId,
      verdict: result?.verdict ?? 'not_detected',
      sourceCode,
      codeProvenance,
      submissionTimestamp: result?.timestamp ?? null,
      metrics: result?.metrics ?? null,
    });
  }

  private handleSubmitInitiated(msg: GfgSubmitBridgeMessage): void {
    const { submissionId, slug, problemId, userCode, languageRaw, timestamp } = msg.payload;
    this.lastAuthError = null;

    const entry: CachedSubmitPayload = {
      submissionId,
      slug,
      problemId,
      userCode,
      languageRaw,
      timestamp,
    };

    if (submissionId) {
      this.lastKnownSubmissionId = submissionId;
      this.submittedById.set(submissionId, entry);
    }
    if (slug) {
      this.latestSubmitBySlug.set(slug, entry);
    }

    logger.debug('Captured GeeksforGeeks submit payload.', {
      submissionId,
      slug,
      hasCode: Boolean(userCode),
      languageRaw,
    });

    const url = slug
      ? `https://www.geeksforgeeks.org/problems/${slug}/1`
      : (this.getWindowTarget()?.location.href ?? 'https://www.geeksforgeeks.org/');

    this.emit({
      platform: this.id,
      type: 'submit_initiated',
      url,
      submissionId,
      verdict: 'not_detected',
      timestamp,
    });
  }

  private handleSubmissionResult(msg: GfgResultBridgeMessage): void {
    const {
      submissionId,
      slug,
      problemId,
      verdict,
      userCode,
      languageRaw,
      runtimeDisplay,
      memoryDisplay,
      timestamp,
    } = msg.payload;

    // Deduplicate repeated polling responses.
    const dedupKey = submissionId
      ? `id:${submissionId}`
      : `fallback:${slug ?? 'unknown'}:${verdict}:${timestamp}`;
    if (this.processedFinalKeys.has(dedupKey)) {
      logger.debug('Ignored duplicate GeeksforGeeks result event.', { dedupKey });
      return;
    }
    this.processedFinalKeys.add(dedupKey);

    if (submissionId) {
      this.lastKnownSubmissionId = submissionId;
    }

    const cached: CachedFinalResult = {
      submissionId,
      slug,
      problemId,
      verdict,
      serverCode: userCode,
      languageRaw,
      metrics: {
        runtimeDisplay,
        runtimePercentile: null,
        memoryDisplay,
        memoryPercentile: null,
      },
      timestamp,
    };

    if (submissionId) {
      this.resultById.set(submissionId, cached);
    }
    if (slug) {
      this.latestResultBySlug.set(slug, cached);
    }

    logger.info('Detected final GeeksforGeeks verdict.', {
      submissionId,
      slug,
      verdict,
      hasServerCode: Boolean(userCode),
    });

    const url = slug
      ? `https://www.geeksforgeeks.org/problems/${slug}/1`
      : (this.getWindowTarget()?.location.href ?? 'https://www.geeksforgeeks.org/');

    this.emit({
      platform: this.id,
      type: 'verdict_updated',
      url,
      submissionId,
      verdict,
      timestamp,
    });
  }

  private handleProblemMeta(msg: GfgProblemMetaBridgeMessage): void {
    const meta = msg.payload;
    if (meta.slug) {
      this.metadataCache.set(meta.slug, meta);
    }
  }

  private handleAuthError(msg: GfgAuthErrorBridgeMessage): void {
    this.lastAuthError = `GeeksforGeeks authentication required (HTTP ${msg.payload.status}). Please sign in.`;
    logger.warn('GeeksforGeeks auth error observed on submission request.', {
      status: msg.payload.status,
      endpoint: msg.payload.endpoint,
    });
  }

  private emit(event: SubmissionEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.warn('GeeksforGeeks submission event listener threw.', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private getWindowTarget(): Window | null {
    if (this.windowTarget) return this.windowTarget;
    return typeof window !== 'undefined' ? window : null;
  }

  private getDocumentTarget(): Document | null {
    if (this.documentTarget) return this.documentTarget;
    return typeof document !== 'undefined' ? document : null;
  }
}
