# CodeSync

[![Version](https://img.shields.io/badge/Version-3.0.2-111111?style=flat-square)](#highlights)
[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-111111?style=flat-square)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Platforms](https://img.shields.io/badge/Platforms-10%20Active-111111?style=flat-square)](#supported-platforms)
[![Dependencies](https://img.shields.io/badge/Build%20Step-Zero%20Dependencies-111111?style=flat-square)](#installation)

A zero-build Manifest V3 Chrome extension that automatically commits your accepted solutions from **LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward, AtCoder, CSES, and Code360** into a GitHub repository of your choice.

## Highlights

- **10 Coding Platforms (All Live-Verified) + Per-Platform Toggles**: Auto-syncs accepted submissions across LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, TakeUForward (including TUF+), AtCoder, CSES, and Code360 / Coding Ninjas, with per-platform enable/disable toggles, smart non-overlapping dock defaults, and a draggable 6-dot floating dock persisted per site.
- **Single Atomic Commits & Root Portfolio `README.md`**: Uses the GitHub Git Data API (inline `POST /git/trees` content with zero blob bursts and a sequential commit queue to prevent multi-tab README races) to commit `solution.<ext>`, problem `README.md`, and an auto-updated root `README.md` portfolio dashboard in one commit, with 1-click **Rebuild Portfolio README** and automatic **Sync** from GitHub README to restore up to 5,000 synced problems locally.
- **Smart Fine-Grained PAT & Zero-Backend GitHub Device Flow**: Connect via Personal Access Token (with Classic vs Fine-Grained detection and non-mutating sole-repo auto-selection) or zero-backend **GitHub OAuth Device Flow** (8-character login code, no backend server or client secret required).
- **Per-Platform Repository / Branch / Base Folder Routing**: Route any platform to a separate repository, branch, or base folder (for example, LeetCode/NeetCode to `dsa-interview` and Codeforces/AtCoder/CSES to `cp-archive`), with live Git commit tree previews and multi-repo README sync.
- **Multiple Approaches & Inline Approach Notes**: Enable **Keep Multiple Approaches** to archive additional accepted solutions as `solution-2.<ext>`, `solution-3.<ext>` without overwriting, and attach Time Complexity, Space Complexity (with 1-click Big-O presets), and approach notes directly from the floating dock, post-sync toast, or Popup search rows.
- **Flexible Folder Templates & Portable Settings**: Organize your repo by **Difficulty**, **Topic**, **Flat**, or a **Custom Template** (`{platform}`, `{difficulty}`, `{topic}`, `{id}`, `{slug}`, `{folder}`, `{lang}`) with live Git commit tree preview, plus 1-click **Export / Import Settings JSON** (excluding your GitHub token).
- **12-Week Activity Heatmap, Popup Search & Spaced-Repetition Review Queue**: Filter synced history by problem ID, title, slug, language, difficulty, or notes; track streaks in a monochrome 12-week Popup heatmap; and review flagged problems on a built-in `3d / 7d / 14d / 30d` schedule.
- **Resumable Multi-Platform Historical Backfill**: Import past accepted submissions from **LeetCode** (browser session), **Codeforces** (by handle), and **AtCoder** (by username) in **Single batch commit** (~10× faster, up to 40 problems per atomic commit) or **1 commit per problem (original solve dates)** mode, with live ETA, `Retry-After` rate-limit recovery, Pause / Resume / Cancel controls, and persistent MV3 checkpoints so closing Settings never loses progress.
- **Full Non-Truncated Code Capture & Stale-Verdict Protection**: Intercepts submission payloads directly, reads full editor buffers across **Monaco, Ace, CodeMirror 5, CodeMirror 6, and `<textarea>`**, and uses diff-only DOM verdict watching so stale Run banners or HTTP 429 throttled submits never false-commit.
- **100% Offline Dual-Mode Monochrome UI & Privacy-First Packaging**: Ships with Obsidian Dark and Warm Archival Paper Light themes, locally bundled `.woff2` fonts (zero external third-party requests), strict token isolation in `chrome.storage.local` (documented in [PRIVACY.md](PRIVACY.md)), and a zero-dependency Chrome Web Store `.zip` packager (`npm run package`).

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

1. Download `codesync-v<version>.zip` from the [latest release](https://github.com/realksm/codesync/releases/latest) and unzip it into a folder you will keep, such as `Documents/codesync`. Chrome runs the extension from that folder, so don't delete it. (Developers can `git clone https://github.com/realksm/codesync.git` instead.)
2. Open Chrome and go to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select that folder (the one containing `manifest.json`).
5. The **CodeSync Setup** tab opens automatically:
   - Connect your GitHub account using either:
     - **GitHub Device Flow** *(1-click)*: click **Sign in with GitHub**, copy the 8-character code, and approve on GitHub (no manual token creation or backend server required), or
     - **Personal Access Token (PAT)**: paste a **Classic PAT** (`repo` scope) or **Fine-grained PAT** (**Contents: Read and write** + **Metadata: Read-only** on your target repository) and click **Verify Token**.
   - Select an existing repository or switch to **Create New Repo** to initialize one immediately.
   - Choose your branch (and optional base folder prefix) and click **Save Configuration**.
6. Submit an accepted solution on any supported platform. CodeSync tracks the verdict and commits automatically.

### Updating

Chrome does not auto-update extensions installed this way, so the CodeSync popup tells you when a new version is available.

1. Download the new zip from the [latest release](https://github.com/realksm/codesync/releases/latest).
2. Replace the contents of your existing CodeSync folder with the new files.
3. Go to `chrome://extensions/` and click the reload icon on CodeSync. Your settings and history are kept.

> **Updating from v3.0.1 or earlier (one time only):** v3.0.2 gives CodeSync a permanent extension ID, so Chrome treats it as a new extension. In the old version's Settings, click **Export Settings JSON**, then remove the old version from `chrome://extensions/`. Load v3.0.2 using the installation steps above, connect GitHub, choose your repository, and click **Import Settings JSON**. **Sync** in the popup restores your solved history from your GitHub README.

## Architecture

```text
codesync/
├── manifest.json                       # MV3 manifest (v3.0.2, 10 platforms, MAIN + ISOLATED world scripts)
├── PRIVACY.md                          # Chrome Web Store privacy policy & data-handling disclosures
├── icons/                              # Generated monochrome PNG toolbar icons (16, 32, 48, 128)
├── scripts/
│   ├── generate-icons.mjs              # Zero-dependency PNG icon generator
│   └── package-extension.mjs           # Zero-dependency Chrome Web Store .zip release packager
├── src/
│   ├── assets/
│   │   ├── fonts/                      # Bundled local WOFF2 subsets (Archivo, IBM Plex Sans/Mono)
│   │   └── logos/                      # Monochrome SVG marks for all 10 platforms + GitHub
│   ├── background/
│   │   ├── github-client.js            # GitHub REST & Git Data API client (inline trees, sole-repo probe, fallback)
│   │   ├── github-device-auth.js       # Zero-backend GitHub OAuth Device Flow client & session manager
│   │   ├── sync-engine.js              # Sequential commit queue, per-platform routing, notes, batch & README sync
│   │   ├── backfill-engine.js          # Resumable rate-limited backfill queue with checkpoints & Retry-After
│   │   ├── multi-platform-backfill.js  # Codeforces & AtCoder historical accepted-submission fetchers & parsers
│   │   ├── leetcode-backfill-runner.js # Unified LeetCode/Codeforces/AtCoder backfill runner & alarm keepalive
│   │   ├── platform-injections.js      # Platform tab auto-injection registry
│   │   └── service-worker.js           # MV3 worker, origin guard & message router
│   ├── platforms/
│   │   ├── platform-registry.js        # Normalized submission contract & 10-platform active registry
│   │   ├── shared/
│   │   │   ├── editor-bridge.js        # Universal MAIN-world reader (Monaco/Ace/CM5/CM6/textarea) & fetch/XHR hook
│   │   │   └── widget.js               # Unified Shadow DOM dock (all 10 platforms), drag, notes, review & diff DOM watcher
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
│   ├── onboarding/                     # Setup & settings workbench (wizard, commit preview, export/import, backfill)
│   ├── popup/                          # Toolbar dashboard (KPIs, search, inline notes, 12-week heatmap, reviews, sync)
│   └── shared/                         # Constants, languages, formatter, readme-index, review-scheduler, storage, theme
└── tests/                              # Node.js built-in test runner suites (zero external dependencies)
```

## Adding Another Platform

1. Register the platform metadata in `src/platforms/platform-registry.js`.
2. Add `src/platforms/<platform>/page-interceptor.js` (reusing `src/platforms/shared/editor-bridge.js`) and `src/platforms/<platform>/content-script.js` (reusing `src/platforms/shared/widget.js`).
3. Add the platform's host permissions and content script entries to `manifest.json` and `PLATFORM_INJECTIONS` in `src/background/platform-injections.js`.

## Development, Testing & Packaging

Requires Node.js 20+ (uses the built-in `node:test` runner with zero external packages):

```bash
# Run all unit tests (zero external dependencies)
npm test

# Build a clean Chrome Web Store release archive in dist/codesync-v3.0.2.zip
npm run package

# Regenerate extension PNG icons
npm run generate-icons
```

## Privacy

See [PRIVACY.md](PRIVACY.md) for complete details on local storage, GitHub API communication, and zero-telemetry guarantees.
