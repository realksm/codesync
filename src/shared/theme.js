/**
 * Shared runtime theme controller (Monochrome Obsidian Dark + Warm Archival Paper Light)
 * modeled on ihatepdf.cv's dark/light toggle. Syncs cleanly across Popup and Setup tabs.
 */

const THEME_STORAGE_KEY = 'codesync_theme';

function getPreferredTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

export function applyTheme(theme) {
  const mode = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', mode);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', mode === 'light' ? '#f7f5f0' : '#060606');
  }

  return mode;
}

function updateToggleButton(btn, mode) {
  if (!btn) return;
  const isLight = mode === 'light';
  btn.textContent = isLight ? 'Dark' : 'Light';
  btn.setAttribute('aria-pressed', String(isLight));
  btn.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
  btn.setAttribute('title', isLight ? 'Switch to obsidian dark mode' : 'Switch to warm paper light mode');
}

/**
 * Initializes theme immediately, syncs with chrome.storage.local, and wires a toggle button.
 *
 * @param {HTMLButtonElement | null} toggleBtn
 */
export function initTheme(toggleBtn) {
  let current = applyTheme(getPreferredTheme());
  updateToggleButton(toggleBtn, current);

  // Sync from chrome.storage.local in case toggled in another extension view
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get(THEME_STORAGE_KEY, (res) => {
      const stored = res?.[THEME_STORAGE_KEY];
      if (stored === 'light' || stored === 'dark') {
        current = applyTheme(stored);
        updateToggleButton(toggleBtn, current);
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, current);
        } catch {
          // ignore
        }
      }
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[THEME_STORAGE_KEY]?.newValue) {
        current = applyTheme(changes[THEME_STORAGE_KEY].newValue);
        updateToggleButton(toggleBtn, current);
      }
    });
  }

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      const next = current === 'light' ? 'dark' : 'light';
      current = applyTheme(next);
      updateToggleButton(toggleBtn, current);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [THEME_STORAGE_KEY]: next });
      }
    });
  }
}
