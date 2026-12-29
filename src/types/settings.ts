export type TopicOrganizationMode = 'topic-first' | 'platform-first' | 'flat';

export type PreferredLanguage =
  | 'auto'
  | 'cpp'
  | 'java'
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'go'
  | 'rust'
  | 'c';

export interface GitHubRepoSettings {
  owner: string;
  name: string;
  branch: string;
  rootFolder: string;
}

export interface UserSettings {
  github: GitHubRepoSettings;
  autoSync: boolean;
  confirmBeforeUpload: boolean;
  preferredLanguage: PreferredLanguage;
  topicOrganization: TopicOrganizationMode;
}

export const DEFAULT_SETTINGS: UserSettings = {
  github: {
    owner: '',
    name: '',
    branch: 'main',
    rootFolder: '',
  },
  autoSync: true,
  confirmBeforeUpload: false,
  preferredLanguage: 'auto',
  topicOrganization: 'topic-first',
};
