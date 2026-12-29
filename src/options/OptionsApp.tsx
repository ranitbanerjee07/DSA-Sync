import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { StatusBadge } from '@/components/StatusBadge';
import { Toggle } from '@/components/Toggle';
import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_GITHUB_CONNECTION,
  LANGUAGE_OPTIONS,
  TOPIC_ORGANIZATION_OPTIONS,
} from '@/config/constants';
import { sendMessage } from '@/messaging';
import {
  DEFAULT_SETTINGS,
  type GitHubConnectionState,
  type GitHubRepoSummary,
  type GitHubRepoValidationResult,
  type LogEntry,
  type PreferredLanguage,
  type StatusSnapshot,
  type TopicOrganizationMode,
  type UserSettings,
} from '@/types';
import { buildRepositoryUrl } from '@/utils/platformDetector';

function buildPreviewPath(settings: UserSettings): string {
  const root = settings.github.rootFolder
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const selected = TOPIC_ORGANIZATION_OPTIONS.find(
    (opt) => opt.value === settings.topicOrganization,
  );
  const sample = selected?.example ?? 'Arrays/leetcode-0001-two-sum/solution.cpp';
  return root ? `${root}/${sample}` : sample;
}

export function OptionsApp() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [connection, setConnection] = useState<GitHubConnectionState>(DEFAULT_GITHUB_CONNECTION);
  const [tokenInput, setTokenInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [validatingRepo, setValidatingRepo] = useState(false);
  const [repoValidation, setRepoValidation] = useState<GitHubRepoValidationResult | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const refreshLogs = useCallback(async () => {
    const refreshedLogs = await sendMessage<LogEntry[]>({ type: 'GET_LOGS' });
    setLogs(refreshedLogs);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const [status, loadedLogs] = await Promise.all([
        sendMessage<StatusSnapshot>({ type: 'GET_STATUS' }),
        sendMessage<LogEntry[]>({ type: 'GET_LOGS' }),
      ]);
      setSettings(status.settings);
      setConnection(status.githubConnection);
      setLogs(loadedLogs);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Failed to load settings.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleConnectGitHub = async () => {
    const token = tokenInput.trim();
    if (!token) {
      setAuthNotice({ tone: 'error', text: 'Enter a GitHub Fine-Grained Personal Access Token.' });
      return;
    }

    setAuthBusy(true);
    setAuthNotice(null);
    setRepoValidation(null);
    // Clear raw token from React state immediately before making async call.
    setTokenInput('');
    try {
      const updatedConnection = await sendMessage<GitHubConnectionState>({
        type: 'GITHUB_CONNECT',
        payload: { token },
      });
      setConnection(updatedConnection);
      setAuthNotice({
        tone: 'success',
        text: `Authorized as @${updatedConnection.username}. Token is stored locally in chrome.storage.local.`,
      });
      await refreshLogs();
    } catch (error) {
      setConnection({
        status: 'error',
        username: null,
        lastCheckedAt: new Date().toISOString(),
        errorMessage: error instanceof Error ? error.message : 'Authorization failed.',
      });
      setAuthNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'GitHub authorization failed.',
      });
      await refreshLogs().catch(() => {});
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDisconnectGitHub = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    setRepoValidation(null);
    setRepos([]);
    try {
      const cleared = await sendMessage<GitHubConnectionState>({ type: 'GITHUB_DISCONNECT' });
      setConnection(cleared);
      setAuthNotice({ tone: 'success', text: 'Disconnected from GitHub and cleared local token.' });
      await refreshLogs();
    } catch (error) {
      setAuthNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Failed to disconnect.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoadRepos = async () => {
    setLoadingRepos(true);
    setAuthNotice(null);
    try {
      const list = await sendMessage<GitHubRepoSummary[]>({ type: 'GITHUB_LIST_REPOS' });
      setRepos(list);
      if (list.length === 0) {
        setAuthNotice({
          tone: 'error',
          text: 'No repositories are accessible with this token. Check repository selection on GitHub.',
        });
      }
    } catch (error) {
      setAuthNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Failed to load repositories.',
      });
    } finally {
      setLoadingRepos(false);
    }
  };

  const handleValidateRepo = async () => {
    setValidatingRepo(true);
    setRepoValidation(null);
    setNotice(null);
    try {
      const result = await sendMessage<GitHubRepoValidationResult>({
        type: 'GITHUB_VALIDATE_REPO',
        payload: {
          owner: settings.github.owner,
          name: settings.github.name,
          branch: settings.github.branch || 'main',
        },
      });
      setRepoValidation(result);
      await refreshLogs();
    } catch (error) {
      setRepoValidation({
        valid: false,
        owner: settings.github.owner,
        name: settings.github.name,
        branch: settings.github.branch || 'main',
        defaultBranch: 'main',
        private: false,
        canPush: false,
        branchExists: false,
        isEmpty: false,
        availableBranches: [],
        message: error instanceof Error ? error.message : 'Repository validation failed.',
      });
      await refreshLogs().catch(() => {});
    } finally {
      setValidatingRepo(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const updated = await sendMessage<UserSettings>({
        type: 'UPDATE_SETTINGS',
        payload: settings,
      });
      setSettings(updated);
      await refreshLogs();
      setNotice({ tone: 'success', text: 'Settings saved to local extension storage.' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setNotice(null);
    setRepoValidation(null);
    try {
      const defaults = await sendMessage<UserSettings>({ type: 'RESET_SETTINGS' });
      setSettings(defaults);
      await refreshLogs();
      setNotice({ tone: 'success', text: 'Settings restored to defaults.' });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Failed to reset settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearLogs = async () => {
    try {
      await sendMessage({ type: 'CLEAR_LOGS' });
      setLogs([]);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Failed to clear logs.',
      });
    }
  };

  const repoUrl = useMemo(
    () => buildRepositoryUrl(settings.github.owner, settings.github.name),
    [settings.github.owner, settings.github.name],
  );
  const pathPreview = useMemo(() => buildPreviewPath(settings), [settings]);
  const isConnected = connection.status === 'connected';

  return (
    <div className="min-h-screen bg-surface-base text-slate-100">
      <div className="mx-auto max-w-3xl px-6 py-10">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-6">
          <div className="flex items-center gap-3">
            <BrandLogo size={36} />
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">
                {APP_NAME} Settings
              </h1>
              <p className="mt-0.5 text-xs text-slate-400">
                Authorize GitHub, configure your target repository, and control sync behavior.
              </p>
            </div>
          </div>
          <StatusBadge label={`v${APP_VERSION}`} tone="info" />
        </header>

        {loading ? (
          <div className="mt-8 rounded-xl border border-border-subtle bg-surface-card p-10 text-center">
            <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-border-strong border-t-accent-blue" />
            <p className="mt-3 text-sm text-slate-400">Loading settings…</p>
          </div>
        ) : (
          <div className="mt-8 space-y-6">
            {/* GitHub Authorization */}
            <section className="rounded-xl border border-border-subtle bg-surface-card p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">GitHub Authorization</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Connect securely using a Fine-Grained Personal Access Token scoped to a single repository.
                  </p>
                </div>
                <StatusBadge
                  label={
                    isConnected && connection.username
                      ? `Connected · @${connection.username}`
                      : connection.status === 'error'
                        ? 'Auth error'
                        : 'Disconnected'
                  }
                  tone={
                    isConnected ? 'success' : connection.status === 'error' ? 'danger' : 'neutral'
                  }
                />
              </div>

              <div className="mt-4 rounded-lg border border-border-subtle bg-surface-base/70 px-3.5 py-2.5 text-[11px] leading-5 text-slate-400">
                <span className="font-semibold text-slate-300">Minimum permissions:</span> On GitHub
                (<code className="text-sky-400">Settings → Developer settings → Fine-grained tokens</code>), select{' '}
                <strong className="text-slate-200">Only select repositories</strong> and grant{' '}
                <strong className="text-slate-200">Contents: Read and write</strong> (<span className="text-slate-300">Metadata: Read-only</span> is added automatically).
                The token stays inside your local browser profile (<code className="text-slate-300">chrome.storage.local</code>), is never synced, never logged, and is only read by the background service worker.
              </div>

              {isConnected ? (
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleLoadRepos()}
                    disabled={loadingRepos || authBusy}
                    className="rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-surface-hover disabled:opacity-50"
                  >
                    {loadingRepos ? 'Loading repositories…' : 'Load My Repositories'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnectGitHub()}
                    disabled={authBusy}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    Disconnect GitHub
                  </button>
                </div>
              ) : (
                <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="gh-token"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="github_pat_..."
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    className="flex-1 rounded-lg border border-border-strong bg-surface-base px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue"
                  />
                  <button
                    type="button"
                    onClick={() => void handleConnectGitHub()}
                    disabled={authBusy || !tokenInput.trim()}
                    className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {authBusy ? 'Verifying…' : 'Connect GitHub'}
                  </button>
                </div>
              )}

              {authNotice && (
                <div
                  role="status"
                  className={`mt-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                    authNotice.tone === 'success'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {authNotice.text}
                </div>
              )}
            </section>

            {/* Settings Form */}
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
              {/* GitHub Target Repository */}
              <section className="rounded-xl border border-border-subtle bg-surface-card p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-100">GitHub Repository</h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Select an authorized repository or enter owner, name, and branch manually.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {repoUrl && (
                      <a
                        href={repoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-sky-400 hover:bg-surface-hover"
                      >
                        Open on GitHub ↗
                      </a>
                    )}
                  </div>
                </div>

                {repos.length > 0 && (
                  <div className="mb-4">
                    <label htmlFor="gh-repo-picker" className="mb-1.5 block text-xs font-medium text-slate-300">
                      Quick Select Repository
                    </label>
                    <select
                      id="gh-repo-picker"
                      defaultValue=""
                      onChange={(e) => {
                        const chosen = repos.find((r) => r.fullName === e.target.value);
                        if (chosen) {
                          setSettings((prev) => ({
                            ...prev,
                            github: {
                              ...prev.github,
                              owner: chosen.owner,
                              name: chosen.name,
                              branch: chosen.defaultBranch || 'main',
                            },
                          }));
                          setRepoValidation(null);
                        }
                      }}
                      className="w-full rounded-lg border border-border-strong bg-surface-base px-3 py-2 font-mono text-xs text-slate-100 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue"
                    >
                      <option value="">Choose a repository…</option>
                      {repos.map((repo) => (
                        <option key={repo.fullName} value={repo.fullName}>
                          {repo.fullName} ({repo.private ? 'private' : 'public'} · {repo.defaultBranch}
                          {repo.canPush ? '' : ' · read-only'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="gh-owner" className="mb-1.5 block text-xs font-medium text-slate-300">
                      Repository Owner
                    </label>
                    <input
                      id="gh-owner"
                      type="text"
                      placeholder="e.g., octocat"
                      value={settings.github.owner}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          github: { ...prev.github, owner: e.target.value },
                        }))
                      }
                      className="w-full rounded-lg border border-border-strong bg-surface-base px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue"
                    />
                  </div>

                  <div>
                    <label htmlFor="gh-repo" className="mb-1.5 block text-xs font-medium text-slate-300">
                      Repository Name
                    </label>
                    <input
                      id="gh-repo"
                      type="text"
                      placeholder="e.g., dsa-solutions"
                      value={settings.github.name}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          github: { ...prev.github, name: e.target.value },
                        }))
                      }
                      className="w-full rounded-lg border border-border-strong bg-surface-base px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue"
                    />
                  </div>

                  <div>
                    <label htmlFor="gh-branch" className="mb-1.5 block text-xs font-medium text-slate-300">
                      Branch
                    </label>
                    <input
                      id="gh-branch"
                      type="text"
                      placeholder="main"
                      value={settings.github.branch}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          github: { ...prev.github, branch: e.target.value },
                        }))
                      }
                      className="w-full rounded-lg border border-border-strong bg-surface-base px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue"
                    />
                  </div>

                  <div>
                    <label htmlFor="gh-root" className="mb-1.5 block text-xs font-medium text-slate-300">
                      Root Folder <span className="text-slate-500">(optional)</span>
                    </label>
                    <input
                      id="gh-root"
                      type="text"
                      placeholder="e.g., solutions"
                      value={settings.github.rootFolder}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          github: { ...prev.github, rootFolder: e.target.value },
                        }))
                      }
                      className="w-full rounded-lg border border-border-strong bg-surface-base px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleValidateRepo()}
                    disabled={
                      !isConnected ||
                      validatingRepo ||
                      !settings.github.owner.trim() ||
                      !settings.github.name.trim()
                    }
                    className="rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {validatingRepo ? 'Validating…' : 'Validate Access & Branch'}
                  </button>
                  {!isConnected && (
                    <span className="text-[11px] text-slate-500">
                      Connect GitHub above to verify permissions and branch.
                    </span>
                  )}
                </div>

                {repoValidation && (
                  <div
                    role="status"
                    className={`mt-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                      repoValidation.valid
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    }`}
                  >
                    {repoValidation.message}
                  </div>
                )}
              </section>

              {/* Sync Behavior */}
              <section className="space-y-3 rounded-xl border border-border-subtle bg-surface-card p-6">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Sync Behavior</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Control when accepted submissions should be prepared and uploaded.
                  </p>
                </div>

                <Toggle
                  id="auto-sync"
                  label="Auto-sync accepted submissions"
                  description="Automatically queue and sync solutions when an Accepted verdict is detected."
                  checked={settings.autoSync}
                  onChange={(checked) => setSettings((prev) => ({ ...prev, autoSync: checked }))}
                />

                <Toggle
                  id="confirm-upload"
                  label="Confirmation before upload"
                  description="Pause before pushing each submission to GitHub until you confirm it."
                  checked={settings.confirmBeforeUpload}
                  onChange={(checked) =>
                    setSettings((prev) => ({ ...prev, confirmBeforeUpload: checked }))
                  }
                />

                <div className="pt-2">
                  <label
                    htmlFor="preferred-lang"
                    className="mb-1.5 block text-xs font-medium text-slate-300"
                  >
                    Preferred Language
                  </label>
                  <select
                    id="preferred-lang"
                    value={settings.preferredLanguage}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        preferredLanguage: e.target.value as PreferredLanguage,
                      }))
                    }
                    className="w-full rounded-lg border border-border-strong bg-surface-base px-3 py-2 text-sm text-slate-100 focus:border-accent-blue focus:outline-none focus:ring-1 focus:ring-accent-blue sm:max-w-xs"
                  >
                    {LANGUAGE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Used as a fallback preference when a platform language hint is unavailable.
                  </p>
                </div>
              </section>

              {/* Topic Organization */}
              <section className="rounded-xl border border-border-subtle bg-surface-card p-6">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Topic Organization</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Choose how synced solutions are arranged inside your repository.
                  </p>
                </div>

                <div className="mt-4 space-y-2.5">
                  {TOPIC_ORGANIZATION_OPTIONS.map((option) => {
                    const selected = settings.topicOrganization === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors ${
                          selected
                            ? 'border-accent-blue/60 bg-sky-500/5'
                            : 'border-border-subtle bg-surface-elevated/40 hover:bg-surface-elevated/80'
                        }`}
                      >
                        <input
                          type="radio"
                          name="topic-organization"
                          value={option.value}
                          checked={selected}
                          onChange={() =>
                            setSettings((prev) => ({
                              ...prev,
                              topicOrganization: option.value as TopicOrganizationMode,
                            }))
                          }
                          className="mt-0.5 accent-sky-400"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-100">
                            {option.label}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-400">
                            {option.description}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="mt-4 rounded-lg border border-border-subtle bg-surface-base px-3.5 py-2.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Path Preview
                  </span>
                  <code className="mt-1 block break-all font-mono text-xs text-emerald-400">
                    {pathPreview}
                  </code>
                </div>
              </section>

              {/* Feedback & Submit */}
              {notice && (
                <div
                  role="status"
                  className={`rounded-lg border px-4 py-3 text-xs ${
                    notice.tone === 'success'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  }`}
                >
                  {notice.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => void handleReset()}
                  disabled={saving}
                  className="rounded-lg border border-border-strong bg-surface-elevated px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-surface-hover disabled:opacity-50"
                >
                  Reset to Defaults
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-500 px-5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                >
                  {saving ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Extension Logs */}
        <section className="mt-10 rounded-xl border border-border-subtle bg-surface-card p-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Runtime Logs</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Sensitive fields and tokens are automatically redacted before storage.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleClearLogs()}
              disabled={logs.length === 0}
              className="rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-surface-hover disabled:opacity-40"
            >
              Clear
            </button>
          </div>

          {logs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border-subtle bg-surface-base/60 px-4 py-5 text-center text-xs text-slate-500">
              No log entries recorded yet.
            </p>
          ) : (
            <div className="max-h-60 overflow-y-auto rounded-lg border border-border-subtle bg-surface-base font-mono text-[11px]">
              {logs
                .slice()
                .reverse()
                .map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2.5 border-b border-border-subtle/60 px-3 py-2 last:border-b-0"
                  >
                    <span className="shrink-0 text-slate-500">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                    <span
                      className={`shrink-0 uppercase ${
                        entry.level === 'error'
                          ? 'text-rose-400'
                          : entry.level === 'warn'
                            ? 'text-amber-400'
                            : entry.level === 'info'
                              ? 'text-sky-400'
                              : 'text-slate-400'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="shrink-0 text-slate-400">[{entry.scope}]</span>
                    <span className="min-w-0 flex-1 break-words text-slate-200">
                      {entry.message}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
