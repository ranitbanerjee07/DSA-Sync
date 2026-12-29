# DSA Sync — Project Plan

> **Status:** Architecture Approved — Ready to Begin Phase 1
> **Last Updated:** 2026-12-29

---

## 1. Project Goals

1. **Zero-Friction Archival:** Automatically capture every **Accepted** DSA solution solved on LeetCode, Codeforces, or GeeksforGeeks and commit it to a user-owned GitHub repository.
2. **Source Integrity:** Preserve the **exact submitted source code** (never truncated by virtualized browser editors like Monaco or Ace) along with provenance metadata indicating how the code was retrieved.
3. **Structured Knowledge Base:** Organize every solution consistently into canonical DSA topic folders with clean `README.md` documentation and machine-readable `metadata.json`.
4. **Real Production Engineering:** Build a maintainable Manifest V3 extension with strict security boundaries, platform independence, persistent retries, duplicate prevention, and verified real-world tests — no fake data, no hardcoded tokens, and no unverified claims.

---

## 2. Scope & Feature Breakdown

### In-Scope Features
| Category | Feature | Target Phase |
| :--- | :--- | :---: |
| **Detection** | Multi-platform problem detection (LeetCode, Codeforces, GeeksforGeeks) | Phases 3–5 |
| **Detection** | Accepted submission detection (ignoring Run Code / Compile & Run) | Phases 3–5 |
| **Extraction** | Exact submitted source code extraction with provenance tracking | Phases 3–5 |
| **Extraction** | Programming language & file extension normalization | Phases 1, 3–5 |
| **Extraction** | Problem metadata & topic tag extraction | Phases 3–5 |
| **Organization** | Deterministic topic-based folder organization (plus optional platform-first mode) | Phase 2 |
| **Documentation** | Automatic `README.md` generation per problem | Phase 2 |
| **Documentation** | Automatic `metadata.json` generation per problem | Phase 2 |
| **GitHub** | Secure GitHub authentication (Fine-Grained PAT; optional OAuth Device Flow) | Phase 2 / Phase 6 |
| **GitHub** | Automatic GitHub synchronization via REST / Git Data API (atomic commits) | Phase 2 |
| **Reliability** | Duplicate detection (submission ID + SHA-256 content hash) | Phase 2 |
| **Reliability** | Manual sync trigger & persistent offline/failure retry queue | Phases 2, 6 |
| **Observability** | Sync history & structured error logs stored locally | Phases 2, 6 |
| **UI & UX** | Popup UI, Settings page, Chrome notifications, and actionable error handling | Phase 6 |

### Out of Scope
- AI problem analysis or AI-generated approaches
- DSA analytics dashboards
- Separate web application or backend server (e.g., Supabase, proxy server)
- Additional coding platforms beyond LeetCode, Codeforces, and GeeksforGeeks

---

## 3. Platform Integration Roadmap

Each platform is built as an isolated adapter implementing `PlatformAdapter` and emitting `NormalizedSubmission`:

1. **LeetCode (`leetcode.com`) — Built First (Phase 3)**
   - Lowest API churn; cleanest end-to-end validation of the MV3 `MAIN`-world bridge + GraphQL pipeline.
   - Primary code source: GraphQL `submissionDetails`. Backup: intercepted `/submit/` POST payload.
2. **Codeforces (`codeforces.com`) — Built Second (Phase 4)**
   - Official `user.status` API for reliable verdicts, ratings, and tags.
   - 3-tier source retrieval to handle Cloudflare challenges gracefully without bypassing security gates.
3. **GeeksforGeeks (`www.geeksforgeeks.org`) — Built Third (Phase 5)**
   - Highest endpoint churn; begins with mandatory live DevTools inspection before locking parser schemas.
   - Primary code source: intercepted outgoing submit POST payload (or verified server-returned code if available).

---

## 4. Development Phases & Exit Criteria

Each phase must pass its exit criteria and update `PROJECT_STATUS.md` before the next phase begins.

### Phase 0 — Architecture & Initial Documentation ✅
- **Deliverables:** `ARCHITECTURE.md`, `PROJECT_PLAN.md`, `PROJECT_STATUS.md`, `README.md`.
- **Exit Criteria:** Architecture approved and initial documentation suite complete.

### Phase 1 — Project Scaffold & MV3 Shell
- **Tasks:**
  - Initialize Vite + React + TypeScript + Tailwind CSS + Vitest project configuration.
  - Configure Manifest V3 build output (`dist/`), extension icons, and minimal least-privilege permissions.
  - Create shared TypeScript contracts (`src/types/*`), constants, canonical language map, and canonical topic map (`src/config/*`).
  - Implement typed `chrome.storage.local` wrappers (`src/storage/*`).
  - Add minimal service worker entry, bare Popup UI, and bare Settings shell.
- **Exit Criteria:**
  - `npm run build` succeeds with zero TypeScript/bundler errors.
  - Extension loads unpacked in `chrome://extensions/` with zero manifest or console errors.
  - `npm test` (Vitest) executes and passes baseline config/type-related tests.

### Phase 2 — Core Engine & GitHub Sync Pipeline (Platform-Independent)
- **Tasks:**
  - Implement `slugifier`, `topicOrganizer`, `hash` (Web Crypto SHA-256), and `dedup`.
  - Implement `readmeGenerator` and `metadataGenerator`.
  - Implement `github/auth.ts` (Fine-Grained PAT validation & permission check), `github/client.ts` (UTF-8 safe base64, typed REST errors, rate-limit handling), `github/repoService.ts` (repo/branch validation + empty-repo bootstrap), and `github/syncEngine.ts` (atomic Git Data API multi-file commit).
  - Implement `syncCoordinator`, persistent `queueStore`, `historyStore`, alarm-based retry logic, and `notifier.ts`.
  - Add Vitest unit tests covering path safety, topic mapping, Unicode base64 encoding, deduplication, README/metadata output, and mocked GitHub error responses (`401`, `403`, `404`, `409`, `422`, `429`).
- **Exit Criteria:**
  - All unit tests pass.
  - Real test commit (via a temporary dev trigger using a real user-supplied Fine-Grained PAT — never committed) pushes `solution.cpp`, `README.md`, and `metadata.json` to a real GitHub test repository in **one atomic commit**.
  - Re-submitting the identical test payload is detected as a duplicate and skipped.

### Phase 3 — LeetCode Adapter
- **Tasks:**
  - Implement `adapters/leetcode/mainBridge.ts` (`world: "MAIN"` passive `fetch` observer for `/submit/` and `/check/`).
  - Implement `api.ts` (`submissionDetails` & `questionData` GraphQL queries), `parser.ts`, `contentScript.ts`, and `index.ts`.
  - Explicitly ignore `/interpret_solution/` (Run Code).
  - Support manual sync when viewing `/submissions/detail/{id}/`.
  - Add unit tests for GraphQL payload parsing, topic mapping, and language detection.
- **Exit Criteria:**
  - Live test on a real LeetCode Accepted submission pushes exact source code, language, difficulty, topic tags, runtime/memory, `README.md`, and `metadata.json`.
  - Run Code does not trigger a sync.
  - Duplicate check prevents re-uploading the same submission.

### Phase 4 — Codeforces Adapter
- **Tasks:**
  - Implement `adapters/codeforces/api.ts` (official `user.status` client, ≤ 0.25 req/s polling cap).
  - Implement `contentScript.ts` (auto-detect logged-in handle, submit-form/file snapshot buffer, live-tab `<pre id="program-source-text">` scraper).
  - Implement `poller.ts` (burst polling after submit + optional alarm polling) and `parser.ts`.
  - Handle `/contest/`, `/gym/`, and `/problemset/` URL formats plus all 3 source-retrieval tiers.
  - Add unit tests for HTML entity decoding (`&lt;`, `&gt;`, `&amp;`, quotes), URL resolution, rating/tag mapping, and Cloudflare-challenge detection.
- **Exit Criteria:**
  - Unit tests pass.
  - Live test on a real Codeforces Accepted submission syncs cleanly to GitHub with verified exact source code and accurate `codeProvenance`.

### Phase 5 — GeeksforGeeks Adapter
- **Tasks:**
  - **Pre-implementation gate:** Live-inspect current `practiceapi.geeksforgeeks.org` submit, result, and metadata endpoints in Chrome DevTools and record verified schema notes.
  - Implement `adapters/geeksforgeeks/mainBridge.ts` (`fetch` + `XHR` passive observer), `api.ts`, `parser.ts`, `contentScript.ts`, and `index.ts`.
  - Ignore Compile & Run; capture exact outgoing submit POST code (or verified server-stored code if exposed).
  - Add unit tests against captured real JSON fixtures (with personal/session fields stripped).
- **Exit Criteria:**
  - Live test on a real GeeksforGeeks Accepted submission syncs exact source code, language, difficulty, topic tags, `README.md`, and `metadata.json`.

### Phase 6 — Full Popup UI, Settings Page & UX Polish
- **Tasks:**
  - Build complete Popup UI: active tab platform status, connection indicator, last sync result, quick manual sync, pending queue count, recent sync list.
  - Build complete Settings page: GitHub Auth (Fine-Grained PAT + optional OAuth Device Flow if approved), Repository/Branch picker, Folder organization mode (`Topic-first` vs `Platform-first`), Per-platform toggles & Codeforces handle, Sync History table, Error Log viewer, Retry/Clear controls, Notification toggles.
  - Handle loading, empty, disconnected, rate-limited, and error states cleanly.
- **Exit Criteria:**
  - All UI flows tested manually in Chrome, including invalid token, missing repo, offline queue recovery, and notification toggles.

### Phase 7 — End-to-End Hardening & Release Readiness
- **Tasks:**
  - Regression test all 3 platforms (multiple languages, Unicode comments, re-submissions with updated code, duplicate suppression, offline retry).
  - Security & permissions audit (verify minimal `manifest.json` permissions, zero hardcoded tokens, zero token leakage into content scripts or logs).
  - Remove any temporary debug triggers and verify clean production build.
  - Finalize `README.md` with real install/usage instructions and update `PROJECT_STATUS.md`.
- **Exit Criteria:**
  - Clean `npm run build` and `npm test`, zero known blockers, verified end-to-end across all 3 platforms.

---

## 5. Testing Strategy

- **Unit Tests (Vitest):** Pure TypeScript modules — slugifier, topic normalizer, language mapper, SHA-256 hash, dedup logic, UTF-8 base64 encoding, README/metadata generators, platform parsers, and mocked GitHub API error handling.
- **Integration Tests (Real Sandbox Repo):** Phase 2 validates real GitHub REST/Git Data API behavior against a dedicated test repository.
- **Live Platform Verification:** Phases 3, 4, and 5 each require at least one real Accepted submission test (plus one ignored Run Code / Compile & Run check and one duplicate check) before marking the phase complete.
- **No Fake Completion:** Any feature not yet verified live is tracked as unverified in `PROJECT_STATUS.md`.

---

## 6. Key Risk Summary & Mitigation Plan

| Risk | Mitigation |
| :--- | :--- |
| Codeforces Cloudflare challenge on submission HTML fetch | 3-tier retrieval: live-tab fetch → submit-form snapshot correlation → `needs_source_fetch` notification for manual sync. Never bypass CAPTCHAs/challenges. |
| GeeksforGeeks internal API/schema drift | Mandatory DevTools inspection before Phase 5 coding; isolate selectors inside `adapters/geeksforgeeks/`; surface clear schema-drift errors. |
| MV3 service worker suspension | Persist queue, dedup index, and poll state in `chrome.storage.local`; use `chrome.alarms` and idempotent sync jobs. |
| Truncated code from virtualized editors | Prefer server-returned API code or intercepted outgoing submit POST payload; never scrape visible editor lines. |
| Partial multi-file commits / empty repo errors | Use Git Data API for single atomic commits + automatic empty-repo bootstrap via Contents API. |
| Token exposure / misuse | Fine-Grained PAT scoped to one repo (`Contents: R/W`), stored only in `chrome.storage.local`, read only in background worker, redacted from logs. |

---

## 7. Open Decisions Before Phase 1 / Phase 2
1. Confirm whether **GitHub OAuth Device Flow** should be added alongside **Fine-Grained PAT** (recommended: start with Fine-Grained PAT in Phase 2, revisit OAuth Device Flow in Phase 6).
2. Confirm default folder layout: **Topic-first** (`Arrays/leetcode-0001-two-sum/solution.cpp`) with **Platform-first** as a Settings option.
3. Confirm whether **problem statements** should be omitted or included (where legally/cleanly available from platform metadata) in generated `README.md` files.
