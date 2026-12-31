import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { syncSubmission } from '../src/background/sync-engine.js';
import { computeStats, getHistory, saveConfig } from '../src/shared/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

/**
 * Lightweight browser DOM + Window + Fetch + XHR sandbox for running
 * real MV3 classic IIFE page-interceptor and content-script adapters in Node.
 */
function createBrowserEnv({
  url = 'https://example.com/',
  queryMap = {},
  queryAllMap = {},
  byIdMap = {},
  monaco = null,
  bodyInnerText = '',
  fetchImpl = null,
  debug = false,
} = {}) {
  const parsedUrl = new URL(url);
  const postedMessages = [];
  const windowListeners = new Map();
  const docListeners = new Map();
  const storageMap = new Map();
  const sessionMap = new Map();
  const consoleLogs = [];

  if (debug) storageMap.set('codesync_debug', '1');

  class MockElement {
    constructor(props = {}) {
      this.nodeType = 1;
      this.id = props.id ?? '';
      this.tagName = (props.tagName || 'DIV').toUpperCase();
      this.textContent = props.textContent ?? '';
      this.innerText = props.innerText ?? this.textContent;
      this.innerHTML = props.innerHTML ?? '';
      this.value = props.value ?? '';
      this.href = props.href ?? '';
      this.action = props.action ?? '';
      this.type = props.type ?? '';
      this.files = props.files ?? [];
      this.options = props.options ?? [];
      this.selectedIndex = props.selectedIndex ?? (this.options.length > 0 ? 0 : -1);
      this.children = props.children ?? [];
      this.env = props.env ?? null;
      this.CodeMirror = props.CodeMirror ?? null;
      this.cmView = props.cmView ?? null;
      this._attrs = { ...(props.attrs || {}) };
      this._classes = new Set(props.classes || []);
      this._qs = props.qs || {};
      this._qsa = props.qsa || {};
      this.classList = {
        contains: (c) => this._classes.has(c),
        add: (c) => this._classes.add(c),
        remove: (c) => this._classes.delete(c),
      };
    }

    getAttribute(name) {
      if (name === 'href' && this.href) return this.href;
      if (name === 'action' && this.action) return this.action;
      return this._attrs[name] ?? this._attrs[name.toLowerCase()] ?? null;
    }

    matches(sel) {
      if (sel.includes('/submit')) return (this.action || '').includes('/submit');
      return false;
    }

    closest(sel) {
      if (sel === 'button' && this.tagName === 'BUTTON') return this;
      if (sel.includes('#submit') && this.id === 'submit') return this;
      return this._qs[sel] || null;
    }

    querySelector(sel) {
      for (const part of sel.split(',').map((s) => s.trim())) {
        if (this._qs[part]) return this._qs[part];
      }
      return this._qs[sel] || null;
    }

    querySelectorAll(sel) {
      for (const part of sel.split(',').map((s) => s.trim())) {
        if (this._qsa[part]) return this._qsa[part];
      }
      return this._qsa[sel] || [];
    }

    cloneNode() {
      return new MockElement({
        tagName: this.tagName,
        textContent: this.textContent,
        innerHTML: this.innerHTML,
        qs: this._qs,
        qsa: this._qsa,
      });
    }

    remove() {}
  }

  class MockHTMLFormElement extends MockElement {
    constructor(props = {}) {
      super({ ...props, tagName: 'FORM' });
    }
  }

  class MockHTMLInputElement extends MockElement {
    constructor(props = {}) {
      super({ ...props, tagName: 'INPUT' });
    }
  }

  class MockXMLHttpRequest {
    open() {}
    send() {}
    addEventListener() {}
  }

  const observers = [];
  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
    trigger(mutations) {
      this._cb(mutations);
    }
  }

  const makeStorage = (map) => ({
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  });

  const documentObj = {
    title: '',
    body: { innerText: bodyInnerText, textContent: bodyInnerText },
    documentElement: { appendChild() {} },
    querySelector(sel) {
      if (queryMap[sel]) return queryMap[sel];
      for (const part of sel.split(',').map((s) => s.trim())) {
        if (queryMap[part]) return queryMap[part];
      }
      return null;
    },
    querySelectorAll(sel) {
      if (queryAllMap[sel]) return queryAllMap[sel];
      for (const part of sel.split(',').map((s) => s.trim())) {
        if (queryAllMap[part]) return queryAllMap[part];
      }
      return [];
    },
    getElementById(id) {
      return byIdMap[id] || null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent(type, eventObj) {
      for (const fn of docListeners.get(type) || []) {
        fn(eventObj);
      }
    },
  };

  const baseFetch =
    fetchImpl ||
    (async () => ({
      ok: true,
      status: 200,
      clone() {
        return this;
      },
      text: async () => '{}',
      json: async () => ({}),
    }));

  const win = {
    location: {
      href: parsedUrl.href,
      origin: parsedUrl.origin,
      hostname: parsedUrl.hostname,
      pathname: parsedUrl.pathname,
    },
    document: documentObj,
    localStorage: makeStorage(storageMap),
    sessionStorage: makeStorage(sessionMap),
    monaco,
    fetch: baseFetch,
    URL,
    URLSearchParams,
    Request: class MockRequest {},
    Element: MockElement,
    HTMLFormElement: MockHTMLFormElement,
    HTMLInputElement: MockHTMLInputElement,
    XMLHttpRequest: MockXMLHttpRequest,
    MutationObserver: MockMutationObserver,
    DOMParser: class MockDOMParser {
      parseFromString() {
        return documentObj;
      }
    },
    console: {
      log: (...args) => consoleLogs.push(args),
      warn: (...args) => consoleLogs.push(args),
      error: (...args) => consoleLogs.push(args),
    },
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    postMessage(data) {
      postedMessages.push(data);
      for (const fn of windowListeners.get('message') || []) {
        fn({ source: win, data });
      }
    },
  };
  win.window = win;
  win.self = win;
  win.globalThis = win;

  const context = vm.createContext(win);

  function loadScript(relPath) {
    const src = readRepoFile(relPath);
    vm.runInContext(src, context, { filename: relPath });
  }

  async function flushMicrotasks(ticks = 6) {
    for (let i = 0; i < ticks; i++) {
      await Promise.resolve();
    }
  }

  return {
    win,
    document: documentObj,
    context,
    MockElement,
    MockHTMLFormElement,
    MockHTMLInputElement,
    postedMessages,
    consoleLogs,
    sessionMap,
    storageMap,
    observers,
    loadScript,
    flushMicrotasks,
  };
}

function makeMockJsonFetch(responder) {
  return async (url, init = {}) => {
    const out = await responder(String(url), init);
    const status = out?.status ?? 200;
    const bodyStr = typeof out?.body === 'string' ? out.body : JSON.stringify(out?.body ?? {});
    const res = {
      ok: status >= 200 && status < 300,
      status,
      clone() {
        return {
          text: async () => bodyStr,
          json: async () => JSON.parse(bodyStr),
        };
      },
      text: async () => bodyStr,
      json: async () => JSON.parse(bodyStr),
    };
    return res;
  };
}

function attachMockWidget(env) {
  const syncedPayloads = [];
  let createdConfig = null;
  let editorResponse = { code: '', language: '' };
  env.win.CodeSyncWidget = {
    create(cfg) {
      createdConfig = cfg;
      const widget = {
        performSync: async (payload) => {
          syncedPayloads.push(payload);
          return { ok: true };
        },
        requestEditorCode: async () => editorResponse,
        showToast: () => {},
        setWaiting: () => {},
        renderDock: () => {},
        debug: () => {},
        isDisabled: () => false,
        createDomVerdictWatcher: ({ isAcceptedText, isNegativeText, selector = 'div', onAccepted }) => {
          let armed = false;
          let stale = new WeakSet();
          const negRe = /\b(too frequently|try again|please wait|rate limit|throttl|wrong answer|time limit|runtime error|compilation error|failed)\b/i;
          const matchesAcc = (el) => {
            if (!el || el.nodeType !== 1) return false;
            const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
            return Boolean(t && isAcceptedText(t, el));
          };
          const obs = new env.win.MutationObserver((mutations) => {
            if (!armed) return;
            for (const m of mutations || []) {
              for (const node of m.addedNodes || []) {
                if (!node || node.nodeType !== 1 || stale.has(node)) continue;
                const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
                if ((isNegativeText && isNegativeText(txt)) || negRe.test(txt)) {
                  armed = false;
                  return;
                }
                if (matchesAcc(node)) {
                  armed = false;
                  onAccepted?.();
                  return;
                }
              }
            }
          });
          obs.observe(env.document.body, { childList: true, subtree: true });
          return {
            arm() {
              stale = new WeakSet();
              for (const el of env.document.querySelectorAll(selector)) {
                if (matchesAcc(el)) stale.add(el);
              }
              armed = true;
            },
            disarm() {
              armed = false;
            },
            isArmed: () => armed,
          };
        },
      };
      env.win.addEventListener('message', (event) => {
        const msg = event.data;
        if (msg && msg.source === cfg.pageSource && typeof cfg.onPageMessage === 'function') {
          cfg.onPageMessage(msg);
        }
      });
      return widget;
    },
  };
  return {
    syncedPayloads,
    getConfig: () => createdConfig,
    setEditorResponse: (val) => {
      editorResponse = val;
    },
  };
}

test('editor-bridge reads Monaco (preferring code model over plaintext/json), Ace, CodeMirror 5/6, Textarea, and gates debug logs', () => {
  const env = createBrowserEnv({
    monaco: {
      editor: {
        getModels: () => [
          { getValue: () => '{"a":1}', getLanguageId: () => 'json' },
          { getValue: () => 'def solve(): return 1', getLanguageId: () => 'python' },
          { getValue: () => 'console output', getLanguageId: () => 'plaintext' },
        ],
      },
    },
    debug: false,
  });
  env.loadScript('src/platforms/shared/editor-bridge.js');

  const utils = env.win.CodeSyncPageUtils;
  const monacoRead = utils.readEditorCode();
  assert.equal(monacoRead.editor, 'monaco');
  assert.equal(monacoRead.language, 'python');
  assert.equal(monacoRead.code, 'def solve(): return 1');

  // Debug disabled by default -> no console logs
  utils.debug('test', 'should not log');
  assert.equal(env.consoleLogs.length, 0);
  env.storageMap.set('codesync_debug', '1');
  utils.debug('test', 'should log');
  assert.equal(env.consoleLogs.length, 1);

  // Ace fallback when Monaco absent
  const aceEnv = createBrowserEnv({
    queryMap: {
      '.ace_editor': {
        env: {
          editor: {
            getValue: () => 'int main() { return 0; }',
            session: { getMode: () => ({ $id: 'ace/mode/c_cpp' }) },
          },
        },
      },
    },
  });
  aceEnv.loadScript('src/platforms/shared/editor-bridge.js');
  const aceRead = aceEnv.win.CodeSyncPageUtils.readEditorCode();
  assert.equal(aceRead.editor, 'ace');
  assert.equal(aceRead.language, 'c_cpp');
  assert.match(aceRead.code, /int main/);

  // parseBodySafe handles both JSON and form-urlencoded
  assert.deepEqual({ ...utils.parseBodySafe('{"a":1}') }, { a: 1 });
  assert.deepEqual({ ...utils.parseBodySafe('language=116&problemCode=FLOW001') }, {
    language: '116',
    problemCode: 'FLOW001',
  });
});

test('LeetCode interceptor captures submit + Accepted check, ignores WA/PENDING, and deduplicates', async () => {
  const env = createBrowserEnv({
    url: 'https://leetcode.com/problems/two-sum/description/',
    fetchImpl: makeMockJsonFetch((url) => {
      if (url.includes('/submit/')) return { body: { submission_id: 777111 } };
      if (url.includes('/777111/check/')) {
        return {
          body: {
            state: 'SUCCESS',
            status_code: 10,
            status_msg: 'Accepted',
            submission_id: '777111',
            pretty_lang: 'Python3',
            status_runtime: '2 ms',
            runtime_percentile: 98.1,
            status_memory: '17.2 MB',
            memory_percentile: 85.4,
          },
        };
      }
      if (url.includes('/777222/check/')) {
        return { body: { state: 'SUCCESS', status_code: 11, status_msg: 'Wrong Answer', submission_id: '777222' } };
      }
      return { body: {} };
    }),
  });
  env.loadScript('src/platforms/leetcode/page-interceptor.js');

  await env.win.fetch('https://leetcode.com/problems/two-sum/submit/', {
    method: 'POST',
    body: JSON.stringify({ typed_code: 'class Solution: pass', lang: 'python3', question_id: '1' }),
  });
  await env.flushMicrotasks();

  await env.win.fetch('https://leetcode.com/submissions/detail/777111/check/');
  await env.win.fetch('https://leetcode.com/submissions/detail/777111/check/'); // duplicate poll
  await env.win.fetch('https://leetcode.com/submissions/detail/777222/check/');
  await env.flushMicrotasks();

  const accepted = env.postedMessages.filter((m) => m.type === 'SUBMISSION_ACCEPTED');
  const failed = env.postedMessages.filter((m) => m.type === 'SUBMISSION_FAILED');
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].payload.submissionId, '777111');
  assert.equal(accepted[0].payload.code, 'class Solution: pass');
  assert.equal(accepted[0].payload.language, 'Python3');
  assert.equal(failed.length, 1);
});

test('GeeksforGeeks adapter handles relative submit URLs, ignores compile runs, and parses spaceless Difficulty: BasicAccuracy', async () => {
  const env = createBrowserEnv({
    url: 'https://www.geeksforgeeks.org/problems/value-equal-to-index-value1330/1',
    queryMap: {
      'h3[class*="g-m-0"]': { textContent: 'Value Equal to Position' },
      '[class*="problems_header_description"]': {
        innerText: 'Difficulty: BasicAccuracy: 54.83%Submissions: 253K+Points: 1Average Time: 20m',
      },
      '[class*="problems_problem_content"]': { innerHTML: '<p>Given an array arr.</p>' },
    },
    fetchImpl: makeMockJsonFetch((url) => {
      if (url.includes('/compile/')) return { body: { status: 'SUCCESS', compResult: 'S' } };
      if (url.includes('/submit/')) return { body: { submission_id: 'gfg-901' } };
      if (url.includes('/submission/result')) {
        return {
          body: {
            results: {
              submission_id: 'gfg-901',
              status: 'SUCCESS',
              compResult: 'S',
              message: 'Problem Solved Successfully',
              time_taken: '0.12',
            },
          },
        };
      }
      return { body: {} };
    }),
  });
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/geeksforgeeks/page-interceptor.js');
  env.loadScript('src/platforms/geeksforgeeks/content-script.js');

  // Relative compile URL must NOT trigger sync
  await env.win.fetch('/problems/compile/', { method: 'POST', body: JSON.stringify({ code: 'x' }) });
  // Relative submit URL MUST be intercepted
  await env.win.fetch('/problems/value-equal-to-index-value1330/submit/', {
    method: 'POST',
    body: JSON.stringify({ code: 'class Solution {}', language: 'cpp' }),
  });
  await env.win.fetch('https://practiceapi.geeksforgeeks.org/api/v1/submission/result/gfg-901/');
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].difficulty, 'Basic');
  assert.equal(widgetHook.syncedPayloads[0].problemTitle, 'Value Equal to Position');
  assert.equal(widgetHook.syncedPayloads[0].language, 'cpp');
});

test('Codeforces adapter captures file-upload submit intent and parses Accepted status row cleanly', async () => {
  const env = createBrowserEnv({
    url: 'https://codeforces.com/problemset/problem/4/A',
  });
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/codeforces/page-interceptor.js');

  const langSelect = new env.MockElement({
    tagName: 'SELECT',
    options: [{ text: 'GNU G++20 (64 bit, winlibs)' }],
    selectedIndex: 0,
  });
  const form = new env.MockHTMLFormElement({
    action: '/problemset/submit',
    classes: ['submit-form'],
    qs: { 'select[name="programTypeId"]': langSelect },
  });
  env.document.dispatchEvent('submit', { target: form });

  // Pending record should be saved even with empty textarea (file upload case)
  const pending = JSON.parse(env.sessionMap.get('codesync_cf_pending') || 'null');
  assert.ok(pending);
  assert.equal(pending.problemKey, '4A');

  // Now simulate landing on /contest/4/my with an Accepted row
  const statusRow = new env.MockElement({
    attrs: { 'data-submission-id': '300123456' },
    qs: {
      '.submissionVerdictWrapper': new env.MockElement({
        attrs: { submissionverdict: 'OK' },
        textContent: 'Accepted',
      }),
      'td.status-party-cell a': new env.MockElement({ textContent: 'realksm' }),
      'a[href*="/problem/"]': new env.MockElement({
        href: 'https://codeforces.com/contest/4/problem/A',
        textContent: 'A - Watermelon',
      }),
    },
    qsa: {
      td: [
        new env.MockElement({ textContent: '300123456' }),
        new env.MockElement({ textContent: 'now' }),
        new env.MockElement({ textContent: 'realksm' }),
        new env.MockElement({
          qs: { 'a[href*="/problem/"]': new env.MockElement({ href: 'https://codeforces.com/contest/4/problem/A' }) },
        }),
        new env.MockElement({ textContent: 'GNU G++20' }),
        new env.MockElement({ textContent: 'Accepted' }),
        new env.MockElement({ textContent: '62 ms' }),
        new env.MockElement({ textContent: '100 KB' }),
      ],
    },
  });

  const statusEnv = createBrowserEnv({
    url: 'https://codeforces.com/contest/4/my',
    queryMap: {
      'table.status-frame-datatable': statusRow,
      'table.status-frame-datatable tr[data-submission-id]': statusRow,
      '.problem-statement .header .title': new env.MockElement({ textContent: 'A. Watermelon' }),
      '.problem-statement': new env.MockElement({ innerHTML: '<p>Watermelon</p>' }),
    },
    queryAllMap: {
      'table.status-frame-datatable tr[data-submission-id]': [statusRow],
      '.tag-box': [
        new env.MockElement({ textContent: 'brute force' }),
        new env.MockElement({ textContent: '*800' }),
      ],
    },
    byIdMap: {
      'program-source-text': new env.MockElement({ textContent: '#include <iostream>\nint main(){return 0;}' }),
    },
    fetchImpl: makeMockJsonFetch(() => ({ body: '<html></html>' })),
  });
  statusEnv.sessionMap.set('codesync_cf_pending', env.sessionMap.get('codesync_cf_pending'));
  const widgetHook = attachMockWidget(statusEnv);
  statusEnv.loadScript('src/platforms/codeforces/content-script.js');
  await statusEnv.flushMicrotasks(12);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].problemId, '4A');
  assert.equal(widgetHook.syncedPayloads[0].difficulty, '800');
  assert.equal(widgetHook.syncedPayloads[0].runtime, '62 ms');
  assert.equal(widgetHook.syncedPayloads[0].memory, '100 KB');
  assert.match(widgetHook.syncedPayloads[0].code, /int main/);
});

test('HackerRank interceptor captures submit + Accepted poll and ignores queued / stale submissions', async () => {
  const env = createBrowserEnv({
    url: 'https://www.hackerrank.com/challenges/solve-me-first/problem',
    fetchImpl: makeMockJsonFetch((url, init) => {
      if (init.method === 'POST' && url.endsWith('/submissions')) {
        return { body: { model: { id: 5551 } } };
      }
      if (url.endsWith('/submissions/5551')) {
        return { body: { model: { id: 5551, status: 'Accepted', status_code: 2, score: 1, in_queue: false, language: 'python3', code: 'print(a+b)' } } };
      }
      if (url.endsWith('/submissions/1111')) {
        // Stale old submission viewed on Submissions tab
        return { body: { model: { id: 1111, status: 'Accepted', status_code: 2, score: 1, created_at: 1600000000 } } };
      }
      return { body: {} };
    }),
  });
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/hackerrank/page-interceptor.js');

  await env.win.fetch('https://www.hackerrank.com/rest/contests/master/challenges/solve-me-first/submissions', {
    method: 'POST',
    body: JSON.stringify({ code: 'print(a+b)', language: 'python3' }),
  });
  await env.win.fetch('https://www.hackerrank.com/rest/contests/master/challenges/solve-me-first/submissions/5551');
  await env.win.fetch('https://www.hackerrank.com/rest/contests/master/challenges/solve-me-first/submissions/1111');
  await env.flushMicrotasks();

  const accepted = env.postedMessages.filter((m) => m.type === 'SUBMISSION_ACCEPTED');
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].payload.submissionId, '5551');
  assert.equal(accepted[0].payload.problemSlug, 'solve-me-first');
});

test('CodeChef interceptor maps numeric language IDs (116 -> Python3) and content script parses #problem-statement h3', async () => {
  const env = createBrowserEnv({
    url: 'https://www.codechef.com/problems/FLOW001',
    queryMap: {
      '#problem-statement h3': { textContent: 'Add Two Numbers' },
      '[class*="difficulty-ratings"]': { textContent: 'Difficulty:400' },
      '#problem-statement': { innerHTML: '<p>Add A and B</p>' },
    },
    fetchImpl: makeMockJsonFetch((url, init) => {
      if (init.method === 'POST' && url.includes('/api/ide/submit')) {
        return { body: { upid: 'cc-42' } };
      }
      if (url.includes('/api/ide/submit')) {
        return { body: { upid: 'cc-42', result_code: 'accepted', time: '0.01', memory: '9.4' } };
      }
      return { status: 500, body: {} };
    }),
  });
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/codechef/page-interceptor.js');
  env.loadScript('src/platforms/codechef/content-script.js');

  await env.win.fetch('https://www.codechef.com/api/ide/submit', {
    method: 'POST',
    body: 'problemCode=FLOW001&language=116&sourceCode=print(1)',
  });
  await env.win.fetch('https://www.codechef.com/api/ide/submit?solution_id=cc-42');
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].language, 'Python3');
  assert.equal(widgetHook.syncedPayloads[0].problemTitle, 'Add Two Numbers');
  assert.equal(widgetHook.syncedPayloads[0].difficulty, '400');
});

test('NeetCode adapter handles /problems/<slug>/question, Firebase callable payload, and .app-difficulty-badge', async () => {
  const env = createBrowserEnv({
    url: 'https://neetcode.io/problems/duplicate-integer/question',
    queryMap: {
      'h1': { textContent: 'Contains Duplicate' },
      '.app-difficulty-badge': { textContent: 'Easy' },
      'button[aria-label^="Language:"]': { textContent: 'Python' },
      '.my-article-component-container': { innerHTML: '<p>Check duplicates.</p>' },
    },
    fetchImpl: makeMockJsonFetch(() => ({
      body: { result: { accepted: true } },
    })),
  });
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/neetcode/page-interceptor.js');
  env.loadScript('src/platforms/neetcode/content-script.js');

  await env.win.fetch('https://us-central1-neetcode-dd170.cloudfunctions.net/executeCodeFunction', {
    method: 'POST',
    body: JSON.stringify({ data: { sourceCode: 'class Solution: pass', isSubmit: true, language: 'python' } }),
  });
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].problemSlug, 'duplicate-integer');
  assert.equal(widgetHook.syncedPayloads[0].difficulty, 'Easy');
  assert.equal(widgetHook.syncedPayloads[0].language, 'python');
});

test('TakeUForward adapter recognizes live /practice/dsa/<slug> route, extracts problemId, and maps Judge0 lang ID', async () => {
  const env = createBrowserEnv({
    url: 'https://takeuforward.org/practice/dsa/largest-element',
    queryMap: {
      'h1[class*="ProblemPanel"][class*="title"]': { textContent: '702. Largest Element' },
      'button[aria-label="Programming language"]': { textContent: 'Python3' },
      '[class*="ProblemTabset"] main': { innerHTML: '<p>Find largest element.</p>' },
    },
    fetchImpl: makeMockJsonFetch((url) => {
      if (url.includes('/run')) return { body: { accepted: true } };
      if (url.includes('/submit')) {
        return { body: { data: { submissionId: 'tuf-702', status: { id: 3, description: 'Accepted' } } } };
      }
      return { body: {} };
    }),
  });
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/takeuforward/page-interceptor.js');
  env.loadScript('src/platforms/takeuforward/content-script.js');

  assert.equal(widgetHook.getConfig().isProblemPage(), true);
  assert.equal(widgetHook.getConfig().getProblemSlug(), 'largest-element');

  // Run-only endpoint must be ignored
  await env.win.fetch('https://takeuforward.org/api/v1/run', {
    method: 'POST',
    body: JSON.stringify({ code: 'x', language_id: 71 }),
  });
  // Submit endpoint must sync
  await env.win.fetch('https://takeuforward.org/api/v1/submit', {
    method: 'POST',
    body: JSON.stringify({ code: 'def largest(a): return max(a)', language_id: 71 }),
  });
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].problemId, '702');
  assert.equal(widgetHook.syncedPayloads[0].problemTitle, 'Largest Element');
  assert.equal(widgetHook.syncedPayloads[0].language, 'Python3');
});

test('AtCoder adapter detects live AC badge on /submissions/me and extracts Score difficulty', async () => {
  const row = new envMockAtCoderRow();
  function envMockAtCoderRow() {
    const tmp = createBrowserEnv();
    return new tmp.MockElement({
      qs: {
        'a.submission-details-link': new tmp.MockElement({ href: '/contests/abc086/submissions/98765' }),
        'a[href*="/tasks/"]': new tmp.MockElement({ href: 'https://atcoder.jp/contests/abc086/tasks/abc086_a' }),
      },
      qsa: {
        'a[href*="/submissions/"]': [new tmp.MockElement({ href: '/contests/abc086/submissions/98765' })],
        'span.label-success': [new tmp.MockElement({ textContent: 'AC' })],
        td: [
          new tmp.MockElement({ textContent: '2026-12-31' }),
          new tmp.MockElement({ textContent: 'A - Product' }),
          new tmp.MockElement({ textContent: 'realksm' }),
          new tmp.MockElement({ textContent: 'C++ 20 (gcc 12.2)' }),
          new tmp.MockElement({ textContent: '100' }),
          new tmp.MockElement({ textContent: '120 Byte' }),
          new tmp.MockElement({ textContent: 'AC' }),
          new tmp.MockElement({ textContent: '2 ms' }),
          new tmp.MockElement({ textContent: '3600 KB' }),
        ],
      },
    });
  }

  const env = createBrowserEnv({
    url: 'https://atcoder.jp/contests/abc086/submissions/me',
    queryMap: {
      'table.table': row,
      '#main-container span.h2': new (createBrowserEnv().MockElement)({ textContent: 'A - Product' }),
      '#task-statement .lang-en': new (createBrowserEnv().MockElement)({
        textContent: 'Score : 100 points',
        innerHTML: '<p>Score : 100 points</p>',
      }),
    },
    queryAllMap: {
      'table.table tbody tr': [row],
    },
    fetchImpl: makeMockJsonFetch(() => ({ body: '<html></html>' })),
  });
  env.sessionMap.set(
    'codesync_atcoder_pending',
    JSON.stringify({
      code: 'int main(){return 0;}',
      language: 'C++ 20 (gcc 12.2)',
      contestId: 'abc086',
      taskId: 'abc086_a',
      submittedAt: Date.now(),
    })
  );
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/atcoder/content-script.js');
  await env.flushMicrotasks(12);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].problemId, 'abc086_a');
  assert.equal(widgetHook.syncedPayloads[0].problemTitle, 'Product');
  assert.equal(widgetHook.syncedPayloads[0].difficulty, '100');
  assert.equal(widgetHook.syncedPayloads[0].runtime, '2 ms');
});

test('CSES adapter detects ACCEPTED on /problemset/result/<id>/ and reads <pre> code and peak runtime', async () => {
  const helper = createBrowserEnv();
  const makeRow = (c0, c1) =>
    new helper.MockElement({
      qsa: {
        'th, td': [
          new helper.MockElement({ textContent: c0 }),
          c1 instanceof helper.MockElement ? c1 : new helper.MockElement({ textContent: c1 }),
        ],
      },
    });

  const taskCell = new helper.MockElement({
    textContent: 'Weird Algorithm',
    qs: {
      'a[href*="/problemset/task/"]': new helper.MockElement({ href: 'https://cses.fi/problemset/task/1068' }),
    },
  });

  const env = createBrowserEnv({
    url: 'https://cses.fi/problemset/result/55555/',
    queryMap: {
      '.title-block h1': new helper.MockElement({ textContent: 'Weird Algorithm' }),
      '.content .md': new helper.MockElement({ innerHTML: '<p>Consider an algorithm...</p>' }),
    },
    queryAllMap: {
      'table.summary-table tr': [
        makeRow('Task', taskCell),
        makeRow('Language', 'C++20'),
        makeRow('Result', 'ACCEPTED'),
        makeRow('Test 1', '0.04 s'),
      ],
      'pre.linenums': [new helper.MockElement({ textContent: '#include <bits/stdc++.h>\nint main(){}' })],
      '.nav.sidebar h4': [new helper.MockElement({ textContent: 'Introductory Problems' })],
    },
    fetchImpl: makeMockJsonFetch(() => ({ body: '<html></html>' })),
  });
  env.sessionMap.set(
    'codesync_cses_pending',
    JSON.stringify({ code: '', language: 'C++20', taskId: '1068', submittedAt: Date.now() })
  );
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/cses/content-script.js');
  await env.flushMicrotasks(12);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].problemId, '1068');
  assert.equal(widgetHook.syncedPayloads[0].problemTitle, 'Weird Algorithm');
  assert.equal(widgetHook.syncedPayloads[0].difficulty, 'Introductory Problems');
  assert.equal(widgetHook.syncedPayloads[0].runtime, '0.04 s');
  assert.match(widgetHook.syncedPayloads[0].code, /bits\/stdc\+\+/);
});

test('Code360 adapter handles relative API submit URLs, ignores run/all_submissions, and reads .difficulty-level', async () => {
  const env = createBrowserEnv({
    url: 'https://www.naukri.com/code360/problems/largest-element-in-the-array_5026279',
    queryMap: {
      'h1[class*="problem"]': { textContent: 'Largest Element in the Array' },
      'mat-select.language-select': { textContent: 'C++ (g++ 5.4)' },
      '[class*="problem-description"]': { innerHTML: '<p>Find largest element.</p>' },
    },
    queryAllMap: {
      '.difficulty-level': [{ textContent: 'Easy' }],
    },
    fetchImpl: makeMockJsonFetch((url) => {
      if (url.includes('/run')) return { body: { data: { verdict: 'accepted' } } };
      if (url.includes('/submit')) return { body: { data: { submission_id: 'c360-99' } } };
      if (url.includes('/submission/c360-99')) {
        return { body: { data: { submission_id: 'c360-99', verdict: 'Accepted', execution_time: '15 ms' } } };
      }
      return { body: {} };
    }),
  });
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/code360/page-interceptor.js');
  env.loadScript('src/platforms/code360/content-script.js');

  await env.win.fetch('/code360/api/v3/problems/run', { method: 'POST', body: JSON.stringify({ code: 'x' }) });
  await env.win.fetch('/code360/api/v3/problems/submit', {
    method: 'POST',
    body: JSON.stringify({ code: 'int largest(vector<int>& a){return a[0];}', language: 'C++' }),
  });
  await env.win.fetch('/code360/api/v3/submission/c360-99');
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].problemId, '5026279');
  assert.equal(widgetHook.syncedPayloads[0].difficulty, 'Easy');
  assert.equal(widgetHook.syncedPayloads[0].runtime, '15 ms');
});

test('End-to-end syncSubmission pipeline succeeds cleanly across all 10 platforms with distinct paths and root README index', async () => {
  const store = new Map();
  const storageArea = {
    async get(key) {
      return store.has(key) ? { [key]: store.get(key) } : {};
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) store.set(k, structuredClone(v));
    },
  };

  await saveConfig(
    {
      token: 'ghp_test',
      owner: 'realksm',
      repo: 'codesync-test',
      branch: 'main',
      setupComplete: true,
      includeReadme: true,
      updateRootReadme: true,
    },
    storageArea
  );

  let latestRootReadme = null;
  const committedSolutionPaths = [];
  const clientFactory = () => ({
    async getFileContent({ path: p }) {
      return p === 'README.md' ? latestRootReadme : null;
    },
    async commitFiles({ files }) {
      committedSolutionPaths.push(files[0].path);
      const rootFile = files.find((f) => f.path === 'README.md');
      if (rootFile) latestRootReadme = rootFile.content;
      const sha = `sha_${committedSolutionPaths.length}`;
      return {
        commitSha: sha,
        commitUrl: `https://github.com/realksm/codesync-test/commit/${sha}`,
        solutionUrl: `https://github.com/realksm/codesync-test/blob/main/${files[0].path}`,
      };
    },
  });

  const samples = [
    { platform: 'LeetCode', submissionId: 'lc1', problemId: '1', problemTitle: 'Two Sum', problemSlug: 'two-sum', difficulty: 'Easy', language: 'Python3', code: 'pass', status: 'Accepted' },
    { platform: 'GeeksforGeeks', submissionId: 'gfg1', problemId: '', problemTitle: 'Value Equal to Position', problemSlug: 'value-equal-to-index-value1330', difficulty: 'Basic', language: 'C++ (17)', code: 'int main(){}', status: 'Accepted' },
    { platform: 'Codeforces', submissionId: 'cf1', problemId: '4A', problemTitle: 'Watermelon', problemSlug: 'watermelon', difficulty: '800', language: 'GNU G++20', code: 'int main(){}', status: 'Accepted' },
    { platform: 'HackerRank', submissionId: 'hr1', problemId: '', problemTitle: 'Solve Me First', problemSlug: 'solve-me-first', difficulty: 'Easy', language: 'python3', code: 'print(1)', status: 'Accepted' },
    { platform: 'CodeChef', submissionId: 'cc1', problemId: 'FLOW001', problemTitle: 'Add Two Numbers', problemSlug: 'flow001', difficulty: '400', language: 'Python3', code: 'print(1)', status: 'Accepted' },
    { platform: 'NeetCode', submissionId: 'nc1', problemId: '', problemTitle: 'Contains Duplicate', problemSlug: 'duplicate-integer', difficulty: 'Easy', language: 'Python', code: 'pass', status: 'Accepted' },
    { platform: 'TakeUForward', submissionId: 'tuf1', problemId: '702', problemTitle: 'Largest Element', problemSlug: 'largest-element', difficulty: 'Easy', language: 'C++', code: 'int main(){}', status: 'Accepted' },
    { platform: 'AtCoder', submissionId: 'ac1', problemId: 'abc086_a', problemTitle: 'Product', problemSlug: 'product', difficulty: '100', language: 'C++ 20 (gcc 12.2)', code: 'int main(){}', status: 'Accepted' },
    { platform: 'CSES', submissionId: 'cses1', problemId: '1068', problemTitle: 'Weird Algorithm', problemSlug: 'weird-algorithm', difficulty: 'Introductory Problems', language: 'C++20', code: 'int main(){}', status: 'Accepted' },
    { platform: 'Code360', submissionId: 'c3601', problemId: '5026279', problemTitle: 'Largest Element in the Array', problemSlug: 'largest-element-in-the-array', difficulty: 'Easy', language: 'C++ (g++ 5.4)', code: 'int main(){}', status: 'Accepted' },
  ];

  for (const sample of samples) {
    const res = await syncSubmission(sample, { storageArea, clientFactory });
    assert.equal(res.ok, true, `${sample.platform} sync failed: ${res.error}`);
  }

  assert.equal(committedSolutionPaths.length, 10);
  assert.equal(new Set(committedSolutionPaths).size, 10);
  for (const sample of samples) {
    assert.ok(
      latestRootReadme.includes(`| ${sample.platform} |`),
      `Root README missing row for ${sample.platform}`
    );
  }

  const stats = computeStats(await getHistory(storageArea));
  assert.equal(stats.totalSolved, 10);
});

test('TakeUForward ignores stale Run Accepted DOM text and HTTP 429 throttled submits', async () => {
  const staleAcceptedEl = new (createBrowserEnv().MockElement)({
    tagName: 'DIV',
    textContent: 'Accepted',
  });
  const env = createBrowserEnv({
    url: 'https://takeuforward.org/practice/dsa/largest-element',
    queryMap: {
      'h1[class*="ProblemPanel"][class*="title"]': { textContent: '702. Largest Element' },
      'button[aria-label="Programming language"]': { textContent: 'Python3' },
    },
    queryAllMap: {
      'h1, h2, h3, h4, span, div, p': [staleAcceptedEl],
    },
    fetchImpl: makeMockJsonFetch(() => ({
      status: 429,
      body: { success: false, message: 'You are submitting too frequently. Please wait.' },
    })),
  });
  const widgetHook = attachMockWidget(env);
  widgetHook.setEditorResponse({ code: 'def largest(a): return max(a)', language: 'Python3' });
  env.loadScript('src/platforms/shared/editor-bridge.js');
  env.loadScript('src/platforms/takeuforward/page-interceptor.js');
  env.loadScript('src/platforms/takeuforward/content-script.js');

  // Simulate user clicking Submit while stale "Accepted" from prior Run is still in DOM
  const submitBtn = new env.MockElement({
    tagName: 'BUTTON',
    textContent: 'Submit',
    attrs: { 'aria-label': 'Submit Code' },
  });
  env.document.dispatchEvent('click', { target: submitBtn });

  // Simulate throttle toast mutating the DOM alongside staleAcceptedEl
  const throttleToast = new env.MockElement({
    tagName: 'DIV',
    textContent: 'You are doing it too frequently. Please wait a few seconds.',
  });
  for (const obs of env.observers) {
    obs.trigger([{ type: 'childList', addedNodes: [throttleToast, staleAcceptedEl] }]);
  }

  // Simulate HTTP 429 response to /submit
  await env.win.fetch('https://takeuforward.org/api/v1/submit', {
    method: 'POST',
    body: JSON.stringify({ code: 'def largest(a): return max(a)', language_id: 71 }),
  });
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 0, 'Throttled submit must NOT auto-commit');
});

test('AtCoder captures #submit click even before textarea syncs and fetches code on /submissions/me', async () => {
  const submitEnv = createBrowserEnv({
    url: 'https://atcoder.jp/contests/abc086/tasks/abc086_a',
  });
  submitEnv.loadScript('src/platforms/shared/editor-bridge.js');
  submitEnv.loadScript('src/platforms/atcoder/page-interceptor.js');

  const form = new submitEnv.MockHTMLFormElement({
    action: '/contests/abc086/submit',
    qs: {
      'select[name="data.LanguageId"]': new submitEnv.MockElement({
        tagName: 'SELECT',
        options: [{ text: 'Python (CPython 3.11.4)' }],
        selectedIndex: 0,
      }),
    },
  });
  const submitBtn = new submitEnv.MockElement({
    id: 'submit',
    tagName: 'BUTTON',
    textContent: 'Submit',
    qs: { form },
  });
  submitEnv.document.dispatchEvent('click', { target: submitBtn });

  const pendingRaw = submitEnv.sessionMap.get('codesync_atcoder_pending');
  assert.ok(pendingRaw, 'AtCoder pending state must be saved even when code is empty at click time');
  const pending = JSON.parse(pendingRaw);
  assert.equal(pending.contestId, 'abc086');
  assert.equal(pending.taskId, 'abc086_a');
  assert.equal(pending.code, '');

  // Now land on /contests/abc086/submissions/me where AC row appears and fetchSubmissionSource supplies code
  const helper = createBrowserEnv();
  const row = new helper.MockElement({
    qs: {
      // Simulate real AtCoder row where the language filter link /submissions/me?f.Language=... appears BEFORE Detail!
      'a[href*="/submissions/"]': new helper.MockElement({ href: '/contests/abc086/submissions/me?f.Language=6082' }),
      'a.submission-details-link': new helper.MockElement({ href: '/contests/abc086/submissions/555444' }),
      'a[href*="/tasks/"]': new helper.MockElement({ href: 'https://atcoder.jp/contests/abc086/tasks/abc086_a' }),
    },
    qsa: {
      'a[href*="/submissions/"]': [
        new helper.MockElement({ href: '/contests/abc086/submissions/me?f.Language=6082' }),
        new helper.MockElement({ href: '/contests/abc086/submissions/555444' }),
      ],
      'span.label-success': [new helper.MockElement({ textContent: 'AC' })],
      td: [
        new helper.MockElement({ textContent: 'now' }),
        new helper.MockElement({ textContent: 'A - Product' }),
        new helper.MockElement({ textContent: 'realksm' }),
        new helper.MockElement({ textContent: 'Python (CPython 3.13.7)' }),
        new helper.MockElement({ textContent: '100' }),
        new helper.MockElement({ textContent: '78 Byte' }),
        new helper.MockElement({ textContent: 'AC' }),
        new helper.MockElement({ textContent: '11 ms' }),
        new helper.MockElement({ textContent: '9004 KiB' }),
      ],
    },
  });

  const subEnv = createBrowserEnv({
    url: 'https://atcoder.jp/contests/abc086/submissions/me',
    queryMap: {
      'table.table': row,
      '#main-container span.h2': new helper.MockElement({ textContent: 'A - Product' }),
      '#task-statement .lang-en': new helper.MockElement({
        textContent: 'Score : 100 points',
        innerHTML: '<p>Score : 100 points</p>',
      }),
    },
    queryAllMap: {
      'table.table tbody tr': [row],
    },
    byIdMap: {
      'submission-code': new helper.MockElement({ textContent: 'a, b = map(int, input().split())\nprint("Even" if a*b%2==0 else "Odd")' }),
    },
    fetchImpl: makeMockJsonFetch(() => ({ body: '<html></html>' })),
  });
  subEnv.sessionMap.set('codesync_atcoder_pending', pendingRaw);
  const widgetHook = attachMockWidget(subEnv);
  subEnv.loadScript('src/platforms/atcoder/content-script.js');
  await subEnv.flushMicrotasks(12);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  assert.equal(widgetHook.syncedPayloads[0].submissionId, '555444');
  assert.equal(widgetHook.syncedPayloads[0].memory, '9004 KiB');
  assert.match(widgetHook.syncedPayloads[0].code, /print\("Even"/);
});

test('LeetCode unified content-script runs on CodeSyncWidget and enriches Accepted verdicts via GraphQL', async () => {
  const env = createBrowserEnv({
    url: 'https://leetcode.com/problems/two-sum/',
    fetchImpl: makeMockJsonFetch((url) => {
      if (url.includes('/graphql')) {
        return {
          body: {
            data: {
              question: {
                questionFrontendId: '1',
                title: 'Two Sum',
                titleSlug: 'two-sum',
                difficulty: 'Easy',
                content: '<p>Find two indices.</p>',
                topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
              },
            },
          },
        };
      }
      return { body: {} };
    }),
  });
  const widgetHook = attachMockWidget(env);
  env.loadScript('src/platforms/leetcode/content-script.js');

  const cfg = widgetHook.getConfig();
  assert.ok(cfg, 'LeetCode content script must initialize CodeSyncWidget');
  assert.equal(cfg.platform, 'LeetCode');

  cfg.onPageMessage({
    type: 'SUBMISSION_ACCEPTED',
    payload: {
      submissionId: '998877',
      problemSlug: 'two-sum',
      language: 'python3',
      code: 'class Solution:\n    def twoSum(self, nums, target): pass',
      runtime: '3 ms',
      runtimePercentile: 95.1,
      memory: '17.4 MB',
      memoryPercentile: 82.0,
    },
  });
  await env.flushMicrotasks(10);

  assert.equal(widgetHook.syncedPayloads.length, 1);
  const synced = widgetHook.syncedPayloads[0];
  assert.equal(synced.platform, 'LeetCode');
  assert.equal(synced.problemId, '1');
  assert.equal(synced.problemTitle, 'Two Sum');
  assert.equal(synced.difficulty, 'Easy');
  assert.deepEqual(synced.tags, ['Array', 'Hash Table']);
  assert.equal(synced.submissionId, '998877');
});
