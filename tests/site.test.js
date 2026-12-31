import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildPrivacyPage } from '../scripts/build-privacy-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

test('docs/privacy.html is up to date with PRIVACY.md (run `npm run build:privacy`)', () => {
  assert.equal(read('docs/privacy.html'), buildPrivacyPage(read('PRIVACY.md')));
});

test('site pages reference only local files and anchors that exist', () => {
  for (const page of ['index.html', 'privacy.html']) {
    const html = read(`docs/${page}`);
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^https:\/\//.test(url)) continue;
      if (url.startsWith('#')) {
        assert.ok(html.includes(`id="${url.slice(1)}"`), `${page}: missing anchor ${url}`);
      } else {
        assert.ok(fs.existsSync(path.join(ROOT, 'docs', url)), `${page}: missing file ${url}`);
      }
    }
    assert.doesNotMatch(html, /<(?:script|img|link rel="stylesheet")[^>]+(?:src|href)="https?:/, `${page} loads a third-party asset`);
  }
});

test('README and DEVELOPMENT link only to files and headings that exist', () => {
  const slugs = (md) =>
    [...md.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^#+ (.+)$/gm)].map(([, h]) =>
      h.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s/g, '-')
    );
  for (const page of ['README.md', 'DEVELOPMENT.md']) {
    const md = read(page);
    for (const match of md.matchAll(/\]\(([^)]+)\)|(?:src|srcset)="([^"]+)"/g)) {
      const url = match[1] || match[2];
      if (/^https:\/\//.test(url)) continue;
      if (url.startsWith('#')) assert.ok(slugs(md).includes(url.slice(1)), `${page}: missing heading ${url}`);
      else assert.ok(fs.existsSync(path.join(ROOT, url)), `${page}: missing file ${url}`);
    }
  }
  assert.ok(slugs(read('README.md')).includes('updating'), 'the site links to README#updating');
});
