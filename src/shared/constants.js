/**
 * Shared constants and message types for CodeSync.
 */

export const STORAGE_KEYS = {
  CONFIG: 'codesync_config',
  HISTORY: 'codesync_history',
  PUSHED_SUBMISSIONS: 'codesync_pushed_submissions',
  STATS: 'codesync_stats',
  BACKFILL_STATUS: 'codesync_backfill_status',
};

export const DEFAULT_CONFIG = {
  token: '',
  tokenWriteAccess: '',
  username: '',
  avatarUrl: '',
  owner: '',
  repo: '',
  branch: 'main',
  basePath: '',
  autoPushOnAccepted: true,
  showFloatingButton: true,
  includeReadme: true,
  includeStatsInCommit: true,
  updateRootReadme: true,
  keepMultipleApproaches: false,
  folderPreset: 'difficulty',
  folderTemplate: '',
  disabledPlatforms: [],
  setupComplete: false,
};

export const MESSAGE_TYPES = {
  SYNC_SUBMISSION: 'CODESYNC_SYNC_SUBMISSION',
  GET_STATE: 'CODESYNC_GET_STATE',
  SAVE_CONFIG: 'CODESYNC_SAVE_CONFIG',
  VERIFY_TOKEN: 'CODESYNC_VERIFY_TOKEN',
  LIST_REPOS: 'CODESYNC_LIST_REPOS',
  LIST_BRANCHES: 'CODESYNC_LIST_BRANCHES',
  CREATE_REPO: 'CODESYNC_CREATE_REPO',
  RETRY_SYNC: 'CODESYNC_RETRY_SYNC',
  CLEAR_HISTORY: 'CODESYNC_CLEAR_HISTORY',
  OPEN_SETUP: 'CODESYNC_OPEN_SETUP',
  CHECK_PROBLEM_SYNCED: 'CODESYNC_CHECK_PROBLEM_SYNCED',
  UPDATE_NOTE: 'CODESYNC_UPDATE_NOTE',
  TOGGLE_REVIEW: 'CODESYNC_TOGGLE_REVIEW',
  MARK_REVIEWED: 'CODESYNC_MARK_REVIEWED',
  START_BACKFILL: 'CODESYNC_START_BACKFILL',
  GET_BACKFILL_STATUS: 'CODESYNC_GET_BACKFILL_STATUS',
  CONTROL_BACKFILL: 'CODESYNC_CONTROL_BACKFILL',
  REBUILD_ROOT_README: 'CODESYNC_REBUILD_ROOT_README',
  SYNC_HISTORY_FROM_GITHUB: 'CODESYNC_SYNC_HISTORY_FROM_GITHUB',
};

export const PAGE_BRIDGE = {
  PAGE_SOURCE: 'codesync-page-interceptor',
  CONTENT_SOURCE: 'codesync-content-script',
  EVENTS: {
    SUBMISSION_ACCEPTED: 'SUBMISSION_ACCEPTED',
    SUBMISSION_FAILED: 'SUBMISSION_FAILED',
    REQUEST_EDITOR_CODE: 'REQUEST_EDITOR_CODE',
    EDITOR_CODE_RESPONSE: 'EDITOR_CODE_RESPONSE',
  },
};

export const MAX_HISTORY_ITEMS = 5000;
export const MAX_DEDUP_IDS = 5000;
