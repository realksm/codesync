/**
 * Zero-backend GitHub OAuth Device Flow client for Chrome MV3 service workers.
 * Requires a public GitHub OAuth App Client ID with "Enable Device Flow" turned on
 * (no client secret or relay server needed).
 */

const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
const GITHUB_ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const DEVICE_SESSION_KEY = 'codesync_device_auth_session';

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
      transient: true,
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
    transient: !errCode && isTransientStatus(res.status),
    error:
      data?.error_description ||
      data?.message ||
      `GitHub Device Flow error (${errCode || res.status}).`,
  };
}

/** True when a failed GitHub call is worth repeating (offline, rate-limited, or a GitHub outage). */
function isTransientStatus(status) {
  return status === 0 || status === 429 || status >= 500;
}

/**
 * Device Flow session manager for the MV3 service worker.
 * Polling is driven by the Onboarding UI so no orphaned loops ever run.
 *
 * The session lives in `chrome.storage.session` (in-memory, extension-only, cleared when the
 * browser closes) so sign-in survives Chrome stopping the idle service worker.
 *
 * @param {{ fetchImpl?: typeof fetch, storageArea?: chrome.storage.StorageArea | null }} [deps]
 */
export function createDeviceAuthManager({
  fetchImpl = globalThis.fetch,
  storageArea = globalThis.chrome?.storage?.session || null,
} = {}) {
  // Only used when chrome.storage.session is unavailable.
  let memorySession = null;

  async function readSession() {
    if (!storageArea) return memorySession;
    const stored = await storageArea.get(DEVICE_SESSION_KEY);
    return stored?.[DEVICE_SESSION_KEY] || null;
  }

  async function writeSession(session) {
    if (!storageArea) {
      memorySession = session;
    } else if (session) {
      await storageArea.set({ [DEVICE_SESSION_KEY]: session });
    } else {
      await storageArea.remove(DEVICE_SESSION_KEY);
    }
  }

  /** False once the user cancelled or restarted sign-in while a request was in flight. */
  async function isCurrent(session) {
    return (await readSession())?.deviceCode === session.deviceCode;
  }

  function toPublicSession(session) {
    if (!session) return { status: 'idle' };
    return {
      status: 'pending',
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      expiresAt: session.expiresAt,
      interval: session.interval,
      error: '',
    };
  }

  async function getStatus() {
    return toPublicSession(await readSession());
  }

  async function start({ clientId, scope = 'repo' } = {}) {
    const session = await startDeviceFlow({ clientId, scope, fetchImpl });
    await writeSession(session);
    return toPublicSession(session);
  }

  /**
   * Checks GitHub once. Temporary failures keep the session pending with `retrying: true`.
   *
   * GitHub issues the token only once, so it is kept in the session until `onAuthorized`
   * (verify + save) succeeds; a temporary failure there is retried on the next poll.
   *
   * @param {{ onAuthorized?: (auth: { accessToken: string, scope: string, clientId: string }) => Promise<object | void> }} [options]
   */
  async function poll({ onAuthorized } = {}) {
    const session = await readSession();
    if (!session) return { status: 'idle' };

    if (Date.now() >= session.expiresAt) {
      await writeSession(null);
      return {
        ...toPublicSession(session),
        status: 'expired',
        error: 'The GitHub login code expired. Click Sign in with GitHub to start again.',
      };
    }

    if (!session.accessToken) {
      const res = await pollDeviceFlowOnce({
        clientId: session.clientId,
        deviceCode: session.deviceCode,
        fetchImpl,
      });
      if (!(await isCurrent(session))) return getStatus();

      if (res.status === 'pending') return toPublicSession(session);

      if (res.status === 'slow_down') {
        session.interval = Math.max(session.interval + 5, Number(res.interval) || 0);
        await writeSession(session);
        return toPublicSession(session);
      }

      if (res.status !== 'authorized') {
        if (res.transient) return { ...toPublicSession(session), retrying: true };
        await writeSession(null);
        return { ...toPublicSession(session), status: res.status, error: res.error || '' };
      }

      session.accessToken = res.accessToken;
      session.grantedScope = res.scope;
      await writeSession(session);
    }

    const auth = {
      accessToken: session.accessToken,
      scope: session.grantedScope,
      clientId: session.clientId,
    };
    let extra;
    try {
      extra = await onAuthorized?.(auth);
    } catch (err) {
      if (!(await isCurrent(session))) return getStatus();
      if (err?.isRateLimit || isTransientStatus(err?.status)) {
        return { ...toPublicSession(session), retrying: true };
      }
      await writeSession(null);
      return {
        ...toPublicSession(session),
        status: 'error',
        error: err?.message || 'Could not finish GitHub sign-in.',
      };
    }
    if (await isCurrent(session)) await writeSession(null);
    return { status: 'authorized', ...auth, ...extra };
  }

  async function cancel() {
    await writeSession(null);
    return { status: 'cancelled' };
  }

  return { start, poll, cancel, getStatus };
}
