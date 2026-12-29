export interface LanguageSpec {
  canonical: string;
  extension: string;
  displayName: string;
}

const LANGUAGE_TABLE: ReadonlyArray<{
  spec: LanguageSpec;
  aliases: ReadonlyArray<string>;
}> = [
  {
    spec: { canonical: 'cpp', extension: 'cpp', displayName: 'C++' },
    aliases: [
      'cpp',
      'c++',
      'c++11',
      'c++14',
      'c++17',
      'c++20',
      'c++23',
      'gnu c++',
      'gnu c++11',
      'gnu c++14',
      'gnu c++17',
      'gnu c++20',
      'gnu c++23',
      'clang++',
      'clang++17',
      'clang++20',
      'g++',
    ],
  },
  {
    spec: { canonical: 'c', extension: 'c', displayName: 'C' },
    aliases: ['c', 'gnu c11', 'gcc', 'c11', 'c99'],
  },
  {
    spec: { canonical: 'java', extension: 'java', displayName: 'Java' },
    aliases: ['java', 'java8', 'java11', 'java17', 'java21', 'java 8', 'java 11', 'java 17', 'java 21'],
  },
  {
    spec: { canonical: 'python', extension: 'py', displayName: 'Python' },
    aliases: ['python', 'python3', 'python 3', 'python 2', 'pypy', 'pypy3', 'pypy 3'],
  },
  {
    spec: { canonical: 'javascript', extension: 'js', displayName: 'JavaScript' },
    aliases: ['javascript', 'js', 'node.js', 'nodejs', 'node'],
  },
  {
    spec: { canonical: 'typescript', extension: 'ts', displayName: 'TypeScript' },
    aliases: ['typescript', 'ts'],
  },
  {
    spec: { canonical: 'go', extension: 'go', displayName: 'Go' },
    aliases: ['go', 'golang'],
  },
  {
    spec: { canonical: 'rust', extension: 'rs', displayName: 'Rust' },
    aliases: ['rust', 'rs'],
  },
  {
    spec: { canonical: 'kotlin', extension: 'kt', displayName: 'Kotlin' },
    aliases: ['kotlin', 'kt'],
  },
  {
    spec: { canonical: 'csharp', extension: 'cs', displayName: 'C#' },
    aliases: ['csharp', 'c#', 'cs', 'mono c#', '.net core c#'],
  },
  {
    spec: { canonical: 'swift', extension: 'swift', displayName: 'Swift' },
    aliases: ['swift'],
  },
  {
    spec: { canonical: 'ruby', extension: 'rb', displayName: 'Ruby' },
    aliases: ['ruby', 'rb'],
  },
  {
    spec: { canonical: 'php', extension: 'php', displayName: 'PHP' },
    aliases: ['php'],
  },
  {
    spec: { canonical: 'sql', extension: 'sql', displayName: 'SQL' },
    aliases: ['sql', 'mysql', 'postgresql', 'ms sql server', 'oracle'],
  },
];

const ALIAS_MAP = new Map<string, LanguageSpec>();
for (const entry of LANGUAGE_TABLE) {
  for (const alias of entry.aliases) {
    ALIAS_MAP.set(alias, entry.spec);
  }
}

export function normalizeLanguage(raw: string | null | undefined): LanguageSpec | null {
  if (!raw) {
    return null;
  }
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) {
    return null;
  }
  const exact = ALIAS_MAP.get(normalized);
  if (exact) {
    return exact;
  }

  // Handle versioned compiler labels (e.g. "GNU C++20 (64)", "Python 3.12", "Java 21 64bit").
  if (normalized.includes('c++') || normalized.includes('g++') || normalized.includes('clang++')) {
    return ALIAS_MAP.get('cpp') ?? null;
  }
  if (normalized.startsWith('python') || normalized.startsWith('pypy')) {
    return ALIAS_MAP.get('python') ?? null;
  }
  if (normalized.startsWith('java ')) {
    return ALIAS_MAP.get('java') ?? null;
  }
  if (normalized.startsWith('rust')) {
    return ALIAS_MAP.get('rust') ?? null;
  }
  if (normalized.startsWith('kotlin')) {
    return ALIAS_MAP.get('kotlin') ?? null;
  }
  if (normalized.startsWith('go ') || normalized === 'golang') {
    return ALIAS_MAP.get('go') ?? null;
  }
  if (normalized.startsWith('node') || normalized.startsWith('javascript')) {
    return ALIAS_MAP.get('javascript') ?? null;
  }
  if (normalized.startsWith('typescript')) {
    return ALIAS_MAP.get('typescript') ?? null;
  }
  if (normalized.includes('c#')) {
    return ALIAS_MAP.get('csharp') ?? null;
  }
  if (normalized.startsWith('gnu c')) {
    return ALIAS_MAP.get('c') ?? null;
  }

  return null;
}
