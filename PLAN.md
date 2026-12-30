# Roadmap & Architecture Plan

## Vision & Competitive Edge

Build the most reliable, privacy-first, multi-platform coding-to-GitHub Chrome extension — eliminating the top failure modes of LeetHub, LeetSync, LeetPush, and AC Sync:

- **100% Client-Side & Zero Backend**: Direct GitHub REST / Git Data API via Personal Access Token (no OAuth proxy loops, no third-party servers seeing code).
- **Single Atomic Commits**: Solution code, problem `README.md`, and root portfolio `README.md` pushed together cleanly.
- **No Quota Ceiling**: Uses `chrome.storage.local` (avoiding `chrome.storage.sync`'s ~70-problem breakdown).
- **Multi-Platform Native**: Unified `editor-bridge.js` + `widget.js` architecture supporting Monaco, Ace, CodeMirror 5/6, and `<textarea>` across 9+ coding platforms.
- **High-Craft Monochrome UI**: Dual-mode Obsidian Dark + Warm Archival Paper Light design locked in `.tastemaker/style-lock.md` (`100/100` mechanical score gate).

---

## Upcoming Milestones (v2.0 Roadmap)

### Milestone 1 — Auto-Updated Root `README.md` Portfolio Dashboard
**Goal:** Turn every user's sync repository into an automatically maintained, recruiter-ready portfolio index.

- **Scope**
  - Optional toggle in Settings (enabled by default): **Auto-update root `README.md`**.
  - Maintain a managed section (`<!-- CODESYNC:START -->` … `<!-- CODESYNC:END -->`) inside the repository's root `README.md` so any custom intro text the user writes outside the markers is never overwritten.
  - Render summary counters (Total Solved, Easy / Medium / Hard, per-platform breakdown) and a clean Markdown table (`Platform | Problem | Difficulty | Language | Runtime | Solution`).
  - Commit root `README.md` in the **same atomic Git Data API commit** as `solution.<ext>` and problem `README.md` (zero extra commits).
- **Files**: `src/shared/readme-index.js`, `src/background/github-client.js` (read existing root `README.md`), `src/background/sync-engine.js`, `src/onboarding/*`, `tests/readme-index.test.js`.
- **Acceptance Criteria**
  - Custom user content outside managed markers is preserved byte-for-byte.
  - Re-solving a problem updates its existing table row instead of duplicating it.
  - Works seamlessly on both fresh repos and existing repos.

---

### Milestone 2 — Multiple Approaches + Approach Notes & Complexity Tagging
**Goal:** Turn synced folders into an actual interview revision notebook instead of a single-file code dump.

- **Scope**
  - **Multiple Approaches Mode** (toggle in Settings: `Overwrite latest` vs `Keep multiple approaches`):
    - When enabled, checks existing files in the problem folder and commits subsequent solutions in the same language as `solution-2.<ext>`, `solution-3.<ext>`, etc.
  - **Quick Approach & Complexity Note Popover**:
    - Accessible from the floating dock (before manual push) or via an **"Add Note"** button on the post-sync success toast (updates the just-pushed `README.md` cleanly).
    - Structured optional fields: **Time Complexity** (e.g. `O(n)`), **Space Complexity** (e.g. `O(1)`), and **Key Insight / Notes**.
    - Appends a clean `## Approach & Complexity` section into the problem's `README.md`.
- **Files**: `src/shared/formatter.js`, `src/background/github-client.js`, `src/background/sync-engine.js`, `src/platforms/shared/widget.js`, `src/platforms/leetcode/content-script.js`, `src/onboarding/*`.
- **Acceptance Criteria**
  - Multiple approaches never overwrite previous approaches when enabled.
  - Adding a note after auto-push cleanly patches only that problem's `README.md`.

---

### Milestone 3 — Flexible Folder Templates (Difficulty / Topic / Flat / Custom)
**Goal:** Support pattern-based learners (Blind 75 / NeetCode 150) and custom repo conventions.

- **Scope**
  - Presets in Settings:
    1. `Platform / Difficulty / Problem` *(default)*: `{platform}/{difficulty}/{folder}`
    2. `Platform / Topic / Problem`: `{platform}/{topic}/{folder}` (uses primary topic tag with `General` fallback)
    3. `Platform / Problem` *(flat)*: `{platform}/{folder}`
    4. **Custom Template**: free-form path string supporting `{platform}`, `{difficulty}`, `{topic}`, `{id}`, `{slug}`, `{lang}`.
  - Live validation against path traversal / invalid characters + real-time update in the Onboarding Git Commit Terminal Preview.
- **Files**: `src/shared/formatter.js`, `src/shared/constants.js`, `src/onboarding/*`, `tests/formatter.test.js`.
- **Acceptance Criteria**
  - All presets and custom templates sanitize safely and preview live across all platforms.

---

### Milestone 4 — Monochrome Activity Heatmap & Spaced-Repetition Review Queue
**Goal:** Turn the Popup from a passive log into a daily revision companion.

- **Scope**
  - **12-Week Monochrome Activity Heatmap + Streak**:
    - Rendered directly inside the Popup from local sync history across all platforms (zero extra API calls).
    - 4-step monochrome intensity scale matching both Dark Obsidian and Warm Paper themes, with hover/focus date tooltips (`3 solved on Dec 28`) and current/longest streak counters.
  - **Spaced-Repetition Review Queue**:
    - One-click **Flag for Review** toggle on any synced problem (from both the success toast and Popup history rows).
    - Automatic review schedule (`3d` → `7d` → `14d` → `30d` → Mastered) with a dedicated **Review Due** chip/section in the Popup and direct jump link back to the problem URL.
- **Files**: `src/shared/storage.js`, `src/shared/review-scheduler.js`, `src/popup/*`, `src/platforms/shared/widget.js`, `src/platforms/leetcode/content-script.js`, `tests/review-scheduler.test.js`.
- **Acceptance Criteria**
  - Heatmap renders cleanly in both Dark and Light modes and respects `prefers-reduced-motion`.
  - Marking a problem as reviewed advances its next due date cleanly.

---

### Milestone 5 — One-Click Backfill / Import Past Accepted Submissions
**Goal:** Remove switching friction so new users can import their existing solved history into GitHub on day 1.

- **Scope**
  - Dedicated **"Import Past Solutions"** panel in Settings (v1 starting with LeetCode via same-origin tab/GraphQL `submissionList` + `submissionDetails`, extensible to Codeforces `user.status`).
  - Deduplicates against already-synced problems and supports choosing latest accepted per problem.
  - Rate-limited queue (safe pacing to avoid LeetCode/GitHub throttling), live progress bar (`18 / 120 synced`), Pause / Resume / Cancel controls, and batch atomic commits (optionally grouping N problems per commit or 1 commit per problem).
- **Files**: `src/background/backfill-engine.js`, `src/background/service-worker.js`, `src/onboarding/*`, `tests/backfill.test.js`.
- **Acceptance Criteria**
  - Safely handles rate limits (HTTP 429 / 403) with exponential backoff.
  - Can be paused and resumed without duplicate pushes.

---

### Milestone 6 — Expand Platform Roster + Per-Platform Toggles
**Goal:** Broaden coverage to the next highest-demand CP & interview platforms and give users granular control.

- **Scope**
  - **New Platform Adapters** (reusing `editor-bridge.js` + `widget.js`):
    1. **AtCoder** (`atcoder.jp/contests/*/tasks/*`, `/submissions/*`) — capture form submit + live verdict on submissions table.
    2. **CSES** (`cses.fi/problemset/task/*`, `/problemset/result/*`) — capture submit + accepted verdict page.
    3. **Code360 / Coding Ninjas** (`naukri.com/code360/problems/*`) — network hook + Monaco/Ace reader + DOM fallback.
  - **Per-Platform Enable/Disable Toggles** in Settings (so users can turn off sync on platforms they don't use).
  - Fetch matching monochrome SVG marks for new platforms into `src/assets/logos/`.
- **Files**: `src/platforms/atcoder/*`, `src/platforms/cses/*`, `src/platforms/code360/*`, `src/platforms/platform-registry.js`, `src/background/service-worker.js`, `manifest.json`, `src/onboarding/*`, `src/popup/*`.
- **Acceptance Criteria**
  - Every new platform passes syntax checks, manifest validation, and formatter/sync unit tests.
  - Disabling a platform suppresses both auto-push and its floating dock immediately.

---

### Milestone 7 — Brand Rename & Chrome Web Store Launch Readiness
**Goal:** Stand out from existing "CodeSync" extensions and prepare for public release.

- **Scope**
  - Finalize distinctive, collision-free name (e.g. **CommitAC**, **PassCommit**, **JudgeGit**, or user's chosen brand) across `manifest.json`, UI, icons, README, and GitHub repo.
  - Add clean `scripts/package-extension.mjs` to bundle a clean Chrome Web Store `.zip` (excluding `tests/`, `.tastemaker/`, dev scripts).
  - Add `PRIVACY.md` (explicit zero-data-collection policy required for Chrome Web Store review).

---

## Explicitly Out of Scope (For Now)
- **GitLab / Bitbucket providers**: Deferred per product focus on GitHub first.
- **Third-party backend / OAuth relay server**: Keeping 100% client-side PAT architecture for zero-cost reliability and user trust.

## Quality Gates (Every Milestone)
- `npm test` — 100% passing Node unit tests for all new core logic.
- `taste_score.py src` — maintain **`100/100 (A+)`** (anti-slop, motion, coherence, WCAG AA contrast across Dark & Light).
- `node --check` on every `.js` file and full `manifest.json` asset reference verification.
