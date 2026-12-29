# DSA Sync — Project Architecture & Technical Design

> **Status:** Approved — Documentation Phase Complete (No application code written yet)
> **Target:** Chrome Extension (Manifest V3)
> **Stack:** React · TypeScript · Vite · Tailwind CSS · Chrome Extension APIs · GitHub REST API

---

## 1. Scope

### In Scope
- Automatic detection of **Accepted** submissions on:
  1. **LeetCode** (`leetcode.com`)
  2. **Codeforces** (`codeforces.com`)
  3. **GeeksforGeeks** (`www.geeksforgeeks.org/problems/*`)
- Exact submitted source code capture (no DOM virtualization truncation)
- Programming language & file extension detection
- Problem metadata & topic tag extraction
- Deterministic topic-based folder organization
- GitHub authentication (Fine-Grained PAT and optional OAuth Device Flow — zero backend, zero hardcoded secrets)
- Independent GitHub synchronization engine (GitHub REST API)
- Automatic `README.md` and `metadata.json` generation per problem
- Duplicate detection (content hash + submission ID + platform/problem state)
- Manual sync trigger & retry queue for failed/offline syncs
- Sync history stored locally
- Popup UI, full Settings page, Chrome notifications, and structured error handling

### Out of Scope
- AI problem analysis or AI-generated approaches
- DSA analytics dashboards
- Separate web application or backend server (no Supabase, no proxy server)
- Additional coding platforms beyond LeetCode, Codeforces, and GeeksforGeeks

---

## 2. High-Level Architecture

DSA Sync follows a strict **three-layer separation** aligned with Chrome Extension Manifest V3 security boundaries:

1. **Platform Adapters (Page Context + Isolated Content Script)**
   - Each platform has an isolated adapter implementing a shared `PlatformAdapter` interface.
   - Where page-level network observation is required (LeetCode, GeeksforGeeks), a minimal MV3 `world: "MAIN"` bridge script passively observes matching `fetch`/`XMLHttpRequest` calls and sends structured payloads to the isolated-world content script via `window.postMessage` (validated by `event.source === window` and typed schema).
   - Adapters **never** access GitHub tokens or call the GitHub API directly.
   - Output is always a validated `NormalizedSubmission` object sent to the background service worker via `chrome.runtime.sendMessage`.

2. **Background Service Worker (Orchestrator & Sync Engine)**
   - Sole owner of credentials (`chrome.storage.local`), GitHub REST API calls, deduplication, retry queue, folder path resolution, doc generation, sync history, and notifications.
   - Platform-agnostic: the `GitHubSyncEngine` only accepts `NormalizedSubmission` objects and `SyncSettings`.
   - Designed for MV3 ephemeral worker lifecycle: all durable state (queue, history, dedup index, auth session, settings) lives in `chrome.storage.local`, and periodic background work (Codeforces polling, queue retries) uses `chrome.alarms`.

3. **Extension UI (React + Tailwind)**
   - **Popup UI (`src/popup/`)**: Lightweight status view, active platform detection indicator, last sync result, quick manual sync trigger, recent history preview, link to Settings.
   - **Settings Page (`src/options/`)**: GitHub authentication setup, target repo/branch selection, folder organization rules, per-platform enable/disable toggles, Codeforces handle config, full sync history viewer, error log viewer, manual retry/clear actions.

```mermaid
flowchart LR
    subgraph Pages["Browser Tabs (Platform Context)"]
        LC["LeetCode Adapter\n(MAIN bridge + Content Script)"]
        CF["Codeforces Adapter\n(Content Script + API Poller)"]
        GFG["GeeksforGeeks Adapter\n(MAIN bridge + Content Script)"]
    end

    subgraph SW["Background Service Worker (MV3)"]
        MSG["Message Router\n& Schema Validator"]
        NORM["Topic Normalizer\n& Path Builder"]
        DEDUP["Duplicate Detector\n(ID + SHA-256 hash)"]
        GEN["Doc Generators\n(README.md + metadata.json)"]
        QUEUE["Sync Queue\n& Retry Manager"]
        GH["GitHub Sync Engine\n(REST API Client)"]
        STORE[("chrome.storage.local\nSettings / Token / History / Queue")]
        NOTIF["Chrome Notifications"]
    end

    subgraph UI["Extension UI (React + Tailwind)"]
        POPUP["Popup UI"]
        OPT["Settings & History Page"]
    end

    GHAPI["GitHub REST API\napi.github.com"]

    LC -->|"NormalizedSubmission"| MSG
    CF -->|"NormalizedSubmission"| MSG
    GFG -->|"NormalizedSubmission"| MSG
    MSG --> NORM --> DEDUP --> GEN --> QUEUE --> GH
    GH <--> GHAPI
    GH <--> STORE
    QUEUE <--> STORE
    GH --> NOTIF
    POPUP <-->|"chrome.runtime messages"| MSG
    OPT <-->|"chrome.runtime messages"| MSG
    STORE -.->|"status updates"| POPUP
    STORE -.->|"history / settings"| OPT
```

### Key Architectural Principles
- **Privilege Isolation:** GitHub tokens are stored only in `chrome.storage.local` (never `chrome.storage.sync`, never `localStorage`, never exposed to content scripts or `MAIN`-world scripts).
- **Platform Independence:** Adding or modifying a platform adapter requires zero changes to `GitHubSyncEngine`, `generators`, or `storage`.
- **Single-Submission Atomicity (Git Data API vs Contents API):**
  - Default MVP approach: GitHub Contents API (`PUT /repos/{owner}/{repo}/contents/{path}`) for updating individual files with `sha` checks.
  - Preferred upgrade for atomic multi-file commits (`solution.<ext>`, `README.md`, `metadata.json` in **one single commit** instead of 3 separate commits): GitHub Git Data API (create blobs → create tree → create commit → update branch ref). Using Git Data API keeps repo history clean and prevents partial uploads if the 2nd or 3rd file fails! Note: the repo must already have at least one initial commit (handled gracefully with an automatic bootstrap check).
- **UTF-8 Safe Base64 Encoding:** Source code frequently contains Unicode characters (comments, symbols); we must encode via `TextEncoder` + byte-to-base64 rather than naive `btoa(string)`.
- **MV3 Lifecycle Resilience:** No reliance on long-lived in-memory globals or `setInterval` surviving service worker sleep. State is persisted before acknowledging async work.

---

## 3. Planned Folder Structure

```text
DSA-AutoSync/
├── ARCHITECTURE.md                  # This document
├── PROJECT_STATUS.md                # Incremental phase & verification tracker
├── package.json
├── tsconfig.json
├── vite.config.ts                   # Multi-entry MV3 build config (with @crxjs/vite-plugin or Rollup entries)
├── tailwind.config.ts
├── postcss.config.js
├── public/
│   ├── icons/                       # Extension icons (16, 32, 48, 128 px)
│   └── manifest.json                # Or generated from manifest.config.ts
├── src/
│   ├── types/
│   │   ├── submission.ts            # PlatformId, NormalizedSubmission, CodeProvenance, Verdict
│   │   ├── adapter.ts               # PlatformAdapter interface & lifecycle hooks
│   │   ├── github.ts                # GitHub auth, repo, commit, and API error types
│   │   ├── sync.ts                  # SyncJob, SyncHistoryEntry, SyncStatus, DedupKey
│   │   ├── settings.ts              # UserSettings, FolderStrategy, PlatformConfig
│   │   └── messages.ts              # Typed runtime message union (CS/UI <-> SW)
│   ├── config/
│   │   ├── constants.ts             # Defaults, API base URLs, timeouts, alarm names
│   │   ├── languages.ts             # Platform language name -> canonical key + extension + highlight fence
│   │   └── topics.ts                # Canonical topic taxonomy & platform tag alias map
│   ├── adapters/
│   │   ├── base/
│   │   │   ├── adapterRegistry.ts   # Registers and resolves adapters by URL/platform
│   │   │   └── messageBridge.ts     # Validated MAIN <-> ISOLATED postMessage helpers
│   │   ├── leetcode/
│   │   │   ├── mainBridge.ts        # world: "MAIN" passive fetch observer (submit + check)
│   │   │   ├── contentScript.ts     # Isolated world: receives events, triggers GraphQL fetch, sends normalized obj
│   │   │   ├── api.ts               # LeetCode GraphQL queries (submissionDetails, questionData)
│   │   │   ├── parser.ts            # Maps raw GraphQL + check responses -> NormalizedSubmission
│   │   │   └── index.ts             # LeetCodeAdapter implementation
│   │   ├── codeforces/
│   │   │   ├── contentScript.ts     # Detects handle, buffers submit form code, scrapes open submission pages
│   │   │   ├── api.ts               # Official user.status API client (rate-limit aware)
│   │   │   ├── parser.ts            # Maps user.status + HTML <pre id="program-source-text"> -> NormalizedSubmission
│   │   │   ├── poller.ts            # Service-worker alarm/burst polling coordinator
│   │   │   └── index.ts             # CodeforcesAdapter implementation
│   │   └── geeksforgeeks/
│   │       ├── mainBridge.ts        # world: "MAIN" passive fetch/XHR observer (submit + result)
│   │       ├── contentScript.ts     # Isolated world: coordinates submit capture + metadata extraction
│   │       ├── api.ts               # Verified GFG practiceapi metadata helpers
│   │       ├── parser.ts            # Maps GFG result/metadata -> NormalizedSubmission
│   │       └── index.ts             # GeeksforGeeksAdapter implementation
│   ├── core/
│   │   ├── topicOrganizer.ts        # Canonical topic selection & folder/file path builder
│   │   ├── slugifier.ts             # Safe cross-OS GitHub path & filename sanitizer
│   │   ├── dedup.ts                 # Submission ID & SHA-256 content-hash duplicate detection
│   │   ├── hash.ts                  # Web Crypto SHA-256 utility
│   │   └── generators/
│   │       ├── readmeGenerator.ts   # Generates per-problem README.md (and optional root index later)
│   │       └── metadataGenerator.ts # Generates deterministic metadata.json
│   ├── github/
│   │   ├── auth.ts                  # PAT validator + optional GitHub OAuth Device Flow client
│   │   ├── client.ts                # Low-level GitHub REST fetch wrapper (rate limits, typed errors)
│   │   ├── syncEngine.ts            # Platform-agnostic multi-file commit engine (Git Data API + fallback)
│   │   └── repoService.ts           # Verify repo/branch, check empty repo, list user repos
│   ├── storage/
│   │   ├── storageClient.ts         # Typed wrapper over chrome.storage.local
│   │   ├── settingsStore.ts
│   │   ├── authStore.ts             # Token storage (SW-only read boundary by convention)
│   │   ├── historyStore.ts          # Bounded sync history & error log store
│   │   └── queueStore.ts            # Persistent pending/failed sync queue
│   ├── background/
│   │   ├── index.ts                 # Service worker entry (listeners, alarms, install hooks)
│   │   ├── messageHandler.ts        # Routes typed messages from adapters & UI
│   │   ├── syncCoordinator.ts       # Dedup -> generate -> enqueue -> commit -> notify
│   │   └── notifier.ts              # Chrome notifications wrapper (respects user toggle)
│   ├── popup/
│   │   ├── index.html
│   │   ├── main.tsx
│   │   └── Popup.tsx                # Compact status, manual sync, recent syncs
│   ├── options/
│   │   ├── index.html
│   │   ├── main.tsx
│   │   ├── OptionsApp.tsx           # Tabbed settings shell
│   │   └── components/
│   │       ├── AuthSection.tsx
│   │       ├── RepoSection.tsx
│   │       ├── OrganizationSection.tsx
│   │       ├── PlatformsSection.tsx
│   │       └── HistorySection.tsx
│   ├── components/                  # Shared UI primitives (Button, Badge, Card, Alert)
│   └── styles/
│       └── globals.css              # Tailwind CSS entry
└── tests/                           # Vitest unit tests (core, parsers, generators, path builder, dedup)
```

---

## 4. Shared Adapter Contract & Normalized Data Model

Every platform adapter produces the exact same `NormalizedSubmission` structure before anything enters the sync pipeline:

```ts
export type PlatformId = 'leetcode' | 'codeforces' | 'geeksforgeeks';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'unknown';

export type CodeProvenance =
  | 'server_submission_api'    // Highest trust: fetched from platform server record
  | 'server_submission_page'   // High trust: parsed from submission view HTML
  | 'intercepted_submit_body'  // High trust: exact POST body sent to judge
  | 'submit_form_snapshot';    // Fallback: captured from editor/form at submit click

export interface NormalizedSubmission {
  platform: PlatformId;
  submissionId: string;
  problemId: string;               // LC: frontendId, CF: `${contestId}${index}`, GFG: numeric id or slug
  problemSlug: string;             // URL-safe identifier
  title: string;
  url: string;
  difficulty: Difficulty;
  rating?: number;                 // Primarily Codeforces problem rating (e.g., 1200)
  rawTopics: string[];             // Original tags from platform
  canonicalTopic: string;          // Mapped single primary folder topic
  languageRaw: string;             // e.g., "GNU C++20", "python3"
  language: string;                // Canonical key: "cpp", "python", "java", etc.
  fileExtension: string;           // e.g., "cpp", "py", "java"
  sourceCode: string;              // Exact UTF-8 source text
  codeHash: string;                // SHA-256 of normalized sourceCode
  codeProvenance: CodeProvenance;
  verdict: 'accepted';
  submittedAt: string;             // ISO 8601 UTC timestamp
  metrics?: {
    runtimeDisplay?: string;       // e.g., "12 ms" or "62 ms"
    runtimePercentile?: number;
    memoryDisplay?: string;        // e.g., "42.3 MB" or "1200 KB"
    memoryPercentile?: number;
  };
  problemStatement?: {
    format: 'html' | 'markdown' | 'text';
    content: string;
  };
}
```

### Platform Adapter Interface
```ts
export interface PlatformAdapter {
  readonly id: PlatformId;
  matchesUrl(url: string): boolean;
  start(): void;
  stop(): void;
  manualSyncCurrentContext(): Promise<NormalizedSubmission | null>;
}
```

### Folder Organization Strategy
Default layout (configurable in Settings: Topic-first vs Platform-first):

```text
<repo-root>/
├── Arrays/
│   ├── leetcode-0001-two-sum/
│   │   ├── solution.cpp
│   │   ├── README.md
│   │   └── metadata.json
│   └── geeksforgeeks-kadanes-algorithm/
│       ├── solution.java
│       ├── README.md
│       └── metadata.json
├── Dynamic-Programming/
│   └── codeforces-1899C-yarik-and-array/
│       ├── solution.cpp
│       ├── README.md
│       └── metadata.json
└── Uncategorized/                 # Used only when platform returns zero tags
```

Multi-tag handling:
- Every submission stores **all** `rawTopics` in `metadata.json` and `README.md`.
- The folder uses **one deterministic `canonicalTopic`** chosen via a documented mapping table (`src/config/topics.ts`) — using priority ordering or first recognized core DSA tag so the same problem never jumps folders across languages/re-submissions.
- Multi-language support: if the user later solves the same problem in a different language (e.g., `python` after `cpp`), the engine can either store `solution.py` alongside `solution.cpp` inside the same problem folder (default!) without overwriting the previous language.

---

## 5. Platform Integrations & Technical Feasibility Analysis

### Feasibility Matrix

| Capability | LeetCode (`leetcode.com`) | Codeforces (`codeforces.com`) | GeeksforGeeks (`www.geeksforgeeks.org`) |
| :--- | :--- | :--- | :--- |
| **Accepted Detection** | **High** — `MAIN`-world observer on `/problems/{slug}/submit/` + `/submissions/detail/{id}/check/` (`state: "SUCCESS"`, `status_msg: "Accepted"`, `status_code: 10`) | **High** — Official REST API `user.status` (`verdict: "OK"`) + submit-event trigger for fast polling | **Medium-High** — `MAIN`-world observer on `practiceapi.geeksforgeeks.org` submit/result polling endpoints (exact JSON fields must be live-verified during Phase 4) |
| **Exact Source Code Retrieval** | **High** — GraphQL `submissionDetails(submissionId)` returns exact server-stored `code` + backup from intercepted submit POST body | **Medium** — Official API does **not** return source code. Requires fetching `/contest/{cid}/submission/{sid}` (or `/gym/...`) HTML & parsing `<pre id="program-source-text">`; Cloudflare WAF can challenge automated fetches | **Medium** — Intercepting outgoing submit POST body captures exact submitted text reliably; checking whether a result/history API returns stored code will be live-verified in Phase 4 |
| **Metadata & Topics** | **High** — GraphQL `question(titleSlug)` returns `questionFrontendId`, `title`, `difficulty`, `content`, `topicTags` | **High** — `user.status` returns `problem.contestId`, `index`, `name`, `rating`, `tags[]`, `programmingLanguage`, runtime, memory | **Medium** — Problem metadata API / Next.js `__NEXT_DATA__` provides title, difficulty, `topic_tags` (structure can change on redesigns) |
| **Platform Auth Mechanism** | Active browser session cookies (`LEETCODE_SESSION`, `csrftoken`) sent automatically by browser context | Active browser session cookies for private/contest submission pages & handle detection; public `user.status` needs no auth | Active browser session cookies sent automatically on same-origin / permitted requests |
| **Fragility / Churn Risk** | **Low-Medium** (stable unofficial GraphQL schema) | **Medium** (API is official & stable; HTML submission page is gated by Cloudflare) | **High** (no public API; frontend & `practiceapi` endpoints change periodically) |

### Platform 1 — LeetCode (`leetcode.com`)
1. **Detection:**
   - MV3 `MAIN`-world script wraps `window.fetch` passively (preserving original arguments, return value, and error behavior).
   - Watches `POST /problems/{slug}/submit/`: captures `typed_code`, `lang`, and response `submission_id` in an in-memory map keyed by `submission_id`.
   - Watches `GET /submissions/detail/{id}/check/`: when `state === "SUCCESS"` and (`status_code === 10` || `status_msg === "Accepted"`), posts event to isolated content script.
2. **Source Code & Metadata:**
   - Isolated content script (or service worker via `credentials: "include"`) sends two GraphQL POST requests to `https://leetcode.com/graphql/`:
     - `submissionDetails($submissionId: Int!)` → exact server-stored `code`, `runtime`, `memory`, `runtimePercentile`, `memoryPercentile`, `lang`.
     - `questionData($titleSlug: String!)` → `questionFrontendId`, `title`, `difficulty`, `content`, `topicTags`.
   - Fallback: if `submissionDetails` fails transiently, use the exact `typed_code` captured from the intercepted `/submit/` POST body (marked `codeProvenance: "intercepted_submit_body"`). Never scrape virtualized Monaco DOM.
3. **Edge Cases:**
   - Submitting from the problem page vs viewing an older accepted submission in the Submissions tab (support manual sync on `/submissions/detail/{id}/`!).
   - LeetCode `Run Code` (`/interpret_solution/`) must be **ignored** — only `/submit/` triggers sync.
   - `leetcode.cn` uses a separate domain and schema (documented as out-of-scope for v1).

### Platform 2 — Codeforces (`codeforces.com`)
1. **Detection:**
   - Official REST API: `https://codeforces.com/api/user.status?handle={handle}&from=1&count=15` (returns `verdict === "OK"`, problem metadata, tags, rating, language, time/memory).
   - Handle detection: auto-read logged-in handle from header link (`a[href^="/profile/"]`) when visiting Codeforces, with manual override in Settings.
   - Triggering strategy:
     - When a user clicks Submit on `/submit`, `/contest/{id}/submit`, `/gym/{id}/submit`, or a problem page quick-submit, content script records a pending submission marker (and snapshots the exact submitted code/file text into `chrome.storage.session` as Cloudflare fallback!).
     - Service worker performs conservative burst polling of `user.status` (e.g., every 4–5s for ~90s after a submit event, respecting Codeforces' rate limit of max 5 req/s — we stay ≤ 0.25 req/s), plus an optional low-frequency `chrome.alarms` background check when configured.
2. **Exact Source Code Retrieval (Key Feasibility Constraint):**
   - Because Codeforces' official API omits source code, we use a **3-tier retrieval strategy**:
     1. **Tier 1 (Server Page Parse):** Fetch `https://codeforces.com/contest/{contestId}/submission/{submissionId}` (or `/gym/{contestId}/submission/{submissionId}` for gym problems, with `/problemset/submission/{contestId}/{submissionId}` fallback) from a **live Codeforces tab context** (content script `fetch` with `credentials: "include"`) so Chrome attaches session + Cloudflare clearance cookies. Parse `<pre id="program-source-text">` via `DOMParser` and read `.textContent`.
     2. **Tier 2 (Pending Submit Snapshot Correlation):** If Tier 1 returns a Cloudflare challenge (403/503 / non-submission HTML), correlate the confirmed `OK` submission from `user.status` with the buffered exact code captured from the submit form (`textarea[name="source"]`, Ace editor value, or uploaded `sourceFile` text) matching `(contestId, problemIndex)` within a short time window. Mark `codeProvenance: "submit_form_snapshot"`.
     3. **Tier 3 (Explicit User Action):** If neither Tier 1 nor Tier 2 has code (e.g., submitted from another device or Cloudflare blocked background fetch), store the item in the queue with status `needs_source_fetch` and show a clear notification telling the user to open the submission page (or click **Sync This Submission** on the submission page). We **never** attempt to bypass CAPTCHAs or Cloudflare challenges.
3. **Edge Cases:**
   - **Active contest visibility:** During live contests, Codeforces may hide other users' code, but the authenticated user can view their own submission at `/contest/{id}/submission/{subId}`.
   - **File uploads:** Submitting a file via `<input type="file" name="sourceFile">` requires reading the `File` via `.text()` during submit snapshot if used as Tier 2 fallback.
   - **Problem statements:** Not cleanly provided by the official API; `README.md` for Codeforces links directly to the problem URL and records contest, index, rating, tags, and execution metrics without fragile full-statement scraping.
   - **Custom/Gym problems:** Gym submissions use `/gym/{contestId}/...` URLs and sometimes omit `rating` or `tags`.

### Platform 3 — GeeksforGeeks (`www.geeksforgeeks.org`)
1. **Detection:**
   - MV3 `MAIN`-world observer monitors `fetch` and `XMLHttpRequest` calls targeting `practiceapi.geeksforgeeks.org` (and any same-origin submission endpoints — exact URL patterns and JSON fields **must be empirically verified via browser DevTools during Phase 4** before finalizing parser code).
   - Known endpoint family from GFG Practice: submission result polling under `/submission/submit/result/` returning success indicators (historically `status: "SUCCESS"` and `view_mode: "correct"`).
   - Explicitly distinguish **Compile & Run** (sample test cases) from **Submit** (full evaluation) so test runs never trigger GitHub syncs.
2. **Exact Source Code Retrieval:**
   - Primary: Intercept the outgoing **Submit** request payload (`POST` body) in `MAIN`-world bridge to capture the exact submitted code string and language ID.
   - Secondary (verify in Phase 4): If GFG's submission-result or user-submissions endpoint returns server-stored code, prefer server-returned code (`server_submission_api`).
   - Fallback: Capture editor value on Submit button click (Ace / CodeMirror / Monaco detection) rather than post-verdict DOM reading.
3. **Metadata & Topic Tags:**
   - Extract from problem page metadata API (`practiceapi.geeksforgeeks.org/api/latest/problems/{slug}/` or `__NEXT_DATA__` script JSON — exact schema to be verified live during Phase 4).
   - Fields: `problem_id`, `problem_name`, `slug`, `difficulty` (`School`/`Basic`/`Easy` → `easy`, `Medium` → `medium`, `Hard` → `hard`), `topic_tags`, `problem_question` (HTML).
4. **Edge Cases:**
   - Legacy URL redirects (`practice.geeksforgeeks.org/problems/*` → `www.geeksforgeeks.org/problems/*`).
   - Multi-step evaluation / repeated polling responses for the same submission must be deduplicated cleanly.

---

## 6. Authentication & Security Requirements

### GitHub Authentication (Zero Backend)
We support **two secure, non-hardcoded methods** (Phase 2 starts with Fine-Grained PAT; OAuth Device Flow can be added as an enhancement in the same phase or a polish phase):

| Method | Setup Burden | Secret Handling | Recommended Permissions |
| :--- | :--- | :--- | :--- |
| **1. Fine-Grained PAT (Primary / MVP)** | Zero app registration — user creates token on GitHub & pastes in Settings | Stored only in `chrome.storage.local`; never hardcoded, never logged, masked in UI | Single selected repo only: `Contents: Read and write`, `Metadata: Read-only` (auto) |
| **2. GitHub OAuth Device Flow (Optional Upgrade)** | Requires registering a public GitHub OAuth App with Device Flow enabled | Per GitHub Docs, Device Flow requires **no `client_secret`** (only public `client_id`) — safe for public MV3 extensions! Uses `host_permissions` in SW to bypass CORS on `github.com/login/*` | `repo` (note: classic OAuth scope is broader than Fine-Grained PAT; for minimal scope, Fine-Grained PAT is strictly narrower) |

**MV3 Device Flow Note:** Service workers can be suspended during polling loops. If implemented, Device Flow polling must persist `{ device_code, interval, expires_at }` in `chrome.storage.local` and resume cleanly when the popup/settings page is open or via `chrome.alarms` (minimum alarm period in Chrome is 30s).

### Extension Security Rules
- **Manifest Permissions (Least Privilege):**
  - `permissions`: `storage`, `notifications`, `alarms` (no `tabs` broad access, no `history`, no `cookies` dump unless strictly needed — browser sends cookies automatically on `credentials: "include"` requests).
  - `host_permissions`:
    - `https://api.github.com/*`
    - `https://github.com/login/device/code` & `https://github.com/login/oauth/access_token` (only if Device Flow is enabled)
    - `https://leetcode.com/*`
    - `https://codeforces.com/*`
    - `https://www.geeksforgeeks.org/*`
    - `https://practiceapi.geeksforgeeks.org/*`
- **Strict Token Boundary:** GitHub token is read only inside `src/background/` and `src/github/`. Content scripts and `MAIN`-world bridges never receive it.
- **No `chrome.storage.sync` for Secrets:** Tokens live strictly in `chrome.storage.local` so they are never synced to Google servers.
- **Safe `postMessage` Bridge:** Validate `event.source === window`, explicit channel tag (`__DSA_SYNC_BRIDGE__`), and payload type checks before accepting messages from `MAIN` world.
- **No Token Logging:** Redact Authorization headers and tokens from error objects and console logs.
- **Zero Eval / Remote Code:** Strict MV3 CSP; no inline scripts, no dynamic code execution.
- **Duplicate Check Before Secret Error / Network Waste:** Validate token scope & repo access once on setup and handle HTTP `401` (expired/revoked), `403` (permission/rate limit), `404` (repo/branch missing), `409`/`422` (SHA conflict / empty repo) with clear user-facing errors.

---

## 7. Technical Risks & Mitigations

| Risk | Severity | Platform / Area | Mitigation |
| :--- | :---: | :--- | :--- |
| **Cloudflare challenge blocks Codeforces HTML source fetch** | High | Codeforces | Run Tier 1 fetch inside live Codeforces tab context; fall back to Tier 2 submit-form snapshot; fall back to Tier 3 explicit notification + manual sync on open submission page. Never attempt CAPTCHA/WAF bypass. |
| **GFG changes internal `practiceapi` endpoints or JSON schema** | High | GeeksforGeeks | Isolate all URL patterns & payload selectors in `adapters/geeksforgeeks/`; live-verify endpoints before coding Phase 4; emit clear diagnostic errors if schema drifts. |
| **MV3 service worker sleeps mid-operation** | High | Architecture | Persist sync queue, dedup index, and poll cursors in `chrome.storage.local`; use `chrome.alarms` for retries/polling; make every sync job idempotent. |
| **Capturing "Run Code" instead of real "Submit"** | Medium | LC / GFG | Match only final submit/result endpoints (never `/interpret_solution/` or GFG compile/run actions) and verify final accepted status flags. |
| **Truncated source code from virtualized editors** | Medium | LC / GFG | Prefer server-returned submission API code; second choice is intercepted outgoing `POST` body. Never read rendered Monaco/Ace DOM lines. |
| **Partial multi-file commits or SHA conflicts on GitHub** | Medium | GitHub Engine | Use Git Data API (single atomic commit for code + `README.md` + `metadata.json`); retry once on `409`/`422` fast-forward conflict by re-reading branch HEAD ref. |
| **Empty GitHub repository has no HEAD commit** | Medium | GitHub Engine | Detect empty repo (409 on Git Data API / empty branch list) and bootstrap initial commit with root `README.md` via Contents API before committing via Git Data API. |
| **Unicode corruption in `btoa()`** | Medium | GitHub Engine | Encode UTF-8 bytes via `TextEncoder` before base64 conversion (covered by unit test). |
| **Duplicate uploads from repeated polling or re-opening submission pages** | Medium | Core | Deduplicate by `(platform, submissionId)` first, then by `(platform, problemId, language, codeHash)`. Re-submissions with *different* code update the solution file (configurable) or skip identical code. |
| **LeetCode/Codeforces/GFG rate limits** | Low-Medium | All | Conservative polling intervals (≤ 0.25 req/s for CF); exponential backoff with jitter on HTTP 429/5xx; respect GitHub `X-RateLimit-Reset`. |
| **Cross-platform filename / path issues (Windows/Git)** | Low | Core | Strict slugifier stripping reserved characters (`<>:"/\|?*`), trailing dots/spaces, and enforcing consistent casing. |

---

## 8. Incremental Development Phases

Each phase produces a **buildable, testable increment** and updates `PROJECT_STATUS.md`. No phase starts until the previous phase passes its verification gate.

### Phase 0 — Architecture & Feasibility (Current)
- Define architecture, folder structure, adapter contract, feasibility matrix, auth strategy, risks, and phases.
- Create `ARCHITECTURE.md` and `PROJECT_STATUS.md`.
- **Gate:** User reviews and approves architecture.

### Phase 1 — Project Scaffold & MV3 Shell
- Initialize Vite + React + TypeScript + Tailwind CSS + Vitest + Manifest V3 build.
- Define shared TypeScript types (`src/types/*`), config (`constants.ts`, `languages.ts`, `topics.ts`), and `src/storage/*`.
- Implement minimal service worker entry, empty Popup UI, and empty Settings shell.
- **Gate:** `npm run build` succeeds, extension loads unpacked in `chrome://extensions/` with zero manifest or console errors, unit test runner passes.

### Phase 2 — Core Engine & GitHub Sync Pipeline (Platform-Independent)
- Implement `topicOrganizer`, `slugifier`, `hash`, `dedup`, `readmeGenerator`, `metadataGenerator`.
- Implement `github/auth.ts` (Fine-Grained PAT validation + repo check), `github/client.ts` (typed REST wrapper, rate limits, UTF-8 safe base64), `github/repoService.ts`, and `github/syncEngine.ts` (atomic Git Data API commits + empty-repo handling).
- Implement `syncCoordinator`, persistent `queueStore`, `historyStore`, retry logic, and Chrome notifications.
- Write Vitest unit tests covering slugifier, UTF-8 base64, dedup, topic mapping, README/metadata generation, and mocked GitHub API error handling.
- Test against a **real** GitHub test repository using a user-provided Fine-Grained PAT (via Settings UI, never committed).
- **Gate:** Unit tests pass + a real manual test trigger from a debug harness pushes `solution.cpp`, `README.md`, and `metadata.json` cleanly in one commit to a real GitHub repo; duplicate test skips re-upload.

### Phase 3 — LeetCode Adapter
- Build `mainBridge.ts` (`world: "MAIN"`), `api.ts` (GraphQL `submissionDetails` & `questionData`), `parser.ts`, `contentScript.ts`, and `index.ts`.
- Ignore `Run Code` (`/interpret_solution/`); detect `Accepted` submissions only.
- Support manual sync when viewing `/submissions/detail/{id}/`.
- **Gate:** Verified live on a real LeetCode submission: exact code, language, difficulty, topic tags, runtime/memory, `README.md`, and `metadata.json` synced to GitHub; duplicate re-check skipped; Run Code ignored.

### Phase 4 — Codeforces Adapter
- Build `api.ts` (`user.status`), `contentScript.ts` (handle auto-detect, submit form/file snapshot buffer, live-tab submission page parser), `poller.ts` (burst + alarm polling), and `parser.ts`.
- Handle `/contest/`, `/gym/`, and `/problemset/` URL formats and all 3 source-retrieval tiers.
- **Gate:** Verified live on a real Codeforces Accepted submission (plus unit tests for HTML `<pre id="program-source-text">` parsing including HTML entities like `&lt;`, `&gt;`, `&amp;`, and Cloudflare fallback detection).

### Phase 5 — GeeksforGeeks Adapter
- **First step:** Live-inspect current GFG `practiceapi` submit/result/metadata network requests in Chrome DevTools to confirm exact endpoint paths and JSON shapes.
- Build `mainBridge.ts` (`fetch` + `XHR` passive observer), `api.ts`, `parser.ts`, `contentScript.ts`, and `index.ts`.
- Ignore Compile & Run; capture exact submitted source code from submit payload (or verified server endpoint).
- **Gate:** Verified live on a real GeeksforGeeks Accepted submission: exact code, language, difficulty, topic tags, `README.md`, and `metadata.json` synced cleanly.

### Phase 6 — Full Popup UI, Settings Page & UX Polish
- Build complete Settings page: Auth (PAT + optional GitHub OAuth Device Flow if desired), Repo/Branch picker, Folder organization mode, Platform toggles + Codeforces handle, Sync History table with filters/links, Error Log & Retry controls.
- Build complete Popup UI: active tab platform status, last sync status, quick manual sync, queue indicator, recent history list.
- Wire Chrome notification preferences and clean empty/error/loading states.
- **Gate:** Full interactive verification across Popup + Settings + error states (invalid PAT, missing repo, offline queue + recovery).

### Phase 7 — End-to-End Hardening & Release Readiness
- Regression test all 3 platforms with real submissions (different languages, Unicode comments, re-submissions, duplicate checks, offline retry).
- Verify permissions audit, confirm zero hardcoded secrets, zero fake/stub code left behind, and clean production build.
- Add concise user setup instructions (`README.md` at repo root) and finalize `PROJECT_STATUS.md`.
