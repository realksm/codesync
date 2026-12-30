/**
 * Path formatting, HTML-to-Markdown conversion, README generation,
 * and commit message formatting for synced solutions.
 */

import { resolveLanguage } from './languages.js';

/**
 * Sanitizes a path segment for safe GitHub repository file paths.
 *
 * @param {string} segment
 * @returns {string}
 */
export function sanitizeSegment(segment) {
  return String(segment || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Pads numeric problem IDs (e.g. "1" -> "0001") so GitHub folders sort cleanly.
 * Non-numeric IDs (e.g. Codeforces "1950A") are preserved as sanitized strings.
 *
 * @param {string|number} problemId
 * @returns {string}
 */
export function formatProblemId(problemId) {
  const raw = String(problemId || '').trim();
  if (!raw) return '';
  if (/^\d+$/.test(raw)) {
    return raw.padStart(4, '0');
  }
  return sanitizeSegment(raw);
}

/**
 * Normalizes difficulty string to Title Case ("Easy", "Medium", "Hard", "Unrated").
 *
 * @param {string} difficulty
 * @returns {string}
 */
export function normalizeDifficulty(difficulty) {
  const raw = String(difficulty || '').trim().toLowerCase();
  if (!raw) return 'Unrated';
  if (raw === 'easy') return 'Easy';
  if (raw === 'medium') return 'Medium';
  if (raw === 'hard') return 'Hard';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Builds the repository folder and file paths following:
 * `[basePath/]Platform/Difficulty/0001-problem-slug/solution.<ext>`
 * `[basePath/]Platform/Difficulty/0001-problem-slug/README.md`
 *
 * @param {object} submission
 * @param {string} [basePath='']
 */
export function buildSubmissionPaths(submission, basePath = '') {
  const platform = sanitizeSegment(submission.platform || 'LeetCode') || 'LeetCode';
  const difficulty = sanitizeSegment(normalizeDifficulty(submission.difficulty));
  const paddedId = formatProblemId(submission.problemId);
  const slug = sanitizeSegment(submission.problemSlug || submission.problemTitle || 'problem').toLowerCase();

  const folderName =
    paddedId && slug && slug !== paddedId.toLowerCase()
      ? `${paddedId}-${slug}`
      : paddedId || slug;
  const langInfo = resolveLanguage(submission.language);

  const prefixParts = String(basePath || '')
    .split('/')
    .map((p) => sanitizeSegment(p))
    .filter(Boolean);

  const folderParts = [...prefixParts, platform, difficulty, folderName];
  const folderPath = folderParts.join('/');
  const solutionFilename = `solution.${langInfo.ext}`;

  return {
    folderPath,
    solutionPath: `${folderPath}/${solutionFilename}`,
    readmePath: `${folderPath}/README.md`,
    solutionFilename,
    languageInfo: langInfo,
  };
}

/**
 * Converts HTML problem statement (such as LeetCode GraphQL `content`) into clean Markdown.
 * Works purely with string transformations so it runs in both Service Worker and Node tests.
 *
 * @param {string} html
 * @returns {string}
 */
export function htmlToMarkdown(html) {
  if (!html || typeof html !== 'string') return '';

  let md = html;

  // Preserve code blocks inside <pre>
  md = md.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
    const cleaned = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    return `\n\n\`\`\`text\n${cleaned}\n\`\`\`\n\n`;
  });

  // Headings
  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n');
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n');
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n');

  // Inline formatting
  md = md.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**');
  md = md.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*');
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
  md = md.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, '^$1');
  md = md.replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, '_$1');

  // Links & images (single-pass attribute extraction handles any attribute order)
  md = md.replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');
  const imgTagPattern = new RegExp('<' + 'img\\b([^>]*)/?>', 'gi');
  md = md.replace(imgTagPattern, (_, attrs) => {
    const srcMatch = /\bsrc=["']([^"']+)["']/i.exec(attrs);
    if (!srcMatch) return '';
    const altMatch = /\balt=["']([^"']*)["']/i.exec(attrs);
    const alt = altMatch && altMatch[1].trim() ? altMatch[1].trim() : 'Problem diagram';
    return `![${alt}](${srcMatch[1]})`;
  });

  // Lists
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n');
  md = md.replace(/<\/?(ul|ol)[^>]*>/gi, '\n');

  // Paragraphs & line breaks
  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '\n\n$1\n\n');
  md = md.replace(/<div[^>]*>([\s\S]*?)<\/div>/gi, '\n$1\n');

  // Strip any remaining HTML tags
  md = md.replace(/<[^>]+>/g, '');

  // Decode HTML entities
  md = decodeHtmlEntities(md);

  // Normalize excessive blank lines
  md = md.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  return md;
}

/**
 * Decodes common HTML entities.
 *
 * @param {string} str
 * @returns {string}
 */
export function decodeHtmlEntities(str) {
  const entities = {
    '&nbsp;': ' ',
    '&lt;': '<',
    '&gt;': '>',
    '&amp;': '&',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&le;': '<=',
    '&ge;': '>=',
    '&minus;': '-',
    '&times;': '*',
    '&rarr;': '->',
  };

  return String(str)
    .replace(/&[a-zA-Z0-9#]+;/g, (match) => {
      if (entities[match]) return entities[match];
      const decMatch = /^&#(\d+);$/.exec(match);
      if (decMatch) return String.fromCharCode(Number(decMatch[1]));
      const hexMatch = /^&#x([0-9a-fA-F]+);$/.exec(match);
      if (hexMatch) return String.fromCharCode(parseInt(hexMatch[1], 16));
      return match;
    });
}

/**
 * Builds the problem README.md content.
 *
 * @param {object} submission
 * @returns {string}
 */
export function buildProblemReadme(submission) {
  const difficulty = normalizeDifficulty(submission.difficulty);
  const langInfo = resolveLanguage(submission.language);
  const idPrefix = submission.problemId ? `${submission.problemId}. ` : '';
  const title = submission.problemTitle || submission.problemSlug || 'Untitled Problem';
  const url = submission.problemUrl || '';
  const platform = submission.platform || 'LeetCode';

  const badgeColor =
    difficulty === 'Easy' ? '00b8a3' : difficulty === 'Medium' ? 'ffc01e' : difficulty === 'Hard' ? 'ff375f' : '64748b';

  const lines = [];
  if (url) {
    lines.push(`# [${idPrefix}${title}](${url})`);
  } else {
    lines.push(`# ${idPrefix}${title}`);
  }

  lines.push('');
  lines.push(
    `![Platform](https://img.shields.io/badge/Platform-${encodeURIComponent(platform)}-1f2937?style=flat-square) ` +
      `![Difficulty](https://img.shields.io/badge/Difficulty-${encodeURIComponent(difficulty)}-${badgeColor}?style=flat-square) ` +
      `![Language](https://img.shields.io/badge/Language-${encodeURIComponent(langInfo.name)}-3b82f6?style=flat-square)`
  );

  if (Array.isArray(submission.tags) && submission.tags.length > 0) {
    lines.push('');
    lines.push(`**Topics:** ${submission.tags.map((t) => `\`${t}\``).join(' · ')}`);
  }

  const hasStats = submission.runtime || submission.memory;
  if (hasStats) {
    lines.push('');
    lines.push('## Submission Stats');
    lines.push('');
    lines.push('| Metric | Value | Percentile |');
    lines.push('| --- | --- | --- |');
    if (submission.runtime) {
      const rtPct =
        typeof submission.runtimePercentile === 'number'
          ? `Beats ${submission.runtimePercentile.toFixed(2)}%`
          : '-';
      lines.push(`| Runtime | ${submission.runtime} | ${rtPct} |`);
    }
    if (submission.memory) {
      const memPct =
        typeof submission.memoryPercentile === 'number'
          ? `Beats ${submission.memoryPercentile.toFixed(2)}%`
          : '-';
      lines.push(`| Memory | ${submission.memory} | ${memPct} |`);
    }
  }

  if (submission.descriptionHtml) {
    const mdBody = htmlToMarkdown(submission.descriptionHtml);
    if (mdBody) {
      lines.push('');
      lines.push('## Problem Statement');
      lines.push('');
      lines.push(mdBody);
    }
  }

  lines.push('');
  lines.push('---');
  lines.push(`*Synced automatically with CodeSync on ${new Date(submission.timestamp || Date.now()).toISOString().split('T')[0]}.*`);
  lines.push('');

  return lines.join('\n');
}

/**
 * Formats a clean, informative commit message.
 *
 * @param {object} submission
 * @param {boolean} [includeStats=true]
 * @returns {string}
 */
export function buildCommitMessage(submission, includeStats = true) {
  const platform = submission.platform || 'LeetCode';
  const idPart = submission.problemId ? `${formatProblemId(submission.problemId)}. ` : '';
  const title = submission.problemTitle || submission.problemSlug || 'Solution';
  const difficulty = normalizeDifficulty(submission.difficulty);
  const langInfo = resolveLanguage(submission.language);

  let msg = `feat(${platform}): ${idPart}${title} [${difficulty}] (${langInfo.name})`;

  if (includeStats && (submission.runtime || submission.memory)) {
    const stats = [];
    if (submission.runtime) {
      const pct =
        typeof submission.runtimePercentile === 'number'
          ? ` (${submission.runtimePercentile.toFixed(1)}%)`
          : '';
      stats.push(`Runtime: ${submission.runtime}${pct}`);
    }
    if (submission.memory) {
      const pct =
        typeof submission.memoryPercentile === 'number'
          ? ` (${submission.memoryPercentile.toFixed(1)}%)`
          : '';
      stats.push(`Memory: ${submission.memory}${pct}`);
    }
    msg += ` - ${stats.join(', ')}`;
  }

  return msg;
}
