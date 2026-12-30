/**
 * Manages the auto-updated root README.md portfolio dashboard inside the user's GitHub repo.
 * Uses explicit HTML comment markers so custom user content outside the managed block is
 * preserved byte-for-byte, and parses the existing table on GitHub as the source of truth
 * (so multi-machine / fresh-browser syncs never lose prior rows).
 */

import { formatProblemId, normalizeDifficulty } from './formatter.js';
import { resolveLanguage } from './languages.js';

export const ROOT_README_START = '<!-- CODESYNC:START -->';
export const ROOT_README_END = '<!-- CODESYNC:END -->';

function escapeCell(text) {
  return String(text || '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function unescapeCell(text) {
  return String(text || '')
    .replace(/\\\|/g, '|')
    .trim();
}

/**
 * Splits a Markdown table row into cells while respecting escaped pipes (`\|`).
 *
 * @param {string} line
 * @returns {string[]}
 */
function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '\\|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses a Markdown link `[label](url)` into `{ label, url }`.
 */
function parseMarkdownLink(cell) {
  const match = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(cell.trim());
  if (!match) return { label: unescapeCell(cell), url: '' };
  return { label: unescapeCell(match[1]), url: match[2].trim() };
}

/**
 * Extracts folder key from a relative solution path like `./LeetCode/Easy/0001-two-sum/solution.py`.
 */
function extractFolderFromSolutionLink(relPath) {
  const clean = String(relPath || '').replace(/^\.\//, '');
  const idx = clean.lastIndexOf('/');
  return idx > 0 ? clean.slice(0, idx) : clean;
}

/**
 * Parses existing problem rows from the managed block of a root README.md.
 *
 * @param {string} managedBlock
 * @returns {Array<object>}
 */
export function parseManagedRows(managedBlock) {
  if (!managedBlock || typeof managedBlock !== 'string') return [];

  const lines = managedBlock.split(/\r?\n/);
  const rows = [];
  let inProblemsTable = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\|\s*Platform\s*\|\s*Problem\s*\|\s*Difficulty\s*\|/i.test(trimmed)) {
      inProblemsTable = true;
      continue;
    }
    if (!inProblemsTable) continue;
    if (!trimmed.startsWith('|')) {
      if (rows.length > 0) break;
      continue;
    }
    if (/^\|\s*[-:]+\s*\|/.test(trimmed)) continue;

    const cells = splitTableRow(trimmed);
    if (cells.length < 6) continue;

    const platform = unescapeCell(cells[0]);
    const problemLink = parseMarkdownLink(cells[1]);
    const difficulty = unescapeCell(cells[2]);
    const languages = unescapeCell(cells[3])
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const runtime = unescapeCell(cells[4]);

    const solutionLinks = [];
    const linkRe = /\[([^\]]+)\]\(([^)]+)\)/g;
    let m;
    while ((m = linkRe.exec(cells[5])) !== null) {
      solutionLinks.push({ label: unescapeCell(m[1]), path: m[2].trim() });
    }

    const folderKey =
      solutionLinks.length > 0
        ? extractFolderFromSolutionLink(solutionLinks[0].path)
        : `${platform}/${problemLink.label}`.toLowerCase();

    rows.push({
      key: `${platform.toLowerCase()}::${folderKey.toLowerCase()}`,
      platform,
      displayTitle: problemLink.label,
      problemUrl: problemLink.url,
      difficulty,
      languages,
      runtime: runtime === '-' ? '' : runtime,
      solutions: solutionLinks,
    });
  }

  return rows;
}

/**
 * Renders the managed portfolio dashboard block (`<!-- CODESYNC:START --> ... <!-- CODESYNC:END -->`).
 *
 * @param {Array<object>} rows
 * @returns {string}
 */
export function renderManagedBlock(rows) {
  let easy = 0;
  let medium = 0;
  let hard = 0;
  const platformCounts = new Map();

  for (const row of rows) {
    const d = String(row.difficulty || '').toLowerCase();
    if (d === 'easy' || d === 'school' || d === 'basic') easy += 1;
    else if (d === 'medium') medium += 1;
    else if (d === 'hard') hard += 1;

    const plat = row.platform || 'LeetCode';
    platformCounts.set(plat, (platformCounts.get(plat) || 0) + 1);
  }

  const sortedPlatforms = Array.from(platformCounts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0].localeCompare(b[0]);
  });

  const lines = [
    ROOT_README_START,
    '## Synced Solutions Dashboard',
    '',
    `![Total Solved](https://img.shields.io/badge/Solved-${rows.length}-111111?style=flat-square) ` +
      `![Easy](https://img.shields.io/badge/Easy-${easy}-22c55e?style=flat-square) ` +
      `![Medium](https://img.shields.io/badge/Medium-${medium}-eab308?style=flat-square) ` +
      `![Hard](https://img.shields.io/badge/Hard-${hard}-ef4444?style=flat-square)`,
    '',
  ];

  if (sortedPlatforms.length > 0) {
    lines.push('| Platform | Solved |');
    lines.push('| --- | ---: |');
    for (const [plat, count] of sortedPlatforms) {
      lines.push(`| ${escapeCell(plat)} | ${count} |`);
    }
    lines.push('');
  }

  lines.push('### Problems');
  lines.push('');
  lines.push('| Platform | Problem | Difficulty | Language | Runtime | Solution |');
  lines.push('| --- | --- | --- | --- | --- | --- |');

  for (const row of rows) {
    const titleCell = row.problemUrl
      ? `[${escapeCell(row.displayTitle)}](${row.problemUrl})`
      : escapeCell(row.displayTitle);
    const langCell = escapeCell(row.languages.join(', ') || '-');
    const runtimeCell = escapeCell(row.runtime || '-');
    const solCell =
      row.solutions.length > 0
        ? row.solutions.map((s) => `[${escapeCell(s.label)}](${s.path})`).join(' · ')
        : '-';

    lines.push(
      `| ${escapeCell(row.platform)} | ${titleCell} | ${escapeCell(row.difficulty)} | ${langCell} | ${runtimeCell} | ${solCell} |`
    );
  }

  lines.push(ROOT_README_END);
  return lines.join('\n');
}

/**
 * Updates (or creates) a repository's root README.md content with a newly synced submission.
 * Preserves any user-authored text outside the managed markers byte-for-byte.
 *
 * @param {string|null|undefined} existingReadme
 * @param {object} entry
 * @returns {string}
 */
export function updateRootReadmeContent(existingReadme, entry) {
  const existing = typeof existingReadme === 'string' ? existingReadme : '';
  const startIdx = existing.indexOf(ROOT_README_START);
  const endIdx = existing.indexOf(ROOT_README_END);
  const hasMarkers = startIdx !== -1 && endIdx !== -1 && endIdx > startIdx;

  const existingManaged = hasMarkers
    ? existing.slice(startIdx, endIdx + ROOT_README_END.length)
    : '';
  const rows = parseManagedRows(existingManaged);

  const platform = String(entry.platform || 'LeetCode').trim();
  const difficulty = normalizeDifficulty(entry.difficulty);
  const langInfo = resolveLanguage(entry.language);
  const idPart = entry.problemId ? `${formatProblemId(entry.problemId)}. ` : '';
  const displayTitle = `${idPart}${entry.problemTitle || entry.problemSlug || 'Untitled'}`;
  const relSolutionPath = `./${String(entry.solutionPath || '').replace(/^\.\//, '')}`;
  const folderKey = entry.folderPath
    ? String(entry.folderPath).replace(/^\.\//, '')
    : extractFolderFromSolutionLink(relSolutionPath);
  const rowKey = `${platform.toLowerCase()}::${folderKey.toLowerCase()}`;
  const solLabel = entry.solutionFilename || relSolutionPath.split('/').pop() || `solution.${langInfo.ext}`;

  const existingIdx = rows.findIndex((r) => r.key === rowKey);

  if (existingIdx >= 0) {
    const prev = rows[existingIdx];
    const nextLangs = prev.languages.includes(langInfo.name)
      ? prev.languages
      : [...prev.languages, langInfo.name];
    const hasSolPath = prev.solutions.some((s) => s.path === relSolutionPath);
    const nextSolutions = hasSolPath
      ? prev.solutions
      : [...prev.solutions, { label: solLabel, path: relSolutionPath }];

    const updated = {
      ...prev,
      displayTitle,
      problemUrl: entry.problemUrl || prev.problemUrl,
      difficulty,
      languages: nextLangs,
      runtime: entry.runtime || prev.runtime,
      solutions: nextSolutions,
    };

    // Move updated problem to top so most recently solved appears first
    rows.splice(existingIdx, 1);
    rows.unshift(updated);
  } else {
    rows.unshift({
      key: rowKey,
      platform,
      displayTitle,
      problemUrl: entry.problemUrl || '',
      difficulty,
      languages: [langInfo.name],
      runtime: entry.runtime || '',
      solutions: [{ label: solLabel, path: relSolutionPath }],
    });
  }

  const nextManaged = renderManagedBlock(rows);

  if (hasMarkers) {
    const before = existing.slice(0, startIdx);
    const after = existing.slice(endIdx + ROOT_README_END.length);
    const result = `${before}${nextManaged}${after}`;
    return result.endsWith('\n') ? result : `${result}\n`;
  }

  if (existing.trim().length > 0) {
    return `${existing.replace(/\s+$/, '')}\n\n${nextManaged}\n`;
  }

  return `# Coding Solutions\n\nAutomatically synced via CodeSync.\n\n${nextManaged}\n`;
}
