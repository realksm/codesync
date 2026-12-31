/**
 * Zero-backend GitHub OAuth Device Flow client for Chrome MV3 service workers.
 * Requires a public GitHub OAuth App Client ID with "Enable Device Flow" turned on
 * (no client secret or relay server needed).
 */

const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
const GITHUB_ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';

export class GitHubDeviceAuthError extends Error {
  constructor(message, code = 'DEVICE_AUTH_ERROR') {
    super(message);
    this.name = 'GitHubDeviceAuthError';
    this.code = code;
  }
}

/**
 * Initiates a GitHub OAuth Device Flow session and returns the 8-char user code.
 *
 * @param {{ clientId: string, scope?: string, fetchImpl?: typeof fetch }} params
 */
export async function startDeviceFlow({
  clientId,
  scope = 'repo',
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanClientId = String(clientId || '').trim();
  if (!cleanClientId) {
    throw new GitHubDeviceAuthError(
      'GitHub OAuth App Client ID is required to start Device Flow.',
      'MISSING_CLIENT_ID'
    );
  }

  let res;
  try {
    res = await fetchImpl(GITHUB_DEVICE_CODE_URL, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: cleanClientId,
        scope,
      }),
    });
  } catch (err) {
    throw new GitHubDeviceAuthError(
      `Network error starting GitHub Device Flow: ${err?.message || 'Check your connection.'}`,
      'NETWORK_ERROR'
    );
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || !data || data.error || !data.device_code || !data.user_code) {
    const errCode = data?.error || `HTTP_${res.status}`;
    const errDesc =
      data?.error_description ||
      (errCode === 'unauthorized_client'
        ? 'Device Flow is not enabled on this GitHub OAuth App. Enable "Enable Device Flow" in GitHub Developer Settings.'
        : errCode === 'Not Found' || res.status === 404
          ? 'GitHub OAuth App Client ID was not found. Double-check your Client ID.'
          : data?.message || `GitHub rejected the Device Flow request (${errCode}).`);
    throw new GitHubDeviceAuthError(errDesc, errCode);
  }

  const expiresIn = Math.max(60, Number(data.expires_in) || 900);
  const interval = Math.max(5, Number(data.interval) || 5);

  return {
    clientId: cleanClientId,
    deviceCode: String(data.device_code),
    userCode: String(data.user_code),
    verificationUri: String(data.verification_uri || 'https://github.com/login/device'),
    expiresIn,
    expiresAt: Date.now() + expiresIn * 1000,
    interval,
  };
}

/**
 * Polls GitHub once for the status of an active Device Flow authorization.
 *
 * @param {{ clientId: string, deviceCode: string, fetchImpl?: typeof fetch }} params
 */
export async function pollDeviceFlowOnce({
  clientId,
  deviceCode,
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanClientId = String(clientId || '').trim();
  const cleanDeviceCode = String(deviceCode || '').trim();
  if (!cleanClientId || !cleanDeviceCode) {
    return { status: 'error', error: 'No active GitHub Device Flow session.' };
  }

  let res;
  try {
    res = await fetchImpl(GITHUB_ACCESS_TOKEN_URL, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: cleanClientId,
        device_code: cleanDeviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
  } catch (err) {
    return {
      status: 'error',
      code: 'NETWORK_ERROR',
      error: `Network error checking GitHub approval: ${err?.message || 'Check your connection.'}`,
    };
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (data?.access_token) {
    return {
      status: 'authorized',
      accessToken: String(data.access_token),
      tokenType: String(data.token_type || 'bearer'),
      scope: String(data.scope || ''),
    };
  }

  const errCode = String(data?.error || '').trim();
  if (errCode === 'authorization_pending') {
    return { status: 'pending' };
  }
  if (errCode === 'slow_down') {
    const nextInterval = Math.max(5, Number(data?.interval) || 10);
    return { status: 'slow_down', interval: nextInterval };
  }
  if (errCode === 'expired_token') {
    return {
      status: 'expired',
      code: errCode,
      error: 'The GitHub login code expired. Click Sign in with GitHub to get a new code.',
    };
  }
  if (errCode === 'access_denied') {
    return {
      status: 'denied',
      code: errCode,
      error: 'GitHub sign-in was cancelled on GitHub.',
    };
  }

  return {
    status: 'error',
    code: errCode || `HTTP_${res.status}`,
    error:
      data?.error_description ||
      data?.message ||
      `GitHub Device Flow error (${errCode || res.status}).`,
  };
}

/**
 * Stateful Device Flow session manager for the MV3 service worker.
 * Polling is driven by the Onboarding UI so no orphaned loops ever run.
 *
 * @param {{ fetchImpl?: typeof fetch }} [deps]
 */
export function createDeviceAuthManager({ fetchImpl = globalThis.fetch } = {}) {
  let session = null;

  function getPublicSession() {
    if (!session) return { status: 'idle' };
    return {
      status: session.status,
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      expiresAt: session.expiresAt,
      interval: session.interval,
      error: session.error || '',
    };
  }

  async function start({ clientId, scope = 'repo' } = {}) {
    const started = await startDeviceFlow({ clientId, scope, fetchImpl });
    session = {
      ...started,
      status: 'pending',
      error: '',
    };
    return getPublicSession();
  }

  async function poll() {
    if (!session || session.status !== 'pending') {
      return getPublicSession();
    }

    if (Date.now() >= session.expiresAt) {
      session.status = 'expired';
      session.error = 'The GitHub login code expired. Click Sign in with GitHub to start again.';
      return getPublicSession();
    }

    const res = await pollDeviceFlowOnce({
      clientId: session.clientId,
      deviceCode: session.deviceCode,
      fetchImpl,
    });

    if (res.status === 'pending') {
      return getPublicSession();
    }

    if (res.status === 'slow_down') {
      session.interval = Math.max(session.interval + 5, Number(res.interval) || session.interval + 5);
      return getPublicSession();
    }

    if (res.status === 'authorized') {
      const clientId = session.clientId;
      session = null;
      return {
        status: 'authorized',
        accessToken: res.accessToken,
        scope: res.scope,
        clientId,
      };
    }

    session.status = res.status;
    session.error = res.error || '';
    const snapshot = getPublicSession();
    if (res.status === 'expired' || res.status === 'denied' || res.status === 'error') {
      session = null;
    }
    return snapshot;
  }

  function cancel() {
    session = null;
    return { status: 'cancelled' };
  }

  return {
    start,
    poll,
    cancel,
    getStatus: getPublicSession,
  };
}
