# CodeSync

[![Version](https://img.shields.io/badge/Version-2.0.0-111111?style=flat-square)](#highlights)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-111111?style=flat-square)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Platforms](https://img.shields.io/badge/Platforms-10%20Active-111111?style=flat-square)](#supported-platforms)
[![Dependencies](https://img.shields.io/badge/Build%20Step-Zero%20Dependencies-111111?style=flat-square)](#installation)

A zero-build Manifest V3 Chrome extension that automatically commits your accepted solutions from **LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward, AtCoder, CSES, and Code360** into a GitHub repository of your choice.

## Highlights

- **10 Coding Platforms + Per-Platform Toggles**: Auto-syncs accepted submissions across LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward (including TUF+), AtCoder, CSES, and Code360 / Coding Ninjas, with per-platform enable/disable toggles in Settings and a floating bottom-right dock on problem pages for live verdict status and 1-click manual pushes.
- **Single Atomic Commits & Root Portfolio `README.md`**: Uses the GitHub Git Data API to commit `solution.<ext>`, problem `README.md` (difficulty badge, topics, runtime/memory percentiles, approach notes, and statement), and an auto-updated root `README.md` portfolio dashboard (managed markers preserving custom content) in one commit, with automatic Contents API fallback for empty repositories.
- **Multiple Approaches & Inline Approach Notes**: Enable **Keep Multiple Approaches** to archive additional accepted solutions as `solution-2.<ext>`, `solution-3.<ext>` without overwriting, and attach Time Complexity, Space Complexity, and approach notes directly from the floating dock or post-sync toast.
- **Flexible Folder Templates**: Organize your repo by **Difficulty**, **Topic**, **Flat**, or a **Custom Template** (`{platform}`, `{difficulty}`, `{topic}`, `{id}`, `{slug}`, `{folder}`, `{lang}`) with built-in path-traversal sanitization and a live Git commit tree preview in Settings.
- **12-Week Activity Heatmap & Spaced-Repetition Review Queue**: Track daily solves and current/longest streaks in a monochrome 12-week Popup heatmap, flag tricky problems in 1 click, and review them on a built-in `3d / 7d / 14d / 30d` spaced-repetition schedule.
- **One-Click LeetCode Backfill**: Import past accepted LeetCode submissions from Settings with configurable batch limits, automatic deduplication, rate-limit backoff, and live Pause / Resume / Cancel controls.
- **Full Non-Truncated Code Capture**: Intercepts submission payloads directly and reads full editor buffers across **Monaco, Ace, CodeMirror 5, CodeMirror 6, and `<textarea>`** editors so long solutions are never truncated by virtualized DOM rendering.
- **Dual-Mode Monochrome UI & Privacy-First Packaging**: Ships with Obsidian Dark and Warm Archival Paper Light themes (switchable live from the Popup or Settings header), strict token isolation in `chrome.storage.local` (documented in [PRIVACY.md](PRIVACY.md)), and a zero-dependency Chrome Web Store `.zip` packager (`npm run package`).

## Supported Platforms

| Platform | URL Coverage | Auto-Push on Accepted | Manual Push |
| --- | --- | --- | --- |
| **LeetCode** | `leetcode.com` | Submit/Check + GraphQL + Fallback Watcher | Yes |
| **GeeksforGeeks** | `geeksforgeeks.org/problems/*`, `practice.geeksforgeeks.org/problems/*` | Network Hook + DOM Verdict Fallback | Yes |
| **Codeforces** | `codeforces.com` (Problemset, Contest, Gym, Status/My, Submissions) | Cross-page Submit Capture + Live Verdict Table | Yes |
| **HackerRank** | `hackerrank.com/challenges/*`, `hackerrank.com/contests/*` | REST Polling Hook + DOM Fallback | Yes |
| **CodeChef** | `codechef.com/problems/*`, `/submit/*`, Contest & Practice | IDE API Hook + DOM Fallback | Yes |
| **NeetCode** | `neetcode.io/problems/*` | Submit Hook + DOM Verdict Fallback | Yes |
| **TakeUForward** | `takeuforward.org/*`, `tuf.plus/*` (TUF+ DSA, SQL & Practice) | Submit/Judge Hook + DOM Verdict Fallback | Yes |
| **AtCoder** | `atcoder.jp/contests/*/tasks/*`, `atcoder.jp/contests/*/submissions/*` | Cross-page Form Submit Capture + AC Table Watcher | Yes |
| **CSES** | `cses.fi/problemset/task/*`, `cses.fi/problemset/result/*` | Task Cache + Submit Capture + Result Page Watcher | Yes |
| **Code360** | `naukri.com/code360/*`, `codingninjas.com/studio/*` | Network Submit/Poll Hook + DOM Verdict Fallback | Yes |

## Repository Structure Created by CodeSync

By default, solutions are organized by `[optional-base-folder/]Platform/Difficulty/Problem/` (customizable in Settings to **By Topic**, **Flat**, or any **Custom Template**):

```text
<your-repo>/
├── README.md                                 # Auto-updated portfolio dashboard (optional)
├── LeetCode/Easy/0001-two-sum/
│   ├── solution.py
│   ├── solution-2.py                         # When "Keep Multiple Approaches" is enabled
│   └── README.md
├── GeeksforGeeks/Medium/kadanes-algorithm/
│   ├── solution.cpp
│   └── README.md
├── Codeforces/800/1950A-stair-peak-or-neither/
│   ├── solution.cpp
│   └── README.md
├── HackerRank/Easy/solve-me-first/
│   ├── solution.py
│   └── README.md
├── CodeChef/1000/FLOW001/
│   ├── solution.cpp
│   └── README.md
├── NeetCode/Medium/group-anagrams/
│   ├── solution.py
│   └── README.md
├── TakeUForward/Easy/largest-element/
│   ├── solution.cpp
│   └── README.md
├── AtCoder/200/abc300-b-same-map/
│   ├── solution.cpp
│   └── README.md
├── CSES/Introductory-Problems/1068-weird-algorithm/
│   ├── solution.cpp
│   └── README.md
└── Code360/Medium/subarray-sum/
    ├── solution.java
    └── README.md
```

Solving the same problem in multiple languages (for example, `solution.py` and `solution.cpp`) keeps both files side-by-side inside the same problem folder without overwriting each other.

**Example commit message:**

```text
feat(LeetCode): 0001. Two Sum [Easy] (Python3) - Runtime: 3 ms (92.4%), Memory: 17.8 MB (81.2%)
```

## Installation

No build step or `npm install` is required.

1. Clone this repository:
   ```bash
   git clone https://github.com/realksm/codesync.git
   ```
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `codesync` folder.
5. The **CodeSync Setup** tab opens automatically:
   - Create a GitHub Personal Access Token:
     - **Classic PAT**: select the `repo` scope, or
     - **Fine-grained PAT**: grant **Contents: Read and write** (and **Metadata: Read-only**) on your target repository.
   - Paste the token and click **Verify Token**.
   - Select an existing repository or switch to **Create New Repo** to initialize one immediately.
   - Choose your branch (and optional base folder prefix) and click **Save Configuration**.
6. Submit an accepted solution on any supported platform. CodeSync tracks the verdict and commits automatically.

## Architecture

```text
codesync/
├── manifest.json                       # MV3 manifest (v2.0.0, 10 platforms, MAIN + ISOLATED world scripts)
├── PRIVACY.md                          # Chrome Web Store privacy policy & data-handling disclosures
├── icons/                              # Generated monochrome PNG toolbar icons (16, 32, 48, 128)
├── scripts/
│   ├── generate-icons.mjs              # Zero-dependency PNG icon generator
│   └── package-extension.mjs           # Zero-dependency Chrome Web Store .zip release packager
├── src/
│   ├── assets/logos/                   # Monochrome SVG marks for all 10 platforms + GitHub
│   ├── background/
│   │   ├── github-client.js            # GitHub REST & Git Data API client (atomic commits, listDirectory, fallback)
│   │   ├── sync-engine.js              # Deduplication, folder presets, multiple approaches, notes & root README
│   │   ├── backfill-engine.js          # Rate-limited LeetCode backfill queue with backoff & Pause/Resume/Cancel
│   │   └── service-worker.js           # MV3 worker, origin guard, message router & auto-attach on install/reload
│   ├── platforms/
│   │   ├── platform-registry.js        # Normalized submission contract & 10-platform active registry
│   │   ├── shared/
│   │   │   ├── editor-bridge.js        # Universal MAIN-world reader (Monaco/Ace/CM5/CM6/textarea) & fetch/XHR hook
│   │   │   └── widget.js               # Isolated Shadow DOM dock, toast stack, Add Note popover & Review flag
│   │   ├── leetcode/                   # Submit/check + GraphQL interceptor & backup verdict poller
│   │   ├── geeksforgeeks/              # Practice submit/verdict interceptor + DOM fallback
│   │   ├── codeforces/                 # Form submit capture + cross-page live status table observer
│   │   ├── hackerrank/                 # Challenge REST polling interceptor + metadata fetcher
│   │   ├── codechef/                   # IDE submit/status interceptor + problem API fetcher
│   │   ├── neetcode/                   # Submit-only network hook + Monaco reader + DOM fallback
│   │   ├── takeuforward/               # TUF / TUF+ submit & judge hook + Monaco reader + DOM fallback
│   │   ├── atcoder/                    # Task cache, submit form capture & AC verdict table watcher
│   │   ├── cses/                       # Task cache, submit capture & result page verdict watcher
│   │   └── code360/                    # Network submit/poll hook + DOM verdict fallback
│   ├── onboarding/                     # Setup & settings workbench (templates, multiple approaches, toggles, backfill)
│   ├── popup/                          # Toolbar dashboard (KPIs, 12-week heatmap, review queue, 10-platform filters)
│   └── shared/                         # Constants, languages, formatter, readme-index, review-scheduler, storage, theme
└── tests/                              # Node.js built-in test runner suites (55 tests across 7 files, zero deps)
```

## Adding Another Platform

1. Register the platform metadata in `src/platforms/platform-registry.js`.
2. Add `src/platforms/<platform>/page-interceptor.js` (reusing `src/platforms/shared/editor-bridge.js`) and `src/platforms/<platform>/content-script.js` (reusing `src/platforms/shared/widget.js`).
3. Add the platform's host permissions and content script entries to `manifest.json` and `PLATFORM_INJECTIONS` in `src/background/service-worker.js`.

## Development, Testing & Packaging

Requires Node.js 20+ (uses the built-in `node:test` runner with zero external packages):

```bash
# Run all unit tests (55 tests across 7 suites)
npm test

# Build a clean Chrome Web Store release archive in dist/codesync-v2.0.0.zip
npm run package

# Regenerate extension PNG icons
npm run generate-icons
```

## Privacy

See [PRIVACY.md](PRIVACY.md) for complete details on local storage, GitHub API communication, and zero-telemetry guarantees.
