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
import {
  fetchLeetCodeQuestion,
  fetchLeetCodeSubmissionDetails,
  type LeetCodeApiOptions,
} from './api';
import {
  extractLeetCodeMetadataFromUrl,
  isLeetCodeBridgeMessage,
  isLeetCodeUrl,
  isSupportedLeetCodePage,
  mapLeetCodeStatus,
  parseLeetCodeProblemSlug,
  parseLeetCodeSubmissionIdFromUrl,
} from './parser';
import type {
  LeetCodeCheckBridgeMessage,
  LeetCodeSubmitBridgeMessage,
  ParsedLeetCodeQuestion,
  ParsedLeetCodeSubmissionDetails,
} from './types';

const logger = createLogger('LeetCodeAdapter');

interface InterceptedSubmitPayload {
  submissionId: string;
  slug: string | null;
  typedCode: string | null;
  lang: string | null;
  timestamp: string;
}

interface CachedFinalVerdict {
  verdict: SubmissionVerdict;
  lang: string | null;
  metrics: SubmissionMetrics;
  timestamp: string;
}

export interface LeetCodeAdapterOptions {
  apiOptions?: LeetCodeApiOptions;
  windowTarget?: Window;
}

/**
 * Full LeetCode platform adapter.
 *
 * Strategy:
 * - Problem metadata: GraphQL `questionData(titleSlug)` with honest URL fallback.
 * - Submission detection: Passive MAIN-world fetch bridge observing POST /submit/
 *   and GET /submissions/detail/{id}/check/ (ignoring /interpret_solution/ Run Code).
 * - Exact source code: Primary = GraphQL `submissionDetails(submissionId)`.
 *   Secondary = exact `typed_code` captured from the outgoing POST /submit/ payload.
 *   Never scrapes the virtualized Monaco editor DOM.
 */
export class LeetCodeAdapter implements PlatformAdapter {
  readonly id = 'leetcode' as const;
  readonly displayName = 'LeetCode';

  private readonly apiOptions?: LeetCodeApiOptions;
  private readonly windowTarget?: Window;
  private readonly listeners = new Set<SubmissionEventListener>();
  private readonly questionCache = new Map<string, ParsedLeetCodeQuestion>();
  private readonly submittedPayloads = new Map<string, InterceptedSubmitPayload>();
  private readonly finalVerdicts = new Map<string, CachedFinalVerdict>();
  private readonly submissionDetailsCache = new Map<string, ParsedLeetCodeSubmissionDetails>();
  private readonly processedFinalSubmissionIds = new Set<string>();
  private lastKnownSubmissionId: string | null = null;
  private active = false;
  private messageListener: ((event: MessageEvent) => void) | null = null;

  constructor(options?: LeetCodeAdapterOptions) {
    this.apiOptions = options?.apiOptions;
    this.windowTarget = options?.windowTarget;
  }

  matchesPlatform(url: string): boolean {
    return isLeetCodeUrl(url);
  }

  isSupportedProblemPage(url: string): boolean {
    return isSupportedLeetCodePage(url);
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
      if (!isLeetCodeBridgeMessage(event.data)) {
        return;
      }
      if (event.data.type === 'LEETCODE_SUBMIT_INITIATED') {
        this.handleSubmitInitiated(event.data);
      } else if (event.data.type === 'LEETCODE_SUBMISSION_CHECK') {
        this.handleSubmissionCheck(event.data);
      }
    };

    target.addEventListener('message', this.messageListener);
    logger.debug('Started LeetCode bridge listener.');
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

  getLastSubmissionId(): string | null {
    return this.lastKnownSubmissionId;
  }

  async extractProblemMetadata(url: string): Promise<ProblemMetadata | null> {
    if (!this.isSupportedProblemPage(url)) {
      return null;
    }

    const fallback = extractLeetCodeMetadataFromUrl(url);
    const slug = parseLeetCodeProblemSlug(url);
    const submissionIdFromUrl = parseLeetCodeSubmissionIdFromUrl(url);

    // On /submissions/detail/{id}/ pages, resolve problem metadata via submissionDetails.
    if (!slug && submissionIdFromUrl) {
      const details = await this.getSubmissionDetailsSafe(submissionIdFromUrl);
      if (details?.question.slug) {
        const enriched = await this.getQuestionSafe(details.question.slug);
        return {
          platform: 'leetcode',
          problemId: enriched?.problemId ?? details.question.problemId,
          title: enriched?.title ?? details.question.title,
          slug: enriched?.slug ?? details.question.slug,
          url: `https://leetcode.com/problems/${details.question.slug}/`,
          difficulty: enriched?.difficulty ?? details.question.difficulty,
          topics: enriched?.topics.length ? enriched.topics : details.question.topics,
          rating: null,
        };
      }
      return fallback;
    }

    if (!slug) {
      return fallback;
    }

    const question = await this.getQuestionSafe(slug);
    if (!question) {
      return fallback;
    }

    return {
      platform: 'leetcode',
      problemId: question.problemId,
      title: question.title ?? fallback?.title ?? null,
      slug: question.slug ?? slug,
      url,
      difficulty: question.difficulty,
      topics: question.topics,
      rating: null,
    };
  }

  async detectSubmissionVerdict(submissionId?: string | null): Promise<SubmissionVerdict> {
    const resolvedId = submissionId?.trim() || this.lastKnownSubmissionId;
    if (!resolvedId) {
      return 'not_detected';
    }

    const cachedVerdict = this.finalVerdicts.get(resolvedId);
    if (cachedVerdict) {
      return cachedVerdict.verdict;
    }

    const details = await this.getSubmissionDetailsSafe(resolvedId);
    return details?.verdict ?? 'not_detected';
  }

  async identifyLanguage(rawLanguage?: string | null): Promise<string | null> {
    return normalizeLanguage(rawLanguage)?.canonical ?? null;
  }

  async retrieveSubmittedCode(submissionId?: string | null): Promise<RetrievedSourceCode | null> {
    const resolvedId = submissionId?.trim() || this.lastKnownSubmissionId;
    if (!resolvedId) {
      return null;
    }

    // 1. Primary (highest trust): exact server-stored source code from submissionDetails.
    const details = await this.getSubmissionDetailsSafe(resolvedId);
    if (details?.code) {
      return {
        sourceCode: details.code,
        provenance: 'server_submission_api',
      };
    }

    // 2. Secondary (exact judge payload): captured outgoing POST /submit/ typed_code.
    const intercepted = this.submittedPayloads.get(resolvedId);
    if (intercepted?.typedCode) {
      return {
        sourceCode: intercepted.typedCode,
        provenance: 'intercepted_submit_body',
      };
    }

    // Never fall back to virtualized Monaco DOM contents.
    return null;
  }

  async buildNormalizedSubmission(input: BuildSubmissionInput): Promise<Submission | null> {
    if (!this.isSupportedProblemPage(input.url)) {
      return null;
    }

    const urlSubmissionId = parseLeetCodeSubmissionIdFromUrl(input.url);
    const resolvedSubmissionId =
      input.submissionId?.trim() || urlSubmissionId || null;

    // Fetch details when we have a specific submission ID so we get exact code,
    // verdict, language, timestamp, metrics, and question data.
    const details = resolvedSubmissionId
      ? await this.getSubmissionDetailsSafe(resolvedSubmissionId)
      : null;

    const slug =
      parseLeetCodeProblemSlug(input.url) ??
      details?.question.slug ??
      (resolvedSubmissionId
        ? (this.submittedPayloads.get(resolvedSubmissionId)?.slug ?? null)
        : null);

    const question = slug ? await this.getQuestionSafe(slug) : null;
    const fallback = extractLeetCodeMetadataFromUrl(input.url);

    const cachedVerdict = resolvedSubmissionId
      ? this.finalVerdicts.get(resolvedSubmissionId)
      : undefined;
    const intercepted = resolvedSubmissionId
      ? this.submittedPayloads.get(resolvedSubmissionId)
      : undefined;

    const verdict: SubmissionVerdict =
      details?.verdict && details.verdict !== 'not_detected'
        ? details.verdict
        : (cachedVerdict?.verdict ?? 'not_detected');

    let sourceCode: string | null = null;
    let codeProvenance: 'server_submission_api' | 'intercepted_submit_body' | null = null;

    if (details?.code) {
      sourceCode = details.code;
      codeProvenance = 'server_submission_api';
    } else if (intercepted?.typedCode) {
      sourceCode = intercepted.typedCode;
      codeProvenance = 'intercepted_submit_body';
    }

    const languageRaw =
      details?.languageRaw ??
      cachedVerdict?.lang ??
      intercepted?.lang ??
      input.languageRaw ??
      null;

    const metrics: SubmissionMetrics | null =
      details?.metrics ?? cachedVerdict?.metrics ?? null;

    const submissionTimestamp =
      details?.submissionTimestamp ?? cachedVerdict?.timestamp ?? null;

    const canonicalUrl = slug ? `https://leetcode.com/problems/${slug}/` : input.url;

    return createNormalizedSubmission({
      platform: this.id,
      url: canonicalUrl,
      problemId: question?.problemId ?? details?.question.problemId ?? null,
      title: question?.title ?? details?.question.title ?? fallback?.title ?? null,
      slug: question?.slug ?? details?.question.slug ?? fallback?.slug ?? null,
      difficulty:
        question?.difficulty && question.difficulty !== 'unknown'
          ? question.difficulty
          : (details?.question.difficulty ?? 'unknown'),
      topics: question?.topics.length
        ? question.topics
        : (details?.question.topics ?? []),
      rating: null,
      languageRaw,
      submissionId: resolvedSubmissionId,
      verdict,
      sourceCode,
      codeProvenance,
      submissionTimestamp,
      metrics,
      problemStatement: question?.statementHtml
        ? { format: 'html', content: question.statementHtml }
        : null,
    });
  }

  private getWindowTarget(): Window | null {
    if (this.windowTarget) {
      return this.windowTarget;
    }
    return typeof window !== 'undefined' ? window : null;
  }

  private emit(event: SubmissionEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.warn('Submission event listener threw.', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private handleSubmitInitiated(msg: LeetCodeSubmitBridgeMessage): void {
    const { submissionId, slug, typedCode, lang, timestamp } = msg.payload;
    this.lastKnownSubmissionId = submissionId;
    this.submittedPayloads.set(submissionId, {
      submissionId,
      slug,
      typedCode,
      lang,
      timestamp,
    });

    const url = slug
      ? `https://leetcode.com/problems/${slug}/`
      : (this.getWindowTarget()?.location.href ?? 'https://leetcode.com/');

    logger.debug('Captured LeetCode submit payload.', {
      submissionId,
      slug,
      hasCode: Boolean(typedCode),
      lang,
    });

    this.emit({
      platform: this.id,
      type: 'submit_initiated',
      url,
      submissionId,
      verdict: 'not_detected',
      timestamp,
    });
  }

  private handleSubmissionCheck(msg: LeetCodeCheckBridgeMessage): void {
    const {
      submissionId,
      statusMsg,
      statusCode,
      lang,
      runtimeDisplay,
      memoryDisplay,
      runtimePercentile,
      memoryPercentile,
      timestamp,
    } = msg.payload;

    // Deduplicate repeated final polling responses for the same submission ID.
    if (this.processedFinalSubmissionIds.has(submissionId)) {
      logger.debug('Ignored duplicate final LeetCode check event.', { submissionId });
      return;
    }
    this.processedFinalSubmissionIds.add(submissionId);
    this.lastKnownSubmissionId = submissionId;

    const verdict = mapLeetCodeStatus(statusMsg, statusCode);
    this.finalVerdicts.set(submissionId, {
      verdict,
      lang,
      metrics: {
        runtimeDisplay,
        runtimePercentile,
        memoryDisplay,
        memoryPercentile,
      },
      timestamp,
    });

    const slug = this.submittedPayloads.get(submissionId)?.slug ?? null;
    const url = slug
      ? `https://leetcode.com/problems/${slug}/`
      : (this.getWindowTarget()?.location.href ??
        `https://leetcode.com/submissions/detail/${submissionId}/`);

    logger.info('Detected final LeetCode verdict.', {
      submissionId,
      verdict,
      statusCode,
    });

    this.emit({
      platform: this.id,
      type: 'verdict_updated',
      url,
      submissionId,
      verdict,
      timestamp,
    });
  }

  private async getQuestionSafe(slug: string): Promise<ParsedLeetCodeQuestion | null> {
    const cached = this.questionCache.get(slug);
    if (cached) {
      return cached;
    }
    try {
      const fetched = await fetchLeetCodeQuestion(slug, this.apiOptions);
      if (fetched) {
        this.questionCache.set(slug, fetched);
      }
      return fetched;
    } catch (error) {
      if (error instanceof AppError && error.code === 'AUTH_REQUIRED') {
        logger.warn('LeetCode authentication required for question metadata.', { slug });
      } else {
        logger.warn('Could not fetch LeetCode question metadata.', {
          slug,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return null;
    }
  }

  private async getSubmissionDetailsSafe(
    submissionId: string,
  ): Promise<ParsedLeetCodeSubmissionDetails | null> {
    const cached = this.submissionDetailsCache.get(submissionId);
    if (cached && cached.code && cached.verdict !== 'not_detected') {
      return cached;
    }
    try {
      const fetched = await fetchLeetCodeSubmissionDetails(submissionId, this.apiOptions);
      if (fetched) {
        this.submissionDetailsCache.set(submissionId, fetched);
      }
      return fetched;
    } catch (error) {
      if (error instanceof AppError && error.code === 'AUTH_REQUIRED') {
        logger.warn('LeetCode authentication required for submission details.', {
          submissionId,
        });
      } else {
        logger.warn('Could not fetch LeetCode submission details.', {
          submissionId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return null;
    }
  }
}
