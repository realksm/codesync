import test from 'node:test';
import assert from 'node:assert/strict';

import { UPDATE_CHECK_KEY, getAvailableUpdate, isNewerVersion } from '../src/shared/update-check.js';

const HOUR = 60 * 60 * 1000;

function setup({ tag = 'v3.1.0', ok = true, cached } = {}) {
  const data = cached ? { [UPDATE_CHECK_KEY]: cached } : {};
  const requests = [];
  return {
    data,
    requests,
    storageArea: {
      get: async (key) => ({ [key]: data[key] }),
      set: async (items) => void Object.assign(data, items),
    },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return { ok, json: async () => ({ tag_name: tag }) };
    },
  };
}

test('isNewerVersion compares numerically and ignores malformed versions', () => {
  assert.equal(isNewerVersion('v3.0.10', '3.0.9'), true);
  assert.equal(isNewerVersion('4.0.0', '3.9.9'), true);
  assert.equal(isNewerVersion('3.0.2', '3.0.2'), false);
  assert.equal(isNewerVersion('2.9.9', '3.0.0'), false);
  assert.equal(isNewerVersion('v3.1.0-beta', '3.0.2'), false);
  assert.equal(isNewerVersion('', '3.0.2'), false);
});

test('getAvailableUpdate reports a newer release without sending credentials', async () => {
  const env = setup();
  assert.equal(await getAvailableUpdate({ currentVersion: '3.0.2', now: HOUR, ...env }), '3.1.0');
  assert.equal(env.requests.length, 1);
  assert.equal(env.requests[0].options.credentials, 'omit');
  assert.equal('Authorization' in env.requests[0].options.headers, false);
  assert.equal(await getAvailableUpdate({ currentVersion: '3.1.0', now: HOUR, ...env }), '');
});

test('getAvailableUpdate asks GitHub at most every 12 hours', async () => {
  const env = setup({ tag: 'v3.2.0', cached: { latestVersion: '3.1.0', checkedAt: HOUR } });
  assert.equal(await getAvailableUpdate({ currentVersion: '3.0.2', now: 12 * HOUR, ...env }), '3.1.0');
  assert.equal(env.requests.length, 0);
  assert.equal(await getAvailableUpdate({ currentVersion: '3.0.2', now: 13 * HOUR, ...env }), '3.2.0');
  assert.equal(env.requests.length, 1);
});

test('getAvailableUpdate stays quiet when GitHub is unreachable or rate-limited', async () => {
  const limited = setup({ ok: false });
  assert.equal(await getAvailableUpdate({ currentVersion: '3.0.2', now: HOUR, ...limited }), '');
  assert.deepEqual(limited.data, {});
  const offline = {
    ...setup(),
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  };
  assert.equal(await getAvailableUpdate({ currentVersion: '3.0.2', now: HOUR, ...offline }), '');
});
