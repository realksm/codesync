# Project Progress

Live tracker of shipped releases, verification metrics, and v2.0 milestone status.

## Current Status Snapshot

| Area | Status | Details |
| --- | --- | --- |
| **Current Release** | `v2.2.0` (10-Platform Live Verification, Draggable Dock & GitHub README Sync) | https://github.com/realksm/codesync |
| **Active Platforms** | 10 / 10 active & live-verified | LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward, AtCoder, CSES, Code360 |
| **Automated Tests** | 89 / 89 passing | `npm test` across 8 suites (zero external dependencies) |
| **Design & A11y Gate** | `100/100 (A+)` | Tastemaker mechanical score + Vercel Web Interface Guidelines compliant |
| **Pending Item** | Brand Rename (Milestone 7) | Intentionally held pending user's choice of final brand name |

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

### v2.0.0 — Full v2.0 Feature Suite & 10-Platform Expansion (2026-12-30)
- [x] **Milestone 2 — Multiple Approaches & Approach Notes**: Added `keepMultipleApproaches` (`solution-2.<ext>`, `solution-3.<ext>` via `listDirectory`), inline Approach / Time / Space Complexity note popover on the floating dock and post-sync toast (`UPDATE_NOTE`), and `## Approach & Complexity` README section upserts (`upsertApproachSection`).
- [x] **Milestone 3 — Flexible Folder Templates**: Added `difficulty`, `topic`, `flat`, and `custom` presets with `{platform}`, `{difficulty}`, `{topic}`, `{id}`, `{slug}`, `{folder}`, and `{lang}` tokens, path traversal sanitization (`resolveFolderTemplate`), and live Git commit terminal preview in Settings.
- [x] **Milestone 4 — Activity Heatmap & Spaced-Repetition Review Queue**: Added `src/shared/review-scheduler.js` (`3d / 7d / 14d / 30d` spaced-repetition schedule + 12-week activity heatmap & streak calculator), Popup 12-week monochrome heatmap, Due for Review queue with 1-click Mark Reviewed (`MARK_REVIEWED`), and Flag for Review toggles (`TOGGLE_REVIEW`) across Popup and floating dock/toast.
- [x] **Milestone 5 — One-Click LeetCode Backfill**: Added `src/background/backfill-engine.js` with rate-limited queue, exponential backoff on 429/403, deduplication, and self-contained LeetCode GraphQL page fetcher, wired to `START_BACKFILL` / `GET_BACKFILL_STATUS` / `CONTROL_BACKFILL` and Pause / Resume / Cancel controls in Settings.
- [x] **Milestone 6 — 10 Active Platforms & Per-Platform Toggles**: Added **AtCoder**, **CSES**, and **Code360 / Coding Ninjas** adapters (`src/platforms/{atcoder,cses,code360}/*`) and monochrome SVG logos (`src/assets/logos/{atcoder,cses,code360}.svg`), bringing the active roster to 10 platforms, plus `disabledPlatforms` enforcement across Settings, Popup, widget dock, and `sync-engine.js`.
- [x] **Milestone 7 — Chrome Web Store Launch Readiness**: Added `PRIVACY.md` and zero-dependency release packager (`scripts/package-extension.mjs`, `npm run package` -> `dist/codesync-v2.0.0.zip`). Brand rename is intentionally held pending the user's choice of name.
- [x] Expanded automated test suite to **56 / 56 passing** across 7 test files; maintained **`100/100 (A+)`** Tastemaker score and 11/11 validated SVG assets.

### v2.0.1 — Smart Fine-Grained PAT Auto-Selection & UI/UX Polish (2026-12-30)
- [x] **Smart Fine-Grained PAT Detection**: Added non-mutating write-access probing (`POST /git/refs` with all-zero SHA) in `src/background/github-client.js` to auto-select a single scoped repository (public, private, or empty), plus `Fine-grained PAT` vs `Classic PAT` detection, live staged verification feedback (`Checking repos…`), Classic PAT missing-`repo` scope warnings, and actionable `Contents: Read and write` callouts.
- [x] **Onboarding Polish**: Added sticky bottom Save bar with unsaved indicator, 1-click **Save & Finish** banner action on sole-repo detection, collapsible PAT input (**Change Token**) once connected, hidden **Create New Repo** tab on single-repo PATs, clickable progress header anchors, and a compact platform switcher inside the **Git Commit Preview** card (removing the duplicate 10-row sidebar list).
- [x] **Popup Density Polish**: Auto-collapses **Due for Review** when `0 due`, combines quick toggles (`Auto-Push` / `Push Dock`) into a compact side-by-side strip, and hides disabled platforms from the filter chip bar.
- [x] **In-Page Floating Dock & Note Popover**: Unified the floating dock into a compact segmented monochrome pill, added 1-click Big-O preset chips (`O(1)`, `O(log n)`, `O(n)`, `O(n log n)`, `O(n²)`) + `Ctrl+Enter · Esc` shortcut hint, and replaced the placeholder TakeUForward icon with the official TakeUForward icon mark.
- [x] **Reliability**: Fixed MV3 origin-only `web_accessible_resources` match patterns and bypassed Chrome HTTP cache (`cache: 'no-store'`) + hardened 422 recovery for rapid commits and Save Note updates (**64 / 64** tests passing, **`100/100 A+`** Tastemaker score).

### v2.1.0 — Batch Backfill, Original Solve Dates, Popup Search/Notes & Rebuild README (2026-12-31)
- [x] **Single Batch Commit Backfill + Original Solve Dates**: Added `syncBatchSubmissions()` to commit up to 40 backfilled solutions + root `README.md` in a single atomic commit (~10× faster), plus `author.date` support on `1 commit per problem` mode so backfilled commits preserve original LeetCode solve timestamps.
- [x] **Backfill Live ETA & Persistence**: Added live smoothed `etaMs` readout (`~2m 15s left`), fast `/api/submissions/` page-by-page scanning with instant Cancel (`AbortSignal`), and `chrome.storage.local` status persistence (`codesync_backfill_status`) across Settings tab reloads.
- [x] **1-Click Rebuild Portfolio README**: Added `rebuildRootReadme()` (`REBUILD_ROOT_README`) and a **Rebuild Portfolio README** button in Step 03 to regenerate the root `README.md` table anytime while preserving custom prose outside managed markers.
- [x] **Popup Search & Inline Approach Note Editor**: Added quick search across synced problems (`title`, `slug`, `language`, `difficulty`, `notes`) and an inline **Approach & Complexity** editor (with quick Big-O chips + `Ctrl+Enter`/`Esc` shortcuts) directly inside each popup history card.
- [x] Expanded automated test suite to **71 / 71 passing**; maintained **`100/100 (A+)`** Tastemaker score and 11/11 validated SVG assets.

### v2.1.1 — Zero-Burst Inline Tree Commits, Secondary Rate-Limit Detection & Retry-After Recovery (2026-12-31)
- [x] **Eliminated `POST /git/blobs` Bursts**: Switched `commitFiles()` in `src/background/github-client.js` to send UTF-8 file `content` inline on `POST /git/trees`, reducing a 40-problem batch commit from 84 write requests (81 concurrent) down to 3 serial requests (`POST /git/trees` -> `POST /git/commits` -> `PATCH /git/refs`).
- [x] **Accurate Secondary Rate-Limit Errors**: Fixed `403` / `429` handling to detect GitHub secondary/abuse rate limits and extract `Retry-After` / `x-ratelimit-reset` instead of misleadingly showing `"Permission denied"`.
- [x] **Retry-After Recovery**: Updated `syncBatchSubmissions()` and `backfill-engine.js` `syncWithRetry()` to honor GitHub's `Retry-After` header with live wait status and abortable sleeps, plus serial 1.5s spacing between multi-chunk batch commits (**74 / 74** tests passing, **`100/100 A+`**).

### v2.2.0 — All 10 Platforms Live-Verified, Draggable Dock, Scoped-PAT Persistence & Full History Sync (2026-12-31)
- [x] **10 / 10 Platforms Verified Live End-to-End**: Audited live public DOMs and verified real submissions across LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward, AtCoder, CSES, and Code360.
- [x] **Platform Adapter Fixes**:
  - **TakeUForward**: Added `/practice/<track>/<slug>` route support, numeric `problemId` extraction, live `Programming language` / `Submit Code` selectors, and camelCase `runCode`/`execute` exclusion.
  - **AtCoder**: Fixed submission row ID extraction (`a.submission-details-link` prioritized over language filter link `/submissions/me?f.Language=...`), `#submit` click capture even before textarea flush, `/submissions/me/status/json` polling hook, and `KiB` memory parsing.
  - **GeeksforGeeks & Code360**: Allowed relative API URLs (`/...`), fixed GFG spaceless `Difficulty: BasicAccuracy` parsing, and added live `.difficulty-level` / `mat-select.language-select` selectors.
  - **CodeChef, Codeforces, HackerRank & NeetCode**: Mapped numeric CodeChef language IDs (`116` -> `Python3`, `44` -> `C++`, etc.), enabled Codeforces file-upload pending capture + shift-resilient status row parsing, and added live HackerRank & NeetCode selectors.
- [x] **Stale-Verdict & Throttle Guards**: Added shared diff-only `createDomVerdictWatcher()` in `src/platforms/shared/widget.js` plus HTTP 2xx guards across all 6 DOM-fallback adapters so pre-existing Run `"Accepted"` text or HTTP 429 throttled submits never trigger false-positive commits.
- [x] **Smart Dock Placement & Drag-to-Move**: Non-overlapping default placements on GeeksforGeeks & CodeChef (`bottom: 76px`), Codeforces (`bottom: 20px; left: 20px`), plus a 6-dot drag grip on all 10 platforms (persisted per site in `localStorage`, double-click to reset).
- [x] **Scoped Fine-Grained PAT Persistence**: Cached `tokenWriteAccess` (`sole` / `multiple`) so reopening Settings stays locked to a single-repo PAT without re-showing unrelated public repos.
- [x] **Unlimited-Scale Local History & GitHub README Sync**: Raised `MAX_HISTORY_ITEMS` (`100` -> `5000`) and `MAX_DEDUP_IDS` (`500` -> `5000`), added `syncHistoryFromGithub()` (`SYNC_HISTORY_FROM_GITHUB`) with auto-sync + manual **Sync** button + 50-item pagination in the Popup.
- [x] **Opt-In Diagnostic Mode & Automated Adapter Test Suite**: Added `localStorage.setItem('codesync_debug', '1')` logging across all 10 platforms and `tests/platform-adapters.test.js` (**89 / 89** tests passing, **`100/100 A+`** Tastemaker score, `dist/codesync-v2.2.0.zip`).

---

## v2.0 Roadmap Checklist (from `PLAN.md`)

### Milestone 1 — Auto-Updated Root `README.md` Portfolio Dashboard *(Done)*
- [x] Create `src/shared/readme-index.js` (managed markers, stats summary, sorted Markdown problem table)
- [x] Extend `github-client.js` with `getFileContent` helper for reading existing root `README.md`
- [x] Integrate atomic root `README.md` updates into `sync-engine.js`
- [x] Add Settings toggle + unit tests (`tests/readme-index.test.js`)

### Milestone 2 — Multiple Approaches + Approach Notes & Complexity Tagging *(Done)*
- [x] Add `keepMultipleApproaches` mode (`solution-2.<ext>` auto-numbering via repo directory check)
- [x] Build quick Approach / Time / Space Complexity note popover in floating dock & post-sync toast
- [x] Inject `## Approach & Complexity` block into problem `README.md`
- [x] Add Settings controls & unit tests

### Milestone 3 — Flexible Folder Templates *(Done)*
- [x] Implement template resolver (`{platform}`, `{difficulty}`, `{topic}`, `{id}`, `{slug}`, `{folder}`, `{lang}`) in `src/shared/formatter.js`
- [x] Add presets (By Difficulty, By Topic, Flat, Custom) in Settings with live terminal preview
- [x] Add template sanitization & edge-case unit tests

### Milestone 4 — Monochrome Activity Heatmap & Spaced-Repetition Review Queue *(Done)*
- [x] Build 12-week monochrome activity heatmap + streak calculator in Popup
- [x] Implement spaced-repetition scheduler (`3d → 7d → 14d → 30d`) in `src/shared/review-scheduler.js`
- [x] Add 1-click "Flag for Review" action on sync toast & Popup history items + "Review Due" view
- [x] Add unit tests (`tests/review-scheduler.test.js`)

### Milestone 5 — One-Click Backfill / Import Past Accepted Submissions *(Done)*
- [x] Build rate-limited backfill queue (`src/background/backfill-engine.js`) with backoff & deduplication
- [x] Add LeetCode GraphQL past-submissions fetcher + Pause / Resume / Cancel UI in Settings
- [x] Add unit tests (`tests/backfill.test.js`)

### Milestone 6 — Expand Platform Roster + Per-Platform Toggles *(Done)*
- [x] Add **AtCoder** adapter (`src/platforms/atcoder/*`) + SVG mark
- [x] Add **CSES** adapter (`src/platforms/cses/*`) + SVG mark
- [x] Add **Code360 / Coding Ninjas** adapter (`src/platforms/code360/*`) + SVG mark
- [x] Add per-platform enable/disable toggles in Settings & `sync-engine.js`

### Milestone 7 — Brand Rename & Chrome Web Store Launch Readiness *(Release Pack Done; Brand Rename Held)*
- [ ] Finalize brand name and update manifest, UI, docs, and GitHub repo *(intentionally held pending user's choice of name)*
- [x] Add `PRIVACY.md` and `scripts/package-extension.mjs` (`npm run package`) for clean `.zip` release builds
