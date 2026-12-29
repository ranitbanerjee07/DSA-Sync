import { normalizeLanguage } from '@/config/languages';
import type {
  BuildSubmissionInput,
  PlatformAdapter,
  ProblemMetadata,
  RetrievedSourceCode,
  Submission,
  SubmissionEvent,
  SubmissionEventListener,
  SubmissionVerdict,
} from '@/types';
import { createNormalizedSubmission } from '@/adapters/base/normalizeSubmission';
import { createLogger } from '@/utils/logger';
import {
  fetchCodeforcesContestProblem,
  fetchCodeforcesSubmissionHtml,
  fetchCodeforcesUserStatus,
  type CodeforcesApiOptions,
} from './api';
import {
  buildCodeforcesProblemUrl,
  buildCodeforcesSubmissionUrls,
  extractCodeforcesMetadataFromUrl,
  extractContestIdFromSubmitUrl,
  extractHandleFromDocument,
  extractProblemNameFromDocument,
  extractProgramSourceFromHtml,
  isCodeforcesUrl,
  isGymContestId,
  isSupportedCodeforcesPage,
  parseCodeforcesProblemRef,
  parseCodeforcesSubmissionRef,
} from './parser';
import type { CodeforcesPendingSnapshot, CodeforcesSubmissionRecord } from './types';

const logger = createLogger('CodeforcesAdapter');

const SNAPSHOT_STORAGE_KEY = '__dsa_sync_cf_pending_snapshots__';
const SNAPSHOT_TTL_MS = 10 * 60 * 1000;
const POLL_INTERVAL_MS = 4000;
const MAX_POLL_ATTEMPTS = 18;

export interface CodeforcesAdapterOptions {
  apiOptions?: CodeforcesApiOptions;
  windowTarget?: Window;
  documentTarget?: Document;
  handleOverride?: string | null;
}

/**
 * Full Codeforces platform adapter.
 *
 * Strategy:
 * - Problem metadata: Official `contest.standings` API (name, rating, tags),
 *   with targeted `.problem-statement .header .title` and URL fallbacks.
 * - Verdict detection: Official `user.status` API (`OK`, `WRONG_ANSWER`,
 *   `COMPILATION_ERROR`, `RUNTIME_ERROR`, `TIME_LIMIT_EXCEEDED`, etc.) with
 *   per-submissionId deduplication.
 * - Exact source retrieval (3-tier; official API does NOT return source code):
 *   1. Direct `<pre id="program-source-text">` on the active submission page.
 *   2. Authenticated fetch of `/contest/{cid}/submission/{sid}` (or `/gym/...`).
 *   3. Exact submit-form snapshot persisted across the form POST redirect via
 *      `sessionStorage` if Cloudflare blocks background HTML fetch.
 *   Never bypasses Cloudflare challenges or scrapes unrelated page content.
 */
export class CodeforcesAdapter implements PlatformAdapter {
  readonly id = 'codeforces' as const;
  readonly displayName = 'Codeforces';

  private readonly apiOptions?: CodeforcesApiOptions;
  private readonly windowTarget?: Window;
  private readonly documentTarget?: Document;
  private readonly listeners = new Set<SubmissionEventListener>();
  private readonly submissionCache = new Map<string, CodeforcesSubmissionRecord>();
  private readonly problemMetaCache = new Map<string, ProblemMetadata>();
  private readonly processedFinalIds = new Set<string>();
  private readonly pendingSnapshots: CodeforcesPendingSnapshot[] = [];

  private handle: string | null = null;
  private lastKnownSubmissionId: string | null = null;
  private active = false;
  private submitListener: ((event: Event) => void) | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollAttempts = 0;

  constructor(options?: CodeforcesAdapterOptions) {
    this.apiOptions = options?.apiOptions;
    this.windowTarget = options?.windowTarget;
    this.documentTarget = options?.documentTarget;
    this.handle = options?.handleOverride?.trim() || null;
  }

  matchesPlatform(url: string): boolean {
    return isCodeforcesUrl(url);
  }

  isSupportedProblemPage(url: string): boolean {
    return isSupportedCodeforcesPage(url);
  }

  setHandle(handle: string | null): void {
    this.handle = handle?.trim() || null;
  }

  getDetectedHandle(): string | null {
    if (this.handle) {
      return this.handle;
    }
    const doc = this.getDocumentTarget();
    if (doc) {
      const detected = extractHandleFromDocument(doc);
      if (detected) {
        this.handle = detected;
      }
    }
    return this.handle;
  }

  start(): void {
    const doc = this.getDocumentTarget();
    if (this.active || !doc) {
      return;
    }
    this.active = true;
    this.loadSnapshotsFromSession();
    this.getDetectedHandle();

    this.submitListener = (event: Event) => {
      void this.captureSubmitEvent(event);
    };
    doc.addEventListener('submit', this.submitListener, true);

    // If there are pending snapshots captured before a form POST redirect,
    // immediately begin conservative polling of user.status to catch the verdict.
    if (this.pendingSnapshots.length > 0 && this.getDetectedHandle()) {
      this.startBurstPolling();
    }

    // If user is on a status/my submissions page, also do one gentle check.
    const currentUrl = this.getWindowTarget()?.location.href ?? '';
    if (this.getDetectedHandle() && /\/(my|status)(\/|$)/.test(currentUrl)) {
      void this.pollUserStatusOnce();
    }

    logger.debug('Started Codeforces adapter.', {
      hasHandle: Boolean(this.handle),
      pendingSnapshots: this.pendingSnapshots.length,
    });
  }

  stop(): void {
    const doc = this.getDocumentTarget();
    if (doc && this.submitListener) {
      doc.removeEventListener('submit', this.submitListener, true);
    }
    this.submitListener = null;
    this.stopBurstPolling();
    this.active = false;
  }

  onSubmissionEvent(listener: SubmissionEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async extractProblemMetadata(url: string): Promise<ProblemMetadata | null> {
    if (!this.isSupportedProblemPage(url)) {
      return null;
    }

    const problemRef = parseCodeforcesProblemRef(url);
    const subRef = parseCodeforcesSubmissionRef(url);
    const fallback = extractCodeforcesMetadataFromUrl(url);

    // On submission pages, enrich metadata from user.status record.
    if (!problemRef && subRef) {
      const record = await this.findSubmissionRecord(subRef.submissionId);
      if (record?.contestId && record.index) {
        return {
          platform: 'codeforces',
          problemId: record.problemId,
          title: record.name,
          slug: record.problemId,
          url: buildCodeforcesProblemUrl(record.contestId, record.index, record.kind),
          difficulty: record.difficulty,
          topics: record.topics,
          rating: record.rating,
        };
      }
      return fallback;
    }

    if (!problemRef) {
      return fallback;
    }

    const cached = this.problemMetaCache.get(problemRef.problemId);
    if (cached) {
      return { ...cached, url };
    }

    // Official contest.standings API lookup (works for standard contests & public gyms).
    const apiProblem = await fetchCodeforcesContestProblem(
      problemRef.contestId,
      problemRef.index,
      this.apiOptions,
    );

    if (apiProblem) {
      const meta: ProblemMetadata = {
        platform: 'codeforces',
        problemId: problemRef.problemId,
        title: apiProblem.name ?? fallback?.title ?? null,
        slug: problemRef.problemId,
        url,
        difficulty: apiProblem.difficulty,
        topics: apiProblem.topics,
        rating: apiProblem.rating,
      };
      this.problemMetaCache.set(problemRef.problemId, meta);
      return meta;
    }

    // Targeted fallback: read only `.problem-statement .header .title` from the active page.
    const doc = this.getDocumentTarget();
    const domTitle =
      doc && this.getWindowTarget()?.location.href === url
        ? extractProblemNameFromDocument(doc)
        : null;

    if (domTitle) {
      return {
        platform: 'codeforces',
        problemId: problemRef.problemId,
        title: domTitle,
        slug: problemRef.problemId,
        url,
        difficulty: 'unknown',
        topics: [],
        rating: null,
      };
    }

    return fallback;
  }

  async detectSubmissionVerdict(submissionId?: string | null): Promise<SubmissionVerdict> {
    const resolvedId = submissionId?.trim() || this.lastKnownSubmissionId;
    if (!resolvedId) {
      return 'not_detected';
    }
    const record = await this.findSubmissionRecord(resolvedId);
    return record?.verdict ?? 'not_detected';
  }

  async identifyLanguage(rawLanguage?: string | null): Promise<string | null> {
    return normalizeLanguage(rawLanguage)?.canonical ?? null;
  }

  async retrieveSubmittedCode(submissionId?: string | null): Promise<RetrievedSourceCode | null> {
    const resolvedId = submissionId?.trim() || this.lastKnownSubmissionId;
    if (!resolvedId) {
      return null;
    }

    const record = this.submissionCache.get(resolvedId) ?? (await this.findSubmissionRecord(resolvedId));
    const currentUrl = this.getWindowTarget()?.location.href ?? '';
    const subRefFromUrl = parseCodeforcesSubmissionRef(currentUrl);

    // Tier 1a: If currently viewing this exact submission page in DOM, read <pre id="program-source-text">.
    const doc = this.getDocumentTarget();
    if (doc && subRefFromUrl?.submissionId === resolvedId) {
      const pre = doc.querySelector('#program-source-text');
      const code = pre?.textContent ?? null;
      if (code && code.length > 0) {
        return { sourceCode: code, provenance: 'server_submission_page' };
      }
    }

    // Tier 1b: Authenticated same-origin fetch of submission page HTML.
    const contestId = record?.contestId ?? subRefFromUrl?.contestId ?? null;
    const kind =
      record?.kind ??
      subRefFromUrl?.kind ??
      (isGymContestId(contestId) ? 'gym' : 'contest');

    if (contestId) {
      const candidateUrls = buildCodeforcesSubmissionUrls(contestId, resolvedId, kind);
      for (const candidateUrl of candidateUrls) {
        const result = await fetchCodeforcesSubmissionHtml(candidateUrl, this.apiOptions);
        if (result.ok) {
          const parsedCode = extractProgramSourceFromHtml(result.html);
          if (parsedCode) {
            return {
              sourceCode: parsedCode,
              provenance: 'server_submission_page',
            };
          }
          logger.debug('Submission page loaded without #program-source-text.', {
            submissionId: resolvedId,
            url: candidateUrl,
          });
          break;
        }
        if (result.reason === 'cloudflare_challenge') {
          logger.warn('Cloudflare challenge blocked Codeforces HTML fetch; trying snapshot fallback.', {
            submissionId: resolvedId,
          });
          break;
        }
        if (result.reason === 'auth_required') {
          logger.warn('Codeforces authentication required for submission page.', {
            submissionId: resolvedId,
          });
          break;
        }
      }
    }

    // Tier 2: Correlate with exact submit-form snapshot persisted during form submit.
    const snapshot = this.findMatchingSnapshot(record?.contestId ?? contestId, record?.index ?? null);
    if (snapshot?.sourceCode) {
      return {
        sourceCode: snapshot.sourceCode,
        provenance: 'submit_form_snapshot',
      };
    }

    return null;
  }

  async buildNormalizedSubmission(input: BuildSubmissionInput): Promise<Submission | null> {
    if (!this.isSupportedProblemPage(input.url)) {
      return null;
    }

    const subRef = parseCodeforcesSubmissionRef(input.url);
    const problemRef = parseCodeforcesProblemRef(input.url);
    const resolvedSubmissionId = input.submissionId?.trim() || subRef?.submissionId || null;

    const record = resolvedSubmissionId
      ? await this.findSubmissionRecord(resolvedSubmissionId)
      : null;

    const contestId = record?.contestId ?? problemRef?.contestId ?? subRef?.contestId ?? null;
    const index = record?.index ?? problemRef?.index ?? null;
    const problemId =
      record?.problemId ?? (contestId && index ? `${contestId}${index}` : null);
    const kind =
      record?.kind ??
      problemRef?.kind ??
      subRef?.kind ??
      (isGymContestId(contestId) ? 'gym' : 'contest');

    const problemUrl =
      contestId && index
        ? buildCodeforcesProblemUrl(contestId, index, kind)
        : input.url;

    const metadata = await this.extractProblemMetadata(problemUrl);
    const retrieved = resolvedSubmissionId
      ? await this.retrieveSubmittedCode(resolvedSubmissionId)
      : null;

    const snapshot =
      !retrieved && (contestId || index)
        ? this.findMatchingSnapshot(contestId, index)
        : null;

    const languageRaw =
      record?.languageRaw ?? snapshot?.languageRaw ?? input.languageRaw ?? null;

    return createNormalizedSubmission({
      platform: this.id,
      url: problemUrl,
      problemId: record?.problemId ?? metadata?.problemId ?? problemId,
      title: record?.name ?? metadata?.title ?? null,
      slug: record?.problemId ?? metadata?.slug ?? problemId,
      difficulty:
        record?.difficulty && record.difficulty !== 'unknown'
          ? record.difficulty
          : (metadata?.difficulty ?? 'unknown'),
      topics: record?.topics.length ? record.topics : (metadata?.topics ?? []),
      rating: record?.rating ?? metadata?.rating ?? null,
      languageRaw,
      submissionId: resolvedSubmissionId,
      verdict: record?.verdict ?? 'not_detected',
      sourceCode: retrieved?.sourceCode ?? null,
      codeProvenance: retrieved?.provenance ?? null,
      submissionTimestamp: record?.submissionTimestamp ?? null,
      metrics: record?.metrics ?? null,
    });
  }

  /**
   * Exposed for testing and manual refresh: fetches recent submissions via
   * official `user.status`, emits deduplicated final verdicts, and caches records.
   */
  async pollUserStatusOnce(): Promise<CodeforcesSubmissionRecord[]> {
    const handle = this.getDetectedHandle();
    if (!handle) {
      return [];
    }

    try {
      const records = await fetchCodeforcesUserStatus(handle, 15, this.apiOptions);
      for (const record of records) {
        this.submissionCache.set(record.submissionId, record);

        // Emit only final verdicts that match a recent pending submit snapshot
        // or haven't been emitted yet when actively polling.
        if (record.verdict !== 'not_detected' && !this.processedFinalIds.has(record.submissionId)) {
          const matchesPending = this.findMatchingSnapshot(record.contestId, record.index) !== null;
          if (matchesPending) {
            this.processedFinalIds.add(record.submissionId);
            this.lastKnownSubmissionId = record.submissionId;

            const problemUrl =
              record.contestId && record.index
                ? buildCodeforcesProblemUrl(record.contestId, record.index, record.kind)
                : 'https://codeforces.com/';

            logger.info('Detected final Codeforces verdict.', {
              submissionId: record.submissionId,
              problemId: record.problemId,
              verdict: record.verdict,
              rawVerdict: record.rawVerdict,
            });

            this.emit({
              platform: this.id,
              type: 'verdict_updated',
              url: problemUrl,
              submissionId: record.submissionId,
              verdict: record.verdict,
              timestamp: record.submissionTimestamp ?? new Date().toISOString(),
            });

            // Remove snapshot after emitting only if verdict is terminal.
            if (record.verdict === 'accepted' || record.verdict === 'wrong_answer' || record.verdict === 'compile_error' || record.verdict === 'runtime_error' || record.verdict === 'time_limit_exceeded') {
              this.stopBurstPolling();
            }
          }
        }
      }
      return records;
    } catch (error) {
      logger.warn('Codeforces user.status poll failed.', {
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  private async findSubmissionRecord(
    submissionId: string,
  ): Promise<CodeforcesSubmissionRecord | null> {
    const cached = this.submissionCache.get(submissionId);
    if (cached && cached.verdict !== 'not_detected') {
      return cached;
    }

    const handle = this.getDetectedHandle();
    if (!handle) {
      return cached ?? null;
    }

    try {
      const records = await fetchCodeforcesUserStatus(handle, 25, this.apiOptions);
      for (const r of records) {
        this.submissionCache.set(r.submissionId, r);
      }
      return this.submissionCache.get(submissionId) ?? null;
    } catch (error) {
      logger.warn('Could not look up Codeforces submission record.', {
        submissionId,
        error: error instanceof Error ? error.message : String(error),
      });
      return cached ?? null;
    }
  }

  private async captureSubmitEvent(event: Event): Promise<void> {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) {
      return;
    }
    const action = form.getAttribute('action') ?? '';
    const isSubmitForm = form.classList.contains('submit-form') || /submit/i.test(action);
    if (!isSubmitForm) {
      return;
    }

    const currentUrl = this.getWindowTarget()?.location.href ?? '';
    const problemRef = parseCodeforcesProblemRef(currentUrl);
    const submitMeta = extractContestIdFromSubmitUrl(currentUrl);

    const formData = new FormData(form);
    const contestIdRaw = String(formData.get('contestId') ?? '').trim();
    const indexRaw = String(formData.get('submittedProblemIndex') ?? '').trim().toUpperCase();
    const contestId = contestIdRaw || problemRef?.contestId || submitMeta.contestId || null;
    const index = indexRaw || problemRef?.index || null;

    let sourceCode = String(formData.get('source') ?? '');
    if (!sourceCode) {
      const fileEntry = formData.get('sourceFile');
      if (fileEntry instanceof File && fileEntry.size > 0 && fileEntry.size <= 512_000) {
        sourceCode = await fileEntry.text().catch(() => '');
      }
    }

    if (!sourceCode) {
      return;
    }

    const langSelect = form.querySelector<HTMLSelectElement>('select[name="programTypeId"]');
    const languageRaw = langSelect?.selectedOptions?.[0]?.textContent?.trim() || null;

    const snapshot: CodeforcesPendingSnapshot = {
      contestId,
      index,
      problemId: contestId && index ? `${contestId}${index}` : null,
      sourceCode,
      languageRaw,
      capturedAt: new Date().toISOString(),
      capturedAtMs: Date.now(),
    };

    this.addPendingSnapshot(snapshot);
    this.emit({
      platform: this.id,
      type: 'submit_initiated',
      url:
        contestId && index
          ? buildCodeforcesProblemUrl(contestId, index, submitMeta.kind)
          : currentUrl,
      submissionId: null,
      verdict: 'not_detected',
      timestamp: snapshot.capturedAt,
    });

    this.startBurstPolling();
  }

  addPendingSnapshot(snapshot: CodeforcesPendingSnapshot): void {
    this.pruneExpiredSnapshots();
    this.pendingSnapshots.push(snapshot);
    this.saveSnapshotsToSession();
  }

  private findMatchingSnapshot(
    contestId: string | null,
    index: string | null,
  ): CodeforcesPendingSnapshot | null {
    this.pruneExpiredSnapshots();
    const normalizedIndex = index?.toUpperCase() ?? null;
    for (let i = this.pendingSnapshots.length - 1; i >= 0; i--) {
      const snap = this.pendingSnapshots[i];
      if (!snap) continue;
      if (contestId && snap.contestId && snap.contestId !== contestId) continue;
      if (normalizedIndex && snap.index && snap.index !== normalizedIndex) continue;
      if (contestId || normalizedIndex) {
        return snap;
      }
    }
    return null;
  }

  private pruneExpiredSnapshots(): void {
    const cutoff = Date.now() - SNAPSHOT_TTL_MS;
    for (let i = this.pendingSnapshots.length - 1; i >= 0; i--) {
      const snap = this.pendingSnapshots[i];
      if (!snap || snap.capturedAtMs < cutoff) {
        this.pendingSnapshots.splice(i, 1);
      }
    }
  }

  private loadSnapshotsFromSession(): void {
    const win = this.getWindowTarget();
    try {
      const raw = win?.sessionStorage?.getItem(SNAPSHOT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        this.pendingSnapshots.length = 0;
        for (const item of parsed) {
          if (item && typeof item === 'object' && typeof (item as CodeforcesPendingSnapshot).sourceCode === 'string') {
            this.pendingSnapshots.push(item as CodeforcesPendingSnapshot);
          }
        }
        this.pruneExpiredSnapshots();
      }
    } catch {
      // sessionStorage may be blocked or unavailable.
    }
  }

  private saveSnapshotsToSession(): void {
    const win = this.getWindowTarget();
    try {
      win?.sessionStorage?.setItem(
        SNAPSHOT_STORAGE_KEY,
        JSON.stringify(this.pendingSnapshots.slice(-10)),
      );
    } catch {
      // Ignore quota/storage errors.
    }
  }

  private startBurstPolling(): void {
    this.stopBurstPolling();
    this.pollAttempts = 0;

    const tick = () => {
      if (this.pollAttempts >= MAX_POLL_ATTEMPTS) {
        this.stopBurstPolling();
        return;
      }
      this.pollAttempts += 1;
      void this.pollUserStatusOnce().then(() => {
        if (this.active && this.pollAttempts < MAX_POLL_ATTEMPTS && this.pollTimer !== null) {
          this.pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
        }
      });
    };

    this.pollTimer = setTimeout(tick, POLL_INTERVAL_MS);
  }

  private stopBurstPolling(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private emit(event: SubmissionEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.warn('Codeforces submission event listener threw.', {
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
