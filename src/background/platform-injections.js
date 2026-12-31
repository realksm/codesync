/**
 * Platform tab injection registry for attaching CodeSync content scripts
 * into already-open tabs after install or extension reload.
 */

export const PLATFORM_INJECTIONS = [
  {
    urls: ['https://leetcode.com/*'],
    main: ['src/platforms/leetcode/page-interceptor.js'],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/leetcode/content-script.js',
    ],
  },
  {
    urls: [
      'https://www.geeksforgeeks.org/problems/*',
      'https://practice.geeksforgeeks.org/problems/*',
    ],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/geeksforgeeks/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/geeksforgeeks/content-script.js',
    ],
  },
  {
    urls: ['https://codeforces.com/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/codeforces/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/codeforces/content-script.js',
    ],
  },
  {
    urls: ['https://www.hackerrank.com/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/hackerrank/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/hackerrank/content-script.js',
    ],
  },
  {
    urls: ['https://www.codechef.com/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/codechef/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/codechef/content-script.js',
    ],
  },
  {
    urls: ['https://neetcode.io/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/neetcode/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/neetcode/content-script.js',
    ],
  },
  {
    urls: [
      'https://takeuforward.org/*',
      'https://www.takeuforward.org/*',
      'https://tuf.plus/*',
    ],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/takeuforward/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/takeuforward/content-script.js',
    ],
  },
  {
    urls: ['https://atcoder.jp/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/atcoder/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/atcoder/content-script.js',
    ],
  },
  {
    urls: ['https://cses.fi/*'],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/cses/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/cses/content-script.js',
    ],
  },
  {
    urls: [
      'https://www.naukri.com/code360/*',
      'https://naukri.com/code360/*',
      'https://www.codingninjas.com/studio/*',
    ],
    main: [
      'src/platforms/shared/editor-bridge.js',
      'src/platforms/code360/page-interceptor.js',
    ],
    isolated: [
      'src/platforms/shared/widget.js',
      'src/platforms/code360/content-script.js',
    ],
  },
];

export function attachScriptsToOpenPlatformTabs() {
  if (!chrome.scripting || !chrome.tabs) return;
  for (const entry of PLATFORM_INJECTIONS) {
    chrome.tabs.query({ url: entry.urls }, (tabs) => {
      if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
      for (const tab of tabs) {
        if (!tab.id) continue;
        chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            files: entry.main,
            world: 'MAIN',
          })
          .catch(() => {});
        chrome.scripting
          .executeScript({
            target: { tabId: tab.id },
            files: entry.isolated,
            world: 'ISOLATED',
          })
          .catch(() => {});
      }
    });
  }
}
