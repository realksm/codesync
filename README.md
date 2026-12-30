# CodeSync

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-111111?style=flat-square)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Platforms](https://img.shields.io/badge/Platforms-7%20Active-111111?style=flat-square)](#supported-platforms)
[![Dependencies](https://img.shields.io/badge/Build%20Step-Zero%20Dependencies-111111?style=flat-square)](#installation)

A zero-build Manifest V3 Chrome extension that automatically commits your accepted solutions from **LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, and TakeUForward** into a GitHub repository of your choice.

## Highlights

- **7 Coding Platforms Out of the Box**: Auto-syncs accepted submissions across LeetCode, GeeksforGeeks, Codeforces, HackerRank, CodeChef, NeetCode, and TakeUForward (including TUF+), plus a floating bottom-right dock on problem pages for live verdict status and 1-click manual pushes.
- **Single Atomic Commits**: Uses the GitHub Git Data API to push both `solution.<ext>` and a generated `README.md` (difficulty badge, topics, runtime/memory percentiles, and problem statement) in one commit, with automatic Contents API fallback for empty repositories.
- **Full Non-Truncated Code Capture**: Intercepts submission payloads directly and reads full editor buffers across **Monaco, Ace, CodeMirror 5, CodeMirror 6, and `<textarea>`** editors so long solutions are never truncated by virtualized DOM rendering.
- **Guided First-Time Setup**: Opens automatically on install to verify your GitHub Personal Access Token, select an existing repository (with search and branch discovery) or create a new private/public repo in one click, and preview the live Git file tree and commit message for each platform.
- **Popup Dashboard**: Displays synced counts (Total, Easy, Medium, Hard) with a proportional difficulty bar, platform filter chips, recent sync history with direct commit links, live toggles, and 1-click retry for failed pushes.
- **Dual-Mode Monochrome UI**: Ships with Obsidian Dark and Warm Archival Paper Light themes (switchable live from the Popup or Settings header) with full keyboard accessibility and reduced-motion support.
- **Token Isolation by Design**: Your GitHub Personal Access Token stays strictly inside `chrome.storage.local` and is sent only to `api.github.com` from the background service worker. Web pages and content scripts never have access to it.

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

## Repository Structure Created by CodeSync

Solutions are organized cleanly by `[optional-base-folder/]Platform/Difficulty/Problem/`:

```text
<your-repo>/
├── LeetCode/Easy/0001-two-sum/
│   ├── solution.py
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
└── TakeUForward/Easy/largest-element/
    ├── solution.cpp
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
├── manifest.json                       # MV3 manifest (MAIN + ISOLATED world scripts, service worker)
├── icons/                              # Generated monochrome PNG toolbar icons (16, 32, 48, 128)
├── scripts/
│   └── generate-icons.mjs              # Zero-dependency PNG icon generator
├── src/
│   ├── assets/logos/                   # Monochrome SVG platform & GitHub marks
│   ├── background/
│   │   ├── github-client.js            # GitHub REST & Git Data API client (atomic commits + fallback)
│   │   ├── sync-engine.js              # Deduplication, concurrent race lock, history & retry orchestration
│   │   └── service-worker.js           # MV3 worker, origin guard, auto-attach on install/reload
│   ├── platforms/
│   │   ├── platform-registry.js        # Normalized submission contract & active platform registry
│   │   ├── shared/
│   │   │   ├── editor-bridge.js        # Universal MAIN-world reader (Monaco/Ace/CM5/CM6/textarea) & fetch/XHR hook
│   │   │   └── widget.js               # Isolated Shadow DOM floating dock, toast stack & SPA router
│   │   ├── leetcode/                   # Submit/check + GraphQL interceptor & backup verdict poller
│   │   ├── geeksforgeeks/              # Practice submit/verdict interceptor + DOM fallback
│   │   ├── codeforces/                 # Form submit capture + cross-page live status table observer
│   │   ├── hackerrank/                 # Challenge REST polling interceptor + metadata fetcher
│   │   ├── codechef/                   # IDE submit/status interceptor + problem API fetcher
│   │   ├── neetcode/                   # Submit-only network hook + Monaco reader + DOM fallback
│   │   └── takeuforward/               # TUF / TUF+ submit & judge hook + Monaco reader + DOM fallback
│   ├── onboarding/                     # First-time setup & settings workbench with live Git preview
│   ├── popup/                          # Toolbar dashboard (KPIs, difficulty bar, filters, history, retry)
│   └── shared/                         # Constants, language mapper, Markdown/README formatter, storage, theme, UI tokens
└── tests/                              # Node.js built-in test runner suites (16 tests, zero dependencies)
```

## Adding Another Platform

1. Register the platform metadata in `src/platforms/platform-registry.js`.
2. Add `src/platforms/<platform>/page-interceptor.js` (reusing `src/platforms/shared/editor-bridge.js`) and `src/platforms/<platform>/content-script.js` (reusing `src/platforms/shared/widget.js`).
3. Add the platform's host permissions and content script entries to `manifest.json` and `PLATFORM_INJECTIONS` in `src/background/service-worker.js`.

## Development & Testing

Requires Node.js 20+ (uses the built-in `node:test` runner with zero external packages):

```bash
# Run all unit tests
npm test

# Regenerate extension PNG icons
npm run generate-icons
```
