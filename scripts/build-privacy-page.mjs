/**
 * Renders PRIVACY.md to docs/privacy.html so the website never drifts from the policy.
 * Supports only the Markdown that PRIVACY.md uses.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function inline(text) {
  return text
    .split(/(`[^`]*`)/)
    .map((part) => {
      const isCode = part.length > 1 && part.startsWith('`');
      const safe = (isCode ? part.slice(1, -1) : part)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return isCode ? `<code>${safe}</code>` : safe;
    })
    .join('')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/-&gt;/g, '→');
}

function renderTable(lines) {
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
  const head = cells(lines[0]).map((c) => `<th scope="col">${c}</th>`).join('');
  const body = lines.slice(2).map((l) => `<tr>${cells(l).map((c) => `<td>${c}</td>`).join('')}</tr>`);
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="Table"><table><thead><tr>${head}</tr></thead><tbody>\n${body.join('\n')}\n</tbody></table></div>`;
}

function renderList(lines) {
  const items = [];
  for (const line of lines) {
    const [, indent, , text] = /^(\s*)(-|\d+\.)\s+(.*)$/.exec(line);
    if (indent) items.at(-1).children.push(`<li>${inline(text)}</li>`);
    else items.push({ text: inline(text), children: [] });
  }
  const tag = /^\d/.test(lines[0]) ? 'ol' : 'ul';
  const html = items.map(
    ({ text, children }) => `<li>${text}${children.length ? `<ul>${children.join('')}</ul>` : ''}</li>`
  );
  return `<${tag}>\n${html.join('\n')}\n</${tag}>`;
}

export function renderMarkdown(markdown) {
  const kinds = [
    [/^#{1,3} /, null],
    [/^\|/, renderTable],
    [/^\s*(-|\d+\.)\s/, renderList],
  ];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; ) {
    if (!lines[i].trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,3}) (.*)$/.exec(lines[i]);
    if (heading) {
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
      i += 1;
      continue;
    }
    const [pattern, render] = kinds.slice(1).find(([re]) => re.test(lines[i])) || [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() &&
      (pattern ? pattern.test(lines[i]) : !kinds.some(([re]) => re.test(lines[i])))
    ) {
      i += 1;
    }
    const block = lines.slice(start, i);
    out.push(render ? render(block) : `<p>${block.map(inline).join('<br />')}</p>`);
  }
  return out.join('\n');
}

export function buildPrivacyPage(markdown) {
  return `<!DOCTYPE html>
<!-- Generated from PRIVACY.md by \`npm run build:privacy\`. Do not edit. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>CodeSync privacy policy</title>
    <meta name="description" content="What CodeSync stores, every request it makes, and how to remove your data." />
    <link rel="canonical" href="https://realksm.github.io/codesync/privacy.html" />
    <meta property="og:title" content="CodeSync privacy policy" />
    <meta property="og:description" content="What CodeSync stores, every request it makes, and how to remove your data." />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://realksm.github.io/codesync/privacy.html" />
    <meta property="og:site_name" content="CodeSync" />
    <meta property="og:image" content="https://realksm.github.io/codesync/assets/img/og.png?v=2" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="CodeSync: every accepted solution, committed to GitHub. Lines from ten coding sites merge into one commit." />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" type="image/png" href="assets/img/icon32.png" />
    <link rel="stylesheet" href="style.css" />
    <script src="theme.js"></script>
  </head>
  <body>
    <a class="skip" href="#main">Skip to content</a>
    <header class="nav wrap">
      <a class="brand" href="./"><img src="assets/img/icon128.png" width="26" height="26" alt="" />CodeSync</a>
      <nav aria-label="Main">
        <a href="./">Home</a>
        <a href="https://github.com/realksm/codesync">GitHub</a>
        <button type="button" class="theme-toggle" hidden>Light</button>
      </nav>
    </header>
    <main id="main" class="doc wrap">
${renderMarkdown(markdown)}
    </main>
  </body>
</html>
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const markdown = fs.readFileSync(path.join(ROOT, 'PRIVACY.md'), 'utf8');
  fs.writeFileSync(path.join(ROOT, 'docs', 'privacy.html'), buildPrivacyPage(markdown));
  console.log('Wrote docs/privacy.html');
}
