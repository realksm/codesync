# Privacy Policy for CodeSync

**Effective Date:** December 30, 2026
**Extension:** CodeSync (Chrome Manifest V3 Extension)

CodeSync is built with a strict privacy-first, 100% client-side architecture. Your code, problem history, and GitHub credentials stay on your device and are sent only to GitHub when you sync a solution.

## 1. Zero Telemetry, Zero Analytics, Zero Backend Servers

- **No telemetry or analytics:** CodeSync does not collect usage metrics, behavioral analytics, crash reports, or advertising identifiers.
- **No third-party backend or OAuth relay servers:** CodeSync runs entirely inside your browser. There is no CodeSync server, proxy, or intermediary database that ever receives your source code, GitHub token, or account details.
- **No data sale or sharing:** We do not sell, rent, trade, or transfer any user data to third parties.

*(Note: The extension popup and settings pages load UI typography stylesheets from Google Fonts (`fonts.googleapis.com` and `fonts.gstatic.com`). No source code, GitHub tokens, repository metadata, or submission data are ever included in those font requests.)*

## 2. Data Stored Locally on Your Device

CodeSync uses Chrome's local extension storage (`chrome.storage.local`) and extension-page `localStorage` to operate. None of this data is synced to external servers by CodeSync.

| Storage Key | Location | Purpose |
| --- | --- | --- |
| `codesync_config` | `chrome.storage.local` | Stores your GitHub Personal Access Token (PAT), GitHub username and avatar URL, selected repository (`owner/repo`), target branch, optional base folder, folder template preset, per-platform disable list, and sync preferences (such as Auto-Push, Floating Dock visibility, multiple approaches, README generation, and root README updates). |
| `codesync_history` | `chrome.storage.local` | Stores up to 100 recent sync log entries (platform, problem title, slug, difficulty, language, sync status, commit/solution links, and retry payloads for failed pushes) to power the Popup dashboard, 12-week activity heatmap, and 1-click retry. |
| `codesync_pushed_submissions` | `chrome.storage.local` | Stores up to 500 recent submission identifiers locally to prevent duplicate commits for the same accepted submission. |
| `codesync_reviews` | `chrome.storage.local` | Stores your locally flagged spaced-repetition review items (problem key, title, URL, difficulty, current stage, and next due timestamp for the `3d / 7d / 14d / 30d` schedule) to power the Popup review queue and dock flag button. |
| `codesync_theme` | `chrome.storage.local` and extension `localStorage` | Stores your selected UI color theme (`dark` or `light`) across the Popup and Settings tabs. |

## 3. GitHub Personal Access Token Handling & Isolation

- Your GitHub Personal Access Token (PAT) is stored strictly inside `chrome.storage.local`.
- The token is read exclusively by the extension's background service worker and is transmitted **only** over HTTPS to `https://api.github.com/*`.
- Web pages and injected content scripts on coding platforms **never** receive your GitHub token. The background service worker enforces extension-origin checks on privileged messages and returns only a sanitized public configuration (without the token) to content scripts.

## 4. Permissions & Exact Justification

CodeSync requests only the permissions required to detect accepted solutions and commit them directly to your GitHub repository.

### Extension Permissions

- **`storage`**: Persists your GitHub Personal Access Token, repository settings, sync toggles, theme preference, deduplication IDs, spaced-repetition review items, and local sync history in `chrome.storage.local`.
- **`scripting`**: Injects CodeSync's editor bridge and content scripts into already-open supported coding platform tabs immediately after installation or extension reload (so you do not have to refresh existing problem pages), and runs the user-initiated LeetCode backfill query in a `leetcode.com` tab only when you explicitly click Start Import in Settings.

### Host Permissions

- **`https://api.github.com/*`**: Used exclusively by the background service worker to verify your Personal Access Token, list repositories and branches, optionally create a repository when you request it, and push atomic Git commits containing your accepted solution code and problem `README.md` (plus optional root `README.md` index updates).
- **`https://leetcode.com/*`**: Detects accepted LeetCode submissions, reads the full editor code and problem metadata (title, difficulty, topics, runtime/memory stats, problem statement), supports user-initiated past-submission backfill, and displays the optional floating sync dock.
- **`https://www.geeksforgeeks.org/*`** and **`https://practice.geeksforgeeks.org/*`**: Detects accepted GeeksforGeeks Practice submissions, reads the full editor code and problem metadata, and displays the optional floating sync dock.
- **`https://codeforces.com/*`**: Captures submitted source code and watches live accepted verdicts across Codeforces problemset, contest, gym, and status pages, and displays the optional floating sync dock.
- **`https://www.hackerrank.com/*`**: Detects accepted HackerRank challenge and contest submissions, reads the editor code and challenge metadata, and displays the optional floating sync dock.
- **`https://www.codechef.com/*`**: Detects accepted CodeChef IDE submissions, reads the editor code and problem details, and displays the optional floating sync dock.
- **`https://neetcode.io/*`**: Detects accepted NeetCode submissions, reads the editor code and problem metadata, and displays the optional floating sync dock.
- **`https://takeuforward.org/*`**, **`https://www.takeuforward.org/*`**, and **`https://tuf.plus/*`**: Detects accepted TakeUForward and TUF+ submissions, reads the editor code and problem metadata, and displays the optional floating sync dock.
- **`https://atcoder.jp/*`**: Captures submitted AtCoder code and watches live AC verdicts on contest submission pages, reads problem metadata, and displays the optional floating sync dock.
- **`https://cses.fi/*`**: Captures submitted CSES solutions, reads task metadata and result page verdicts, and displays the optional floating sync dock.
- **`https://www.naukri.com/code360/*`**, **`https://naukri.com/code360/*`**, and **`https://www.codingninjas.com/studio/*`**: Detects accepted Code360 / Coding Ninjas submissions, reads the editor code and problem metadata, and displays the optional floating sync dock.

## 5. How to Clear Your Data & Revoke Access

You have full control over all locally stored data at any time:

1. **Disconnect your GitHub account (removes saved PAT):** Open CodeSync **Settings** -> Step `01 Connect GitHub Account` -> click **Disconnect** -> click **Confirm Disconnect?**. This immediately clears your saved Personal Access Token from `chrome.storage.local` and resets setup status.
2. **Clear local sync history:** Open the CodeSync toolbar **Popup** -> in the **Recent Syncs** header, click **Clear** -> click **Confirm Clear?**. This erases all locally stored sync history entries and any cached retry payloads.
3. **Uninstall the extension:** Go to `chrome://extensions/`, find **CodeSync**, and click **Remove**. Chrome permanently deletes all `chrome.storage.local` and extension `localStorage` data associated with CodeSync.
4. **Revoke your token on GitHub:** You can revoke or delete your Personal Access Token at any time from **GitHub Settings -> Developer settings -> Personal access tokens**.

Commits already pushed to your GitHub repository remain in your repository under your GitHub account settings and are governed by GitHub's own privacy policy.

## 6. Chrome Web Store User Data Policy Compliance

CodeSync's use of information received from Chrome APIs and supported coding platforms adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. Data accessed by CodeSync is used solely to provide the user-requested GitHub synchronization feature and is never transferred to third parties (other than your chosen GitHub repository via `https://api.github.com/*`), used for advertising, or used for profiling.

## 7. Policy Updates & Contact

If this privacy policy changes materially, the updated version will be published in the CodeSync repository (`PRIVACY.md`) with a revised effective date. For privacy questions or security reports, please open an issue on the CodeSync GitHub repository.
