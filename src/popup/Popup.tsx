import { useCallback, useEffect, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { APP_NAME, APP_VERSION, PLATFORM_LABELS } from '@/config/constants';
import { sendMessage } from '@/messaging';
import type {
  Difficulty,
  GitHubConnectionStatus,
  StatusSnapshot,
  SubmissionVerdict,
  SyncStatus,
} from '@/types';
import { buildRepositoryUrl } from '@/utils/platformDetector';

function difficultyMeta(difficulty: Difficulty): { label: string; tone: BadgeTone } {
  switch (difficulty) {
    case 'easy':
      return { label: 'Easy', tone: 'success' };
    case 'medium':
      return { label: 'Medium', tone: 'warning' };
    case 'hard':
      return { label: 'Hard', tone: 'danger' };
    default:
      return { label: 'Unknown', tone: 'neutral' };
  }
}

function verdictMeta(verdict: SubmissionVerdict): { label: string; tone: BadgeTone } {
  switch (verdict) {
    case 'accepted':
      return { label: 'Accepted', tone: 'success' };
    case 'wrong_answer':
      return { label: 'Wrong Answer', tone: 'danger' };
    case 'time_limit_exceeded':
      return { label: 'TLE', tone: 'warning' };
    case 'runtime_error':
      return { label: 'Runtime Error', tone: 'danger' };
    case 'compile_error':
      return { label: 'Compile Error', tone: 'danger' };
    case 'not_detected':
      return { label: 'Not detected', tone: 'neutral' };
    default:
      return { label: 'Unknown', tone: 'neutral' };
  }
}

function githubMeta(status: GitHubConnectionStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'connected':
      return { label: 'Connected', tone: 'success' };
    case 'error':
      return { label: 'Error', tone: 'danger' };
    default:
      return { label: 'Disconnected', tone: 'neutral' };
  }
}

function syncMeta(status: SyncStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'syncing':
      return { label: 'Syncing', tone: 'info' };
    case 'synced':
      return { label: 'Synced', tone: 'success' };
    case 'skipped_duplicate':
      return { label: 'Duplicate skipped', tone: 'info' };
    case 'needs_confirmation':
      return { label: 'Awaiting confirm', tone: 'warning' };
    case 'error':
      return { label: 'Sync error', tone: 'danger' };
    default:
      return { label: 'Idle', tone: 'neutral' };
  }
}

export function Popup() {
  const [snapshot, setSnapshot] = useState<StatusSnapshot | null>(null);
  const [activeTabId, setActiveTabId] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      let tabId: number | undefined;
      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        tabId = activeTab?.id;
      }
      setActiveTabId(tabId);
      const data = await sendMessage<StatusSnapshot>({
        type: 'GET_STATUS',
        payload: { tabId },
      });
      setSnapshot(data);
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Unable to load extension status.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleManualSync = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const outcome = await sendMessage<
        | { status: 'synced'; result: { filesCommitted: string[]; commitUrl: string } }
        | { status: 'needs_confirmation'; submissionId: string }
      >({
        type: 'MANUAL_SYNC_REQUEST',
        payload: {
          tabId: activeTabId,
          url: snapshot?.problemContext?.url,
        },
      });
      await loadStatus();
      if (outcome.status === 'synced') {
        setFeedback({
          tone: 'success',
          text: `Synced ${outcome.result.filesCommitted.join(', ')} to GitHub.`,
        });
      } else if (outcome.status === 'needs_confirmation') {
        setFeedback({
          tone: 'info',
          text: 'Confirmation before upload is enabled in Settings.',
        });
      }
    } catch (error) {
      await loadStatus();
      setFeedback({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Manual sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleOpenSettings = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      void chrome.runtime.openOptionsPage();
    }
  };

  const repoUrl = snapshot
    ? buildRepositoryUrl(snapshot.settings.github.owner, snapshot.settings.github.name)
    : null;

  const handleViewRepo = () => {
    if (!repoUrl) {
      return;
    }
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      void chrome.tabs.create({ url: repoUrl });
    }
  };

  const problem = snapshot?.problemContext ?? null;
  const ghStatus = githubMeta(snapshot?.githubConnection.status ?? 'disconnected');
  const syncStatus = syncMeta(snapshot?.syncState.status ?? 'idle');

  return (
    <div className="flex w-[360px] flex-col bg-surface-base text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-border-subtle bg-surface-card px-4 py-3">
        <div className="flex items-center gap-2.5">
          <BrandLogo size={26} />
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-100">{APP_NAME}</h1>
            <p className="font-mono text-[10px] text-slate-400">v{APP_VERSION} · MV3</p>
          </div>
        </div>
        <StatusBadge label={ghStatus.label} tone={ghStatus.tone} />
      </header>

      {/* Main Content */}
      <main className="space-y-3 p-4">
        {loading ? (
          <div className="rounded-lg border border-border-subtle bg-surface-card px-4 py-8 text-center">
            <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-border-strong border-t-accent-blue" />
            <p className="mt-2.5 text-xs text-slate-400">Loading extension state…</p>
          </div>
        ) : (
          <>
            {/* Active Problem Card / Empty State */}
            <section className="rounded-lg border border-border-subtle bg-surface-card p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Active Problem
                </span>
                {problem ? (
                  <span className="font-mono text-[11px] text-sky-400">
                    {PLATFORM_LABELS[problem.platform]}
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-slate-500">None</span>
                )}
              </div>

              {problem ? (
                <div className="space-y-2.5">
                  <div>
                    <p className="truncate text-sm font-medium text-slate-100">
                      {problem.title ?? problem.problemSlug ?? 'Untitled problem'}
                    </p>
                    {problem.problemSlug && (
                      <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                        {problem.problemSlug}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="rounded-md border border-border-subtle bg-surface-base/70 px-2.5 py-2">
                      <span className="block text-[10px] text-slate-500">Difficulty</span>
                      <div className="mt-1">
                        <StatusBadge
                          label={difficultyMeta(problem.difficulty).label}
                          tone={difficultyMeta(problem.difficulty).tone}
                        />
                      </div>
                    </div>

                    <div className="rounded-md border border-border-subtle bg-surface-base/70 px-2.5 py-2">
                      <span className="block text-[10px] text-slate-500">Submission</span>
                      <div className="mt-1">
                        <StatusBadge
                          label={verdictMeta(problem.submissionStatus).label}
                          tone={verdictMeta(problem.submissionStatus).tone}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border-strong bg-surface-base/60 px-3 py-5 text-center">
                  <svg
                    className="mx-auto h-7 w-7 text-slate-500"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M17.25 6.75 22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3-4.5 16.5"
                    />
                  </svg>
                  <p className="mt-2 text-xs font-medium text-slate-300">No problem detected</p>
                  <p className="mt-1 text-[11px] leading-4 text-slate-500">
                    Open a problem on LeetCode, Codeforces, or GeeksforGeeks to track it here.
                  </p>
                </div>
              )}
            </section>

            {/* Sync & GitHub Status */}
            <section className="rounded-lg border border-border-subtle bg-surface-card p-3.5">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
                    Sync Status
                  </span>
                  <div className="mt-1.5">
                    <StatusBadge label={syncStatus.label} tone={syncStatus.tone} />
                  </div>
                </div>
                <div>
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-500">
                    Repository
                  </span>
                  <p className="mt-1.5 truncate font-mono text-[11px] text-slate-300">
                    {repoUrl
                      ? `${snapshot?.settings.github.owner}/${snapshot?.settings.github.name}`
                      : 'Not configured'}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-[11px] text-slate-400">
                <span>GitHub connection</span>
                <span className="font-mono text-slate-300">
                  {snapshot?.githubConnection.username
                    ? `@${snapshot.githubConnection.username}`
                    : ghStatus.label}
                </span>
              </div>
            </section>

            {/* Feedback Banner */}
            {feedback && (
              <div
                role="status"
                className={`rounded-md border px-3 py-2 text-[11px] leading-4 ${
                  feedback.tone === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : feedback.tone === 'error'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                      : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Actions */}
            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={syncing}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <svg
                  className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16.023 9.348h4.992V4.356M2.985 19.644v-4.992h4.992m0 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182"
                  />
                </svg>
                {syncing ? 'Checking…' : 'Manual Sync'}
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-surface-hover"
                >
                  Settings
                </button>
                <button
                  type="button"
                  onClick={handleViewRepo}
                  disabled={!repoUrl}
                  title={repoUrl ?? 'Configure repository owner and name in Settings'}
                  className="rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
                >
                  View Repository
                </button>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
