# CodeSync — Coding Platforms to GitHub

A zero-build Chrome Extension (Manifest V3) that automatically syncs your accepted coding solutions to a GitHub repository of your choice.

## Features

- **Guided First-Time Setup**: Automatically opens on install to connect your GitHub Personal Access Token, pick an existing repository or create a new private/public repo in one click, choose your branch, and preview the folder structure.
- **Reliable LeetCode Sync**: Intercepts LeetCode's submission and verdict API directly (never truncated by virtualized Monaco editor DOM) and fetches problem metadata (number, title, difficulty, topic tags, statement) from LeetCode's GraphQL endpoint.
- **Auto-Push + Manual Push**: Automatically pushes on **Accepted** submissions, plus provides an isolated Shadow DOM floating **"Push to GitHub"** button on LeetCode problem pages.
- **Single Atomic Commits**: Uses the GitHub Git Data API to commit both `solution.<ext>` and `README.md` in one clean commit (with automatic Contents API fallback for brand-new empty repositories).
- **Popup Dashboard & Retry**: View synced stats (Total / Easy / Medium / Hard), recent sync history with direct commit links, live toggles, and 1-click retry for any failed push.
- **Security First**: Your GitHub Personal Access Token is stored strictly in `chrome.storage.local` and is never exposed to web pages or content scripts.
- **Extensible Platform Architecture**: Ships with first-class LeetCode support in v1 and a clean adapter structure for adding GeeksforGeeks, Codeforces, and more.

## Supported Platforms

| Platform | URL Coverage | Auto-Push on Accepted | Manual Push |
| --- | --- | --- | --- |
| **LeetCode** | `leetcode.com` | Yes (Submit/Check + GraphQL + Fallback) | Yes |
| **GeeksforGeeks** | `geeksforgeeks.org/problems/*`, `practice.geeksforgeeks.org/problems/*` | Yes (Network + DOM Fallback) | Yes |
| **Codeforces** | `codeforces.com` (Problemset, Contest, Gym, Status/My, Submissions) | Yes (Cross-page live verdict sync) | Yes |
| **HackerRank** | `hackerrank.com/challenges/*`, `hackerrank.com/contests/*` | Yes (REST Polling + DOM Fallback) | Yes |
| **CodeChef** | `codechef.com/problems/*`, `/submit/*`, Contest & Practice | Yes (IDE API + DOM Fallback) | Yes |
| **NeetCode** | `neetcode.io/problems/*` | Yes (Network + Submit DOM Fallback) | Yes |

## Repository Layout

Solutions are organized cleanly by `Platform / Difficulty / Problem`:

```text
<your-repo>/
├── LeetCode/Easy/0001-two-sum/
│   ├── solution.py
│   └── README.md
├── GeeksforGeeks/Medium/kadanes-algorithm/
│   ├── solution.cpp
│   └── README.md
├── Codeforces/1200/1950A-stair-peak-or-neither/
│   ├── solution.cpp
│   └── README.md
├── HackerRank/Easy/solve-me-first/
│   ├── solution.py
│   └── README.md
├── CodeChef/1400/FLOW001/
│   ├── solution.cpp
│   └── README.md
└── NeetCode/Medium/group-anagrams/
    ├── solution.py
    └── README.md
```

Solving the same problem in multiple languages (e.g., `solution.py` and `solution.cpp`) keeps both files side-by-side in the same folder.

## Installation (Load Unpacked in Chrome)

1. Open Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked** and select this project folder (`Leetcode to Github`).
4. The **CodeSync Setup** tab will open automatically:
   - Paste a GitHub Personal Access Token:
     - **Classic PAT**: enable `repo` scope, OR
     - **Fine-grained PAT**: grant **Contents: Read and write** (and **Metadata: Read-only**) on your target repository.
   - Click **Verify Token**.
   - Select an existing repository (or switch to **Create New Repo** to create one right away).
   - Click **Save Configuration**.
5. Open any problem on [LeetCode](https://leetcode.com/problemset/) and submit an accepted solution — or click the floating **Push to GitHub** button at the bottom right!

## Extending to Other Platforms (GFG, Codeforces, etc.)

1. Register the platform entry in `src/platforms/platform-registry.js`.
2. Add a platform adapter folder under `src/platforms/<platform>/` that emits a `CODESYNC_SYNC_SUBMISSION` message with the normalized submission payload (`platform`, `problemId`, `problemTitle`, `problemSlug`, `difficulty`, `language`, `code`, `status`).
3. Add the platform's URL match pattern to `host_permissions` and `content_scripts` in `manifest.json`.

## Running Tests

Requires Node.js 20+ (zero external npm dependencies):

```bash
npm test
```
