/**
 * Looks for a newer CodeSync release on GitHub.
 * Installs from the GitHub zip never auto-update, so the Popup shows a notice instead.
 */

const LATEST_RELEASE_API = 'https://api.github.com/repos/realksm/codesync/releases/latest';
export const LATEST_RELEASE_URL = 'https://github.com/realksm/codesync/releases/latest';
export const UPDATE_CHECK_KEY = 'codesync_update_check';
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

/** Turns "v3.0.2" into [3, 0, 2], or null when it is not a plain x.y.z version. */
function parseVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version || '').trim());
  return match ? match.slice(1).map(Number) : null;
}

export function isNewerVersion(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  const i = a.findIndex((part, index) => part !== b[index]);
  return i !== -1 && a[i] > b[i];
}

/**
 * Returns the newer version number (e.g. "3.1.0"), or '' when up to date or the check fails.
 * GitHub is asked at most once every 12 hours, without the user's token.
 *
 * @param {{ currentVersion: string, storageArea?: chrome.storage.StorageArea, fetchImpl?: typeof fetch, now?: number }} params
 */
export async function getAvailableUpdate({
  currentVersion,
  storageArea = chrome.storage.local,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
}) {
  try {
    const cached = (await storageArea.get(UPDATE_CHECK_KEY))?.[UPDATE_CHECK_KEY];
    let latest = cached?.latestVersion || '';
    const age = now - Number(cached?.checkedAt || 0);

    if (!latest || age < 0 || age >= CHECK_INTERVAL_MS) {
      const res = await fetchImpl(LATEST_RELEASE_API, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
        credentials: 'omit',
      });
      if (res.ok) {
        latest = String((await res.json())?.tag_name || '').replace(/^v/, '');
        await storageArea.set({ [UPDATE_CHECK_KEY]: { latestVersion: latest, checkedAt: now } });
      }
    }
    return isNewerVersion(latest, currentVersion) ? latest : '';
  } catch {
    return '';
  }
}
