/**
 * Portable Settings Export / Import helpers (strictly excluding GitHub Personal Access Tokens).
 * Pure ESM module for clean unit testing and browser reuse.
 */

import { ACTIVE_PLATFORM_IDS, VALID_FOLDER_PRESETS } from './commit-preview.js';

export const SETTINGS_EXPORT_VERSION = 1;

const ALLOWED_PLATFORMS = new Set(ACTIVE_PLATFORM_IDS);
const VALID_THEMES = new Set(['dark', 'light']);

const BOOLEAN_CONFIG_KEYS = [
  'autoPushOnAccepted',
  'showFloatingButton',
  'includeReadme',
  'includeStatsInCommit',
  'updateRootReadme',
  'keepMultipleApproaches',
];

function sanitizeString(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeReviewEntry(key, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cleanKey = sanitizeString(key, 160);
  if (!cleanKey) return null;

  const stage = Number(raw.stage ?? 0);
  const flaggedAt = Number(raw.flaggedAt ?? Date.now());
  const nextReviewAt = Number(raw.nextReviewAt ?? Date.now());
  const lastReviewedAt = raw.lastReviewedAt != null ? Number(raw.lastReviewedAt) : null;

  return {
    key: cleanKey,
    platform: sanitizeString(raw.platform || 'LeetCode', 40) || 'LeetCode',
    problemId: sanitizeString(String(raw.problemId ?? ''), 40),
    problemTitle: sanitizeString(raw.problemTitle || raw.problemSlug || cleanKey, 180),
    problemSlug: sanitizeString(raw.problemSlug || '', 140),
    problemUrl: sanitizeString(raw.problemUrl || '', 300),
    difficulty: sanitizeString(raw.difficulty || 'Unrated', 40) || 'Unrated',
    stage: Number.isFinite(stage) && stage >= 0 ? Math.min(10, Math.floor(stage)) : 0,
    mastered: Boolean(raw.mastered),
    flaggedAt: Number.isFinite(flaggedAt) && flaggedAt > 0 ? flaggedAt : Date.now(),
    nextReviewAt: Number.isFinite(nextReviewAt) && nextReviewAt > 0 ? nextReviewAt : Date.now(),
    lastReviewedAt:
      lastReviewedAt != null && Number.isFinite(lastReviewedAt) && lastReviewedAt > 0
        ? lastReviewedAt
        : null,
  };
}

function sanitizePlatformRoutes(rawRoutes) {
  if (!rawRoutes || typeof rawRoutes !== 'object' || Array.isArray(rawRoutes)) return {};
  const clean = {};
  for (const [rawKey, rawVal] of Object.entries(rawRoutes)) {
    const key = String(rawKey || '').trim().toLowerCase();
    if (!ALLOWED_PLATFORMS.has(key) || !rawVal || typeof rawVal !== 'object') continue;
    const owner = sanitizeString(rawVal.owner || '', 100);
    const repo = sanitizeString(rawVal.repo || '', 120);
    const branch = sanitizeString(rawVal.branch || '', 120);
    const basePath = sanitizeString(rawVal.basePath || '', 160);
    if ((owner && repo) || branch || basePath) {
      clean[key] = {
        owner: owner && repo ? owner : '',
        repo: owner && repo ? repo : '',
        branch,
        basePath,
      };
    }
  }
  return clean;
}

/**
 * Builds a clean, token-free portable JSON export payload for CodeSync settings and review queue.
 *
 * @param {{ config?: object, reviews?: Record<string, object>, theme?: string }} params
 */
export function buildSettingsExport({ config = {}, reviews = {}, theme = 'dark' } = {}) {
  const safeConfig = {
    branch: sanitizeString(config.branch || 'main', 120) || 'main',
    basePath: sanitizeString(config.basePath || '', 160),
    folderPreset: VALID_FOLDER_PRESETS.has(config.folderPreset) ? config.folderPreset : 'difficulty',
    folderTemplate: sanitizeString(config.folderTemplate || '', 240),
    autoPushOnAccepted: config.autoPushOnAccepted !== false,
    showFloatingButton: config.showFloatingButton !== false,
    includeReadme: config.includeReadme !== false,
    includeStatsInCommit: config.includeStatsInCommit !== false,
    updateRootReadme: config.updateRootReadme !== false,
    keepMultipleApproaches: config.keepMultipleApproaches === true,
    disabledPlatforms: Array.isArray(config.disabledPlatforms)
      ? Array.from(
          new Set(
            config.disabledPlatforms
              .map((p) => String(p || '').trim().toLowerCase())
              .filter((p) => ALLOWED_PLATFORMS.has(p))
          )
        )
      : [],
    platformRoutes: sanitizePlatformRoutes(config.platformRoutes),
  };

  const safeReviews = {};
  if (reviews && typeof reviews === 'object' && !Array.isArray(reviews)) {
    for (const [key, item] of Object.entries(reviews)) {
      const sanitized = sanitizeReviewEntry(key, item);
      if (sanitized) {
        safeReviews[sanitized.key] = sanitized;
      }
    }
  }

  return {
    app: 'CodeSync',
    schemaVersion: SETTINGS_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    theme: VALID_THEMES.has(theme) ? theme : 'dark',
    config: safeConfig,
    reviews: safeReviews,
  };
}

/**
 * Validates and sanitizes an imported settings JSON string or object.
 * Strictly ignores any credential fields (token, tokenPreview, etc.) if present.
 *
 * @param {string | object} rawInput
 */
export function parseSettingsImport(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error: 'Selected file is empty.' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: 'Invalid JSON file. Choose a CodeSync settings backup (.json).' };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Settings backup must be a JSON object.' };
  }

  if (parsed.app && String(parsed.app).toLowerCase() !== 'codesync') {
    return { ok: false, error: `Unsupported settings file (expected CodeSync, got "${parsed.app}").` };
  }

  if (
    parsed.schemaVersion !== undefined &&
    (typeof parsed.schemaVersion !== 'number' || parsed.schemaVersion > SETTINGS_EXPORT_VERSION)
  ) {
    return {
      ok: false,
      error: `Unsupported backup schema version (${parsed.schemaVersion}). Update CodeSync and retry.`,
    };
  }

  const rawCfg = parsed.config && typeof parsed.config === 'object' ? parsed.config : null;
  if (!rawCfg && !parsed.reviews && !parsed.theme) {
    return { ok: false, error: 'Backup file does not contain CodeSync settings or review items.' };
  }

  const configPatch = {};
  if (rawCfg) {
    if (typeof rawCfg.branch === 'string' && rawCfg.branch.trim()) {
      configPatch.branch = sanitizeString(rawCfg.branch, 120);
    }
    if (typeof rawCfg.basePath === 'string') {
      configPatch.basePath = sanitizeString(rawCfg.basePath, 160);
    }
    if (typeof rawCfg.folderPreset === 'string' && VALID_FOLDER_PRESETS.has(rawCfg.folderPreset)) {
      configPatch.folderPreset = rawCfg.folderPreset;
    }
    if (typeof rawCfg.folderTemplate === 'string') {
      configPatch.folderTemplate = sanitizeString(rawCfg.folderTemplate, 240);
    }
    for (const key of BOOLEAN_CONFIG_KEYS) {
      if (typeof rawCfg[key] === 'boolean') {
        configPatch[key] = rawCfg[key];
      }
    }
    if (Array.isArray(rawCfg.disabledPlatforms)) {
      configPatch.disabledPlatforms = Array.from(
        new Set(
          rawCfg.disabledPlatforms
            .map((p) => String(p || '').trim().toLowerCase())
            .filter((p) => ALLOWED_PLATFORMS.has(p))
        )
      );
    }
    if (rawCfg.platformRoutes && typeof rawCfg.platformRoutes === 'object') {
      configPatch.platformRoutes = sanitizePlatformRoutes(rawCfg.platformRoutes);
    }
  }

  const reviewsPatch = {};
  let reviewCount = 0;
  if (parsed.reviews && typeof parsed.reviews === 'object' && !Array.isArray(parsed.reviews)) {
    for (const [key, item] of Object.entries(parsed.reviews)) {
      const sanitized = sanitizeReviewEntry(key, item);
      if (sanitized) {
        reviewsPatch[sanitized.key] = sanitized;
        reviewCount += 1;
      }
    }
  }

  const theme = typeof parsed.theme === 'string' && VALID_THEMES.has(parsed.theme) ? parsed.theme : '';

  return {
    ok: true,
    config: configPatch,
    reviews: reviewsPatch,
    reviewCount,
    theme,
  };
}

/**
 * Triggers a browser file download of a JSON settings backup.
 *
 * @param {object} payload
 */
export function downloadSettingsFile(payload) {
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateTag = new Date().toISOString().slice(0, 10);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `codesync-settings-${dateTag}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
