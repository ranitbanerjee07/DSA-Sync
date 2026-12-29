# DSA Sync

> Automatically detect accepted DSA submissions from **LeetCode**, **Codeforces**, and **GeeksforGeeks**, extract the exact submitted source code, organize it by DSA topic, generate documentation, and sync it to your GitHub repository — directly from a Manifest V3 Chrome Extension.

> **Current Status:** Documentation phase complete (architecture approved). **No extension source code has been implemented yet.** See [PROJECT_STATUS.md](file:///d:/DSA-AutoSync/PROJECT_STATUS.md) for live progress.

---

## Goals

- Eliminate manual copy-pasting of accepted DSA solutions into GitHub.
- Capture the **exact submitted source code** (no editor virtualization truncation).
- Maintain a clean, topic-organized repository with per-problem `README.md` and `metadata.json`.
- Operate entirely client-side inside Chrome with **no backend server**, **no hardcoded secrets**, and strict MV3 security boundaries.

## Planned Features

- Multi-platform problem detection (**LeetCode**, **Codeforces**, **GeeksforGeeks**)
- Accepted submission detection (ignores Run Code / Compile & Run)
- Exact submitted code extraction with source provenance tracking
- Programming language & file extension detection
- Problem metadata & topic tag extraction
- Deterministic topic-based folder organization (optional platform-first layout)
- Secure GitHub authentication (Fine-Grained PAT; optional OAuth Device Flow)
- Automatic atomic GitHub synchronization via GitHub REST / Git Data API
- `README.md` and `metadata.json` generation per problem
- Duplicate detection (submission ID + SHA-256 content hash)
- Manual sync trigger & persistent retry queue
- Local sync history & error logs
- Popup UI, full Settings page, Chrome notifications, and structured error handling

### Out of Scope
- AI problem analysis or AI-generated approaches
- DSA analytics dashboards
- Separate web application or backend (no Supabase)
- Additional coding platforms beyond the three listed above

## Tech Stack

- **Platform:** Chrome Extension (Manifest V3)
- **UI:** React · TypeScript · Tailwind CSS
- **Build & Test:** Vite · Vitest
- **APIs:** Chrome Extension APIs · GitHub REST / Git Data API

## Architecture Summary

DSA Sync separates responsibilities across three layers:

1. **Platform Adapters (`src/adapters/*`)** — Isolated LeetCode, Codeforces, and GeeksforGeeks adapters implementing a shared `PlatformAdapter` interface and returning a `NormalizedSubmission` object. Never touch GitHub credentials.
2. **Background Service Worker (`src/background/*`, `src/core/*`, `src/github/*`)** — Platform-independent orchestrator handling deduplication, topic organization, doc generation, persistent queue/retries, GitHub API commits, storage, and notifications.
3. **Extension UI (`src/popup/*`, `src/options/*`)** — Popup quick controls and full Settings/History interface.

Default GitHub repository layout produced by the extension:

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
└── Dynamic-Programming/
    └── codeforces-1899C-yarik-and-array/
        ├── solution.cpp
        ├── README.md
        └── metadata.json
```

## Platform Support Overview

| Platform | Accepted Detection | Exact Code Source |
| :--- | :--- | :--- |
| **LeetCode** (`leetcode.com`) | `MAIN`-world `fetch` observer on `/submit/` + `/check/` | GraphQL `submissionDetails` + intercepted submit body backup |
| **Codeforces** (`codeforces.com`) | Official `user.status` API + submit-triggered polling | Live-tab submission HTML `<pre id="program-source-text">` → submit snapshot fallback → manual prompt |
| **GeeksforGeeks** (`www.geeksforgeeks.org`) | `MAIN`-world `fetch`/`XHR` observer on `practiceapi` | Intercepted submit POST payload (live DevTools verification planned in Phase 5) |

## Security Principles

- GitHub tokens are **never** hardcoded, logged, or stored in `chrome.storage.sync`.
- Tokens live strictly in `chrome.storage.local` and are read exclusively by the background service worker.
- Recommended auth uses a **Fine-Grained PAT** restricted to a single repository with `Contents: Read and write`.
- We never attempt to bypass platform CAPTCHAs or Cloudflare challenges.

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [ARCHITECTURE.md](file:///d:/DSA-AutoSync/ARCHITECTURE.md) | Detailed system architecture, planned folder tree, shared adapter contract, platform feasibility matrix, auth/security model, and risk register |
| [PROJECT_PLAN.md](file:///d:/DSA-AutoSync/PROJECT_PLAN.md) | Project goals, scope breakdown, phased development roadmap (Phases 0–7), exit criteria, and testing strategy |
| [PROJECT_STATUS.md](file:///d:/DSA-AutoSync/PROJECT_STATUS.md) | Live phase tracker, completed work, verified features, and open items |
| [README.md](file:///d:/DSA-AutoSync/README.md) | Project overview and navigation hub (this file) |

## Current Repository Structure

```text
DSA-AutoSync/
├── ARCHITECTURE.md
├── PROJECT_PLAN.md
├── PROJECT_STATUS.md
└── README.md
```

*Build, installation, and usage instructions will be added to this README once Phase 1 (Project Scaffold) and Phase 7 (Release Readiness) are implemented and verified.*
