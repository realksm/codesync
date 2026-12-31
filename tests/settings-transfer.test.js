import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SETTINGS_EXPORT_VERSION,
  buildSettingsExport,
  parseSettingsImport,
} from '../src/onboarding/settings-transfer.js';

test('buildSettingsExport produces a clean backup and strictly excludes tokens and account identity', () => {
  const exported = buildSettingsExport({
    config: {
      token: 'github_pat_SUPER_SECRET_12345',
      tokenPreview: 'github••••••2345',
      tokenWriteAccess: 'sole',
      username: 'realksm',
      owner: 'realksm',
      repo: 'LeetCode',
      branch: 'main',
      basePath: 'dsa',
      folderPreset: 'topic',
      folderTemplate: '{platform}/{topic}/{folder}',
      autoPushOnAccepted: true,
      showFloatingButton: false,
      includeReadme: true,
      includeStatsInCommit: true,
      updateRootReadme: true,
      keepMultipleApproaches: true,
      disabledPlatforms: ['codechef', 'UNKNOWN_PLATFORM', 'CodeChef'],
      setupComplete: true,
    },
    reviews: {
      'leetcode::two-sum': {
        platform: 'LeetCode',
        problemId: '1',
        problemTitle: 'Two Sum',
        problemSlug: 'two-sum',
        problemUrl: 'https://leetcode.com/problems/two-sum/',
        difficulty: 'Easy',
        stage: 1,
        mastered: false,
        flaggedAt: 1700000000000,
        nextReviewAt: 1700500000000,
      },
    },
    theme: 'light',
  });

  assert.equal(exported.app, 'CodeSync');
  assert.equal(exported.schemaVersion, SETTINGS_EXPORT_VERSION);
  assert.equal(exported.theme, 'light');

  // Strictly no credential or account-binding fields
  assert.equal('token' in exported.config, false);
  assert.equal('tokenPreview' in exported.config, false);
  assert.equal('tokenWriteAccess' in exported.config, false);
  assert.equal('username' in exported.config, false);
  assert.equal('owner' in exported.config, false);
  assert.equal('repo' in exported.config, false);
  assert.equal('setupComplete' in exported.config, false);

  assert.equal(exported.config.branch, 'main');
  assert.equal(exported.config.basePath, 'dsa');
  assert.equal(exported.config.folderPreset, 'topic');
  assert.equal(exported.config.showFloatingButton, false);
  assert.equal(exported.config.keepMultipleApproaches, true);
  assert.deepEqual(exported.config.disabledPlatforms, ['codechef']);
  assert.equal(exported.reviews['leetcode::two-sum'].problemTitle, 'Two Sum');
});

test('parseSettingsImport validates JSON, strips injected tokens/repo fields, and round-trips cleanly', () => {
  const exported = buildSettingsExport({
    config: {
      branch: 'solutions',
      basePath: 'cp',
      folderPreset: 'custom',
      folderTemplate: '{platform}/{difficulty}/{slug}',
      keepMultipleApproaches: true,
      disabledPlatforms: ['cses'],
    },
    reviews: {
      'codeforces::1950a': {
        platform: 'Codeforces',
        problemId: '1950A',
        problemTitle: 'Stair, Peak, or Neither?',
        problemSlug: '1950a',
        difficulty: '800',
        stage: 2,
        mastered: false,
        flaggedAt: 1700000000000,
        nextReviewAt: 1701000000000,
      },
    },
    theme: 'dark',
  });

  // Simulate tampered JSON trying to inject credentials or invalid values
  const tampered = {
    ...exported,
    config: {
      ...exported.config,
      token: 'ghp_injected_token',
      owner: 'evil-owner',
      repo: 'evil-repo',
      setupComplete: false,
      disabledPlatforms: ['cses', 'not-a-platform'],
    },
  };

  const parsed = parseSettingsImport(JSON.stringify(tampered));
  assert.equal(parsed.ok, true);
  assert.equal('token' in parsed.config, false);
  assert.equal('owner' in parsed.config, false);
  assert.equal('repo' in parsed.config, false);
  assert.equal('setupComplete' in parsed.config, false);
  assert.equal(parsed.config.branch, 'solutions');
  assert.equal(parsed.config.folderPreset, 'custom');
  assert.equal(parsed.config.folderTemplate, '{platform}/{difficulty}/{slug}');
  assert.deepEqual(parsed.config.disabledPlatforms, ['cses']);
  assert.equal(parsed.reviewCount, 1);
  assert.equal(parsed.reviews['codeforces::1950a'].stage, 2);
  assert.equal(parsed.theme, 'dark');
});

test('parseSettingsImport rejects malformed JSON, wrong app name, and unsupported schema versions', () => {
  assert.equal(parseSettingsImport('{not valid json').ok, false);
  assert.equal(parseSettingsImport('').ok, false);
  assert.equal(parseSettingsImport(JSON.stringify({ app: 'OtherApp', config: {} })).ok, false);
  assert.equal(
    parseSettingsImport(JSON.stringify({ app: 'CodeSync', schemaVersion: 99, config: {} })).ok,
    false
  );
  assert.equal(parseSettingsImport(JSON.stringify({ app: 'CodeSync' })).ok, false);
});
