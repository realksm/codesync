# Project Progress

Live tracker of shipped releases, verification metrics, and v2.0 milestone status.

## Current Status Snapshot

| Area | Status | Details |
| --- | --- | --- |
| **Current Release** | `v1.3.0` (Milestone 1 Complete) | https://github.com/realksm/codesync |
| **Active Platforms** | 7 / 10 planned | LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward |
| **Automated Tests** | 23 / 23 passing | `npm test` (zero external dependencies) |
| **Design & A11y Gate** | `100/100 (A+)` | Tastemaker mechanical score + Vercel Web Interface Guidelines compliant |
| **Next Milestone** | Milestone 2 | Multiple Approaches + Approach Notes & Complexity Tagging |

---

## Completed Releases

### v1.0.0 — Core Engine & LeetCode Flagship (2026-12-30)
- [x] Manifest V3 zero-build Chrome extension scaffold + zero-dependency PNG icon generator (`scripts/generate-icons.mjs`).
- [x] GitHub REST & Git Data API client (`src/background/github-client.js`) with single atomic commits, empty-repo Contents API fallback, and 422 conflict retry.
- [x] Sync orchestration engine (`src/background/sync-engine.js`) with deduplication, concurrent in-flight lock, sync history, and 1-click retry.
- [x] Background service worker (`src/background/service-worker.js`) with strict extension-origin guards and token isolation.
- [x] LeetCode 3-path auto-sync pipeline (`page-interceptor.js` MAIN world + `content-script.js` ISOLATED world: `/submit/` & `/check/`, GraphQL `submissionDetails`, Submit-click + URL backup poller, Shadow DOM floating dock, auto-attach on reload).
- [x] First-Time Setup wizard (`src/onboarding/*`) and Popup Dashboard (`src/popup/*`).

### v1.1.0 — Multi-Platform Expansion (2026-12-30)
- [x] Shared MAIN-world universal editor bridge (`src/platforms/shared/editor-bridge.js`) supporting Monaco, Ace, CodeMirror 5/6, and `<textarea>`.
- [x] Shared ISOLATED-world Shadow DOM widget (`src/platforms/shared/widget.js`).
- [x] Added **GeeksforGeeks**, **Codeforces** (cross-page submit capture + live verdict table), **HackerRank**, **CodeChef**, and **NeetCode** adapters.
- [x] Expanded language resolver (`src/shared/languages.js`) for platform compiler identifiers (`GNU G++20`, `PYTH 3`, `PyPy 3-64`, `CPP17`, `c_cpp`, `Java 21`, etc.).
- [x] Expanded unit test suite to 16 passing tests across `tests/formatter.test.js`, `tests/github-client.test.js`, and `tests/sync-engine.test.js`.

### v1.2.0 — Web Interface Guidelines Polish & Monochrome Redesign (2026-12-30)
- [x] Full Vercel Web Interface Guidelines audit & fixes (inline field validation + focus-first-error, inline 2-step destructive confirmations, `beforeunload` unsaved changes guard, WAI-ARIA keyboard tabs, `Intl.NumberFormat` / `Intl.RelativeTimeFormat`, skip link, `prefers-reduced-motion`, full-row toggle hit targets).
- [x] Fetched official monochrome Simple Icons SVG brand marks (`src/assets/logos/`).
- [x] Extracted live design tokens from `ihatepdf.cv` and rebuilt UI in dual-mode **Obsidian Dark (`#060606` / `#ffffff`) + Warm Archival Paper Light (`#f7f5f0` / `#1c1915`)** with synced runtime Light/Dark toggle (`src/shared/theme.js`), tactile micro-bevel shadows, hairline KPI grid + proportional difficulty bar, and matching monochrome icons.
- [x] Tastemaker mechanical score improved from `18/100 (F)` → **`100/100 (A+)`** (24/24 WCAG AA text pairs verified across Dark & Light).
- [x] Published clean public repository to `https://github.com/realksm/codesync` and updated `README.md`.

### v1.3.0 — Milestone 1: Auto-Updated Root `README.md` Portfolio Dashboard (2026-12-30)
- [x] Created `src/shared/readme-index.js` with managed HTML comment markers (`<!-- CODESYNC:START -->` / `<!-- CODESYNC:END -->`), live summary badges (Solved / Easy / Medium / Hard), sorted per-platform breakdown table, multi-language row merging, and pipe-safe Markdown parsing.
- [x] Added `getFileContent` and `decodeUtf8Base64` to `src/background/github-client.js`.
- [x] Wired atomic root `README.md` updates into `src/background/sync-engine.js` (committed alongside `solution.<ext>` and problem `README.md` in one commit).
- [x] Added Settings toggle (`Auto-Update Root README.md Dashboard`) and live Git Commit Terminal Preview indicator (`~ README.md (index)`) in `src/onboarding/*`.
- [x] Added 7 new unit tests across `tests/readme-index.test.js`, `tests/github-client.test.js`, and `tests/sync-engine.test.js` (23/23 passing; Tastemaker score `100/100 A+`).

### v1.3.1 — TakeUForward Platform Support (2026-12-30)
- [x] Added **TakeUForward** (`takeuforward.org` / `tuf.plus`) adapter (`src/platforms/takeuforward/*`), monochrome SVG logo (`src/assets/logos/takeuforward.svg`), manifest wiring, Popup filter chip (`TUF`), and Onboarding live Git preview.

---

## v2.0 Roadmap Checklist (from `PLAN.md`)

### Milestone 1 — Auto-Updated Root `README.md` Portfolio Dashboard *(Done)*
- [x] Create `src/shared/readme-index.js` (managed markers, stats summary, sorted Markdown problem table)
- [x] Extend `github-client.js` with `getFileContent` helper for reading existing root `README.md`
- [x] Integrate atomic root `README.md` updates into `sync-engine.js`
- [x] Add Settings toggle + unit tests (`tests/readme-index.test.js`)

### Milestone 2 — Multiple Approaches + Approach Notes & Complexity Tagging
- [ ] Add `keepMultipleApproaches` mode (`solution-2.<ext>` auto-numbering via repo directory check)
- [ ] Build quick Approach / Time / Space Complexity note popover in floating dock & post-sync toast
- [ ] Inject `## Approach & Complexity` block into problem `README.md`
- [ ] Add Settings controls & unit tests

### Milestone 3 — Flexible Folder Templates
- [ ] Implement template resolver (`{platform}`, `{difficulty}`, `{topic}`, `{id}`, `{slug}`, `{lang}`) in `src/shared/formatter.js`
- [ ] Add presets (By Difficulty, By Topic, Flat, Custom) in Settings with live terminal preview
- [ ] Add template sanitization & edge-case unit tests

### Milestone 4 — Monochrome Activity Heatmap & Spaced-Repetition Review Queue
- [ ] Build 12-week monochrome activity heatmap + streak calculator in Popup
- [ ] Implement spaced-repetition scheduler (`3d → 7d → 14d → 30d`) in `src/shared/review-scheduler.js`
- [ ] Add 1-click "Flag for Review" action on sync toast & Popup history items + "Review Due" view
- [ ] Add unit tests (`tests/review-scheduler.test.js`)

### Milestone 5 — One-Click Backfill / Import Past Accepted Submissions
- [ ] Build rate-limited backfill queue (`src/background/backfill-engine.js`) with backoff & deduplication
- [ ] Add LeetCode GraphQL past-submissions fetcher + Pause / Resume / Cancel UI in Settings
- [ ] Add unit tests (`tests/backfill.test.js`)

### Milestone 6 — Expand Platform Roster + Per-Platform Toggles
- [ ] Add **AtCoder** adapter (`src/platforms/atcoder/*`) + SVG mark
- [ ] Add **CSES** adapter (`src/platforms/cses/*`) + SVG mark
- [ ] Add **Code360 / Coding Ninjas** adapter (`src/platforms/code360/*`) + SVG mark
- [ ] Add per-platform enable/disable toggles in Settings & `sync-engine.js`

### Milestone 7 — Brand Rename & Chrome Web Store Launch Readiness
- [ ] Finalize brand name and update manifest, UI, docs, and GitHub repo
- [ ] Add `PRIVACY.md` and `scripts/package-extension.mjs` for clean `.zip` release builds
