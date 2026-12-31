# Developing CodeSync

CodeSync is a Manifest V3 Chrome extension in plain JavaScript, with no build step and no dependencies. To run it from source, clone the repository and load its root folder with **Load unpacked** on `chrome://extensions`. For what the extension does, see the [README](README.md).

## Commands

Requires Node.js 20+ (uses the built-in `node:test` runner with zero external packages):

```bash
# Run all unit tests (zero external dependencies)
npm test

# Build the release zip in dist/
npm run package

# Regenerate extension PNG icons
npm run generate-icons

# Rebuild docs/privacy.html after editing PRIVACY.md
npm run build:privacy
```

## Architecture

```text
codesync/
├── manifest.json                       # MV3 manifest (10 platforms, MAIN + ISOLATED world scripts)
├── PRIVACY.md                          # Privacy policy & data-handling disclosures
├── icons/                              # Generated monochrome PNG toolbar icons (16, 32, 48, 128)
├── docs/                               # Landing page served by GitHub Pages, plus README screenshots
├── scripts/
│   ├── build-privacy-page.mjs          # Builds docs/privacy.html from PRIVACY.md
│   ├── generate-icons.mjs              # Zero-dependency PNG icon generator
│   └── package-extension.mjs           # Zero-dependency .zip release packager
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

## Platform coverage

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

## Share images

Both images are drawn from `store-assets/social-preview.html`. After changing it, open it in Chrome with the DevTools device toolbar and capture a screenshot at each size:

- 1280 × 640: `store-assets/social-preview.png`. Upload it on GitHub under **Settings → General → Social preview**.
- 1200 × 630: `docs/assets/img/og.png`. Raise the `?v=` number in `docs/index.html` and `scripts/build-privacy-page.mjs` so sites fetch the new one, then run `npm run build:privacy`.

## Adding another platform

1. Register the platform metadata in `src/platforms/platform-registry.js`.
2. Add `src/platforms/<platform>/page-interceptor.js` (reusing `src/platforms/shared/editor-bridge.js`) and `src/platforms/<platform>/content-script.js` (reusing `src/platforms/shared/widget.js`).
3. Add the platform's host permissions and content script entries to `manifest.json` and `PLATFORM_INJECTIONS` in `src/background/platform-injections.js`.

## How it works

- **Commits:** the GitHub Git Data API writes the solution, the problem README and the root README in one commit. A queue runs commits one at a time, so several open tabs can't overwrite each other's README changes.
- **Code capture:** CodeSync reads the submitted code from the request, or the full editor buffer in Monaco, Ace, CodeMirror 5, CodeMirror 6 and plain text areas.
- **Verdicts:** only a new verdict counts, so an old result still on the page doesn't trigger a commit.
- **Import:** progress is saved as it goes, so closing Settings doesn't lose it. Batch mode puts up to 40 problems in each commit. Rate limits are handled by waiting as long as the site asks.
- **Sign-in:** GitHub Device Flow needs no server or client secret. For a fine-grained token, CodeSync checks which repositories it can write to without changing them, and selects the repository for you if there is only one.
