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
  assert.equal(manager.getStatus().status, 'idle');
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
  const cancelled = manager.cancel();
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(manager.getStatus().status, 'idle');
});
