# DSA Sync

> Automatically detect accepted DSA submissions from **LeetCode**, **Codeforces**, and **GeeksforGeeks**, extract the exact submitted source code, organize it by DSA topic, generate documentation, and sync it to your GitHub repository — directly from a Manifest V3 Chrome Extension.

> **Current Status:** Phases 0–6 implemented, built, and unit-tested (**65/65 unit tests passing**). Live browser testing against real platform accounts and a real GitHub test repository is pending. Next phase: **Automatic Sync Pipeline** (`README.md` + `metadata.json` generation, SHA-256 deduplication, retry queue, sync history, and notifications). See [PROJECT_STATUS.md](file:///d:/DSA-AutoSync/PROJECT_STATUS.md) for the full checkpoint.

---

## Implemented Features

- **MV3 Extension Shell:** React 19 · TypeScript 5.7 · Vite 6 · Tailwind CSS 3 · Vitest 2
- **Multi-Platform Architecture:** Shared `PlatformAdapter` contract, normalized `Submission` model, `AdapterRegistry`, and platform-independent `SubmissionSyncPort`
- **LeetCode Adapter (`src/adapters/leetcode/`):** Passive `MAIN`-world `fetch` bridge (`leetcode-bridge.js`), GraphQL `questionData` & `submissionDetails` client, Run Code exclusion, 2-tier exact source retrieval, duplicate suppression, and honest error/auth handling *(unit-tested; live test pending)*
- **Codeforces Adapter (`src/adapters/codeforces/`):** Official `user.status` & `contest.standings` API clients (rate-limit throttled), Gym & contest support, Cloudflare detection, and 3-tier exact source retrieval (`#program-source-text` + submit-form snapshot) *(unit-tested; live test pending)*
- **GeeksforGeeks Adapter (`src/adapters/geeksforgeeks/`):** Passive `MAIN`-world `fetch` + `XHR` bridge (`gfg-bridge.js`), Compile & Run exclusion, delayed-verdict handling, `practiceapi` / `__NEXT_DATA__` metadata parsing, and 2-tier exact source retrieval *(unit-tested; live DevTools check pending)*
- **Secure GitHub Integration (`src/github/`):** Zero-backend **Fine-Grained PAT** auth stored strictly in `chrome.storage.local`, background-only token access, value/key redaction in logger, repository/branch/push validation, empty-repo handling, file creation/update via Contents API (UTF-8 safe Base64), and Disconnect *(unit-tested; live GitHub test pending)*
- **UI:** Dark developer-tool **Popup** (`src/popup/`) and **Settings** page (`src/options/`) with GitHub Auth, Repo picker/validator, Sync preferences, Topic organization + live path preview, and sanitized Runtime Logs viewer
- **Manual Sync:** Wired to push captured syncable Accepted submissions through `GitHubSyncEngine`

## Not Yet Implemented (Next Phase)

- Automatic upload trigger immediately upon Accepted verdict (currently manual trigger only)
- Per-problem `README.md` and `metadata.json` generators
- SHA-256 content-hash deduplication & persistent retry queue
- Sync history UI & Chrome notifications
- Atomic multi-file Git Data API commits

### Out of Scope
- AI problem analysis or AI-generated approaches
- DSA analytics dashboards
- Separate web application or backend (no Supabase)
- Additional coding platforms beyond LeetCode, Codeforces, and GeeksforGeeks

## Build, Test & Load in Chrome

```bash
npm install
npm run build     # tsc --noEmit + app + content.js + leetcode-bridge.js + gfg-bridge.js
npm test          # Vitest unit test suite
```

To load in Chrome:
1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select **`d:\DSA-AutoSync\dist`**.
3. Open **DSA Sync → Settings** to authorize a single-repo Fine-Grained GitHub PAT (`Contents: Read and write`).

## Security Principles

- GitHub tokens are **never** hardcoded, logged, or stored in `chrome.storage.sync`.
- Tokens live strictly in `chrome.storage.local` and are read exclusively by the background service worker.
- Only minimal MV3 permissions are requested: `storage`, `activeTab`, and `host_permissions: ["https://api.github.com/*"]`.
- We never attempt to bypass platform CAPTCHAs or Cloudflare challenges.

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [ARCHITECTURE.md](file:///d:/DSA-AutoSync/ARCHITECTURE.md) | Detailed system architecture, adapter contract, platform feasibility matrix, auth/security model, and risk register |
| [PROJECT_PLAN.md](file:///d:/DSA-AutoSync/PROJECT_PLAN.md) | Project goals, scope breakdown, phased roadmap, exit criteria, and testing strategy |
| [PROJECT_STATUS.md](file:///d:/DSA-AutoSync/PROJECT_STATUS.md) | Current checkpoint, verified builds/tests, incomplete features, and exact next step |
| [README.md](file:///d:/DSA-AutoSync/README.md) | Project overview, current features, and setup instructions (this file) |

## Repository Structure

```text
DSA-AutoSync/
├── public/
│   ├── manifest.json            # MV3 manifest (storage, activeTab, api.github.com)
│   └── icons/                   # 16, 32, 48, 128 px PNG icons
├── src/
│   ├── adapters/                # base/, leetcode/, codeforces/, geeksforgeeks/
│   ├── background/              # Service worker & typed message router
│   ├── components/              # Shared dark-theme UI primitives
│   ├── config/                  # Constants & canonical language mapping
│   ├── content/                 # Content script entry point (adapter registry runner)
│   ├── github/                  # Auth store, REST client, repo/file services, syncEngine
│   ├── messaging/               # Typed messaging client & runtime validation
│   ├── options/                 # Settings & Runtime Logs page
│   ├── popup/                   # Popup status & Manual Sync UI
│   ├── storage/                 # chrome.storage.local wrappers
│   ├── styles/                  # Tailwind CSS entry
│   ├── sync/                    # Platform-independent SubmissionSyncPort contract
│   ├── types/                   # Shared TypeScript interfaces
│   └── utils/                   # Error normalization, redacting logger, URL detector
├── tests/                       # 10 Vitest unit test suites (65 tests)
├── ARCHITECTURE.md
├── PROJECT_PLAN.md
├── PROJECT_STATUS.md
└── README.md
```
