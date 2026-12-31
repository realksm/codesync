import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GitHubDeviceAuthError,
  createDeviceAuthManager,
  pollDeviceFlowOnce,
  startDeviceFlow,
} from '../src/background/github-device-auth.js';

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

test('startDeviceFlow rejects empty clientId and surfaces helpful error on unauthorized_client', async () => {
  await assert.rejects(() => startDeviceFlow({ clientId: '   ' }), (err) => {
    assert.ok(err instanceof GitHubDeviceAuthError);
    assert.equal(err.code, 'MISSING_CLIENT_ID');
    return true;
  });

  const mockFetch = async () =>
    jsonResponse({ error: 'unauthorized_client' }, 400);

  await assert.rejects(
    () => startDeviceFlow({ clientId: 'Ov23liTest', fetchImpl: mockFetch }),
    /Enable Device Flow/i
  );
});

test('createDeviceAuthManager runs start -> pending -> slow_down -> authorized lifecycle cleanly', async () => {
  let pollCount = 0;
  const mockFetch = async (url) => {
    if (String(url).includes('/login/device/code')) {
      return jsonResponse({
        device_code: 'dev_code_123',
        user_code: 'ABCD-1234',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 5,
      });
    }
    pollCount += 1;
    if (pollCount === 1) return jsonResponse({ error: 'authorization_pending' });
    if (pollCount === 2) return jsonResponse({ error: 'slow_down', interval: 10 });
    return jsonResponse({
      access_token: 'gho_device_token_xyz',
      token_type: 'bearer',
      scope: 'repo',
    });
  };

  const manager = createDeviceAuthManager({ fetchImpl: mockFetch });
  const started = await manager.start({ clientId: 'Ov23liDemo' });
  assert.equal(started.status, 'pending');
  assert.equal(started.userCode, 'ABCD-1234');
  assert.equal(started.interval, 5);

  const p1 = await manager.poll();
  assert.equal(p1.status, 'pending');

  const p2 = await manager.poll();
  assert.equal(p2.status, 'pending');
  assert.equal(p2.interval, 10);

  const p3 = await manager.poll();
  assert.equal(p3.status, 'authorized');
  assert.equal(p3.accessToken, 'gho_device_token_xyz');
  assert.equal(p3.clientId, 'Ov23liDemo');

  // Session clears after authorization
  assert.equal((await manager.getStatus()).status, 'idle');
});

test('pollDeviceFlowOnce classifies expired_token and access_denied cleanly and cancel resets session', async () => {
  const denied = await pollDeviceFlowOnce({
    clientId: 'Ov23liDemo',
    deviceCode: 'dc_1',
    fetchImpl: async () => jsonResponse({ error: 'access_denied' }),
  });
  assert.equal(denied.status, 'denied');
  assert.match(denied.error, /cancelled/i);

  const expired = await pollDeviceFlowOnce({
    clientId: 'Ov23liDemo',
    deviceCode: 'dc_2',
    fetchImpl: async () => jsonResponse({ error: 'expired_token' }),
  });
  assert.equal(expired.status, 'expired');
  assert.match(expired.error, /expired/i);

  const manager = createDeviceAuthManager({
    fetchImpl: async () =>
      jsonResponse({
        device_code: 'dc_3',
        user_code: 'WXYZ-9999',
        verification_uri: 'https://github.com/login/device',
        expires_in: 600,
        interval: 5,
      }),
  });
  await manager.start({ clientId: 'Ov23liDemo' });
  const cancelled = await manager.cancel();
  assert.equal(cancelled.status, 'cancelled');
  assert.equal((await manager.getStatus()).status, 'idle');
});

function createSessionStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
    async remove(key) {
      delete data[key];
    },
  };
}

/** Serves the device code request, then each queued token reply in order. */
function createDeviceFetch(replies) {
  const fetchImpl = async (url) => {
    if (String(url).includes('/login/device/code')) {
      return jsonResponse({ device_code: 'dc_9', user_code: 'ABCD-1234', expires_in: 900, interval: 5 });
    }
    fetchImpl.tokenRequests += 1;
    const reply = replies.shift();
    return typeof reply === 'function' ? reply() : reply;
  };
  fetchImpl.tokenRequests = 0;
  return fetchImpl;
}

const TOKEN_REPLY = { access_token: 'gho_once', token_type: 'bearer', scope: 'repo' };

test('device sign-in survives a service worker restart', async () => {
  const storageArea = createSessionStorage();
  const fetchImpl = createDeviceFetch([jsonResponse(TOKEN_REPLY)]);
  await createDeviceAuthManager({ fetchImpl, storageArea }).start({ clientId: 'Ov23liDemo' });

  const restarted = createDeviceAuthManager({ fetchImpl, storageArea });
  assert.equal((await restarted.getStatus()).userCode, 'ABCD-1234');
  const res = await restarted.poll();
  assert.equal(res.status, 'authorized');
  assert.equal(res.accessToken, 'gho_once');
  assert.deepEqual(storageArea.data, {});
});

test('device sign-in keeps waiting through network errors and GitHub outages', async () => {
  const manager = createDeviceAuthManager({
    storageArea: createSessionStorage(),
    fetchImpl: createDeviceFetch([
      () => {
        throw new TypeError('Failed to fetch');
      },
      jsonResponse(null, 502),
      jsonResponse({ error: 'authorization_pending' }),
      jsonResponse({ error: 'incorrect_client_credentials' }),
    ]),
  });
  await manager.start({ clientId: 'Ov23liDemo' });

  for (const retrying of [true, true, undefined]) {
    const res = await manager.poll();
    assert.equal(res.status, 'pending');
    assert.equal(res.retrying, retrying);
  }

  assert.equal((await manager.poll()).status, 'error');
  assert.equal((await manager.getStatus()).status, 'idle');
});

test('device sign-in keeps the one-time token when verifying it fails temporarily', async () => {
  const storageArea = createSessionStorage();
  const fetchImpl = createDeviceFetch([jsonResponse(TOKEN_REPLY)]);
  const manager = createDeviceAuthManager({ fetchImpl, storageArea });
  await manager.start({ clientId: 'Ov23liDemo' });

  const offline = await manager.poll({
    onAuthorized: async () => {
      throw Object.assign(new Error('offline'), { status: 0 });
    },
  });
  assert.equal(offline.status, 'pending');
  assert.equal(offline.retrying, true);
  assert.equal(offline.accessToken, undefined);

  const done = await createDeviceAuthManager({ fetchImpl, storageArea }).poll({
    onAuthorized: async ({ accessToken }) => ({ user: { login: accessToken } }),
  });
  assert.equal(done.status, 'authorized');
  assert.equal(done.user.login, 'gho_once');
  assert.equal(fetchImpl.tokenRequests, 1);
  assert.deepEqual(storageArea.data, {});
});

test('device sign-in stops when GitHub rejects the issued token', async () => {
  const storageArea = createSessionStorage();
  const manager = createDeviceAuthManager({
    storageArea,
    fetchImpl: createDeviceFetch([jsonResponse(TOKEN_REPLY)]),
  });
  await manager.start({ clientId: 'Ov23liDemo' });
  const res = await manager.poll({
    onAuthorized: async () => {
      throw Object.assign(new Error('Invalid token'), { status: 401 });
    },
  });
  assert.equal(res.status, 'error');
  assert.equal(res.error, 'Invalid token');
  assert.deepEqual(storageArea.data, {});
});

test('cancelling device sign-in discards an approval that is still in flight', async () => {
  const storageArea = createSessionStorage();
  let manager;
  manager = createDeviceAuthManager({
    storageArea,
    fetchImpl: createDeviceFetch([
      async () => {
        await manager.cancel();
        return jsonResponse(TOKEN_REPLY);
      },
    ]),
  });
  await manager.start({ clientId: 'Ov23liDemo' });
  let saved = false;
  const res = await manager.poll({
    onAuthorized: async () => {
      saved = true;
    },
  });
  assert.equal(res.status, 'idle');
  assert.equal(saved, false);
  assert.deepEqual(storageArea.data, {});
});
