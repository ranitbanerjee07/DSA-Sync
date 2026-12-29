import type { PlatformId, PreferredLanguage, TopicOrganizationMode } from '@/types';

export const APP_NAME = 'DSA Sync';
export const APP_VERSION = '0.1.0';

export const STORAGE_KEYS = {
  SETTINGS: 'dsa_sync_settings',
  GITHUB_AUTH_TOKEN: 'dsa_sync_github_auth_token',
  GITHUB_CONNECTION: 'dsa_sync_github_connection',
  SYNC_STATE: 'dsa_sync_sync_state',
  ACTIVE_TAB_CONTEXTS: 'dsa_sync_active_tab_contexts',
  CAPTURED_SUBMISSIONS: 'dsa_sync_captured_submissions',
  LOGS: 'dsa_sync_logs',
} as const;

export const MAX_LOG_ENTRIES = 200;

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  leetcode: 'LeetCode',
  codeforces: 'Codeforces',
  geeksforgeeks: 'GeeksforGeeks',
};

export const LANGUAGE_OPTIONS: ReadonlyArray<{ value: PreferredLanguage; label: string }> = [
  { value: 'auto', label: 'Auto-detect from submission' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'c', label: 'C' },
];

export const TOPIC_ORGANIZATION_OPTIONS: ReadonlyArray<{
  value: TopicOrganizationMode;
  label: string;
  description: string;
  example: string;
}> = [
  {
    value: 'topic-first',
    label: 'Topic first (recommended)',
    description: 'Group all problems by their primary canonical DSA topic across platforms.',
    example: 'Arrays/leetcode-0001-two-sum/solution.cpp',
  },
  {
    value: 'platform-first',
    label: 'Platform first',
    description: 'Separate folders for each coding platform, then group by DSA topic.',
    example: 'leetcode/Arrays/0001-two-sum/solution.cpp',
  },
  {
    value: 'flat',
    label: 'Flat structure',
    description: 'Place every problem directly under the root folder.',
    example: 'leetcode-0001-two-sum/solution.cpp',
  },
];

export const DEFAULT_GITHUB_CONNECTION = {
  status: 'disconnected' as const,
  username: null,
  lastCheckedAt: null,
  errorMessage: null,
};

export const DEFAULT_SYNC_STATE = {
  status: 'idle' as const,
  lastSyncedAt: null,
  lastProblemTitle: null,
  lastCommitUrl: null,
  lastError: null,
};
