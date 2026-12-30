/**
 * Path formatting, HTML-to-Markdown conversion, README generation,
 * and commit message formatting for synced solutions.
 */

import { resolveLanguage } from './languages.js';

export const FOLDER_PRESETS = {
  difficulty: {
    id: 'difficulty',
    label: 'Platform / Difficulty / Problem',
    template: '{platform}/{difficulty}/{folder}',
  },
  topic: {
    id: 'topic',
    label: 'Platform / Topic / Problem',
    template: '{platform}/{topic}/{folder}',
  },
  flat: {
    id: 'flat',
    label: 'Platform / Problem (Flat)',
    template: '{platform}/{folder}',
  },
  custom: {
    id: 'custom',
    label: 'Custom Template',
    template: '{platform}/{difficulty}/{folder}',
  },
};

/**
 * Sanitizes a path segment for safe GitHub repository file paths.
 * Blocks path traversal segments (".", "..") and invalid characters.
 *
 * @param {string} segment
 * @returns {string}
 */
export function sanitizeSegment(segment) {
  const cleaned = String(segment || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\.+|\.+$/g, '')
    .replace(/^-|-$/g, '');

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return '';
  }
  return cleaned;
}

/**
 * Sanitizes a single filename while preserving its extension.
 *
 * @param {string} filename
 * @returns {string}
 */
function sanitizeFilename(filename) {
  const base = String(filename || '')
    .trim()
    .split(/[/\\]+/)
    .pop();
  const cleaned = String(base || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/^\.+/, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return '';
  }
  return cleaned;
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
 * Resolves the primary topic tag for a submission, falling back to "General".
 *
 * @param {object} submission
 * @returns {string}
 */
function resolvePrimaryTopic(submission) {
  if (submission?.topic) {
    const cleaned = sanitizeSegment(submission.topic);
    if (cleaned) return cleaned;
  }
  if (Array.isArray(submission?.tags)) {
    for (const tag of submission.tags) {
      const cleaned = sanitizeSegment(tag);
      if (cleaned) return cleaned;
    }
  }
  return 'General';
}

/**
 * Resolves a folder path template such as `{platform}/{difficulty}/{folder}` or
 * `{platform}/{topic}/{id}-{slug}` using submission metadata, safely sanitizing
 * every path segment to prevent path traversal.
 *
 * Supported tokens: {platform}, {difficulty}, {topic}, {id}, {slug}, {folder}, {lang}.
 *
 * @param {string} template
 * @param {object} [submission={}]
 * @returns {string}
 */
export function resolveFolderTemplate(template, submission = {}) {
  const src = submission && typeof submission === 'object' ? submission : {};
  const platform = sanitizeSegment(src.platform || 'LeetCode') || 'LeetCode';
  const difficulty = sanitizeSegment(normalizeDifficulty(src.difficulty)) || 'Unrated';
  const topic = resolvePrimaryTopic(src);
  const paddedId = formatProblemId(src.id != null ? src.id : src.problemId);
  const slug = sanitizeSegment(src.slug || src.problemSlug || src.problemTitle || 'problem').toLowerCase() || 'problem';
  const folder =
    src.folder != null && sanitizeSegment(src.folder)
      ? sanitizeSegment(src.folder)
      : paddedId && slug && slug !== paddedId.toLowerCase()
        ? `${paddedId}-${slug}`
        : paddedId || slug;
  const langInfo = resolveLanguage(src.language);
  const lang = sanitizeSegment(src.lang || langInfo.name) || 'Unknown';

  const tokens = {
    platform,
    difficulty,
    topic,
    id: paddedId,
    slug,
    folder,
    lang,
  };

  const applyTemplate = (tpl) =>
    String(tpl || '')
      .split(/[/\\]+/)
      .map((rawSeg) => {
        const trimmed = rawSeg.trim();
        if (!trimmed || /^\.+$/.test(trimmed)) return '';
        const replaced = trimmed.replace(
          /\{(platform|difficulty|topic|id|slug|folder|lang)\}/gi,
          (_, key) => tokens[key.toLowerCase()] || ''
        );
        return sanitizeSegment(replaced);
      })
      .filter(Boolean);

  const rawTemplate = String(template || '').trim();
  const segments = rawTemplate ? applyTemplate(rawTemplate) : [];
  if (segments.length > 0) {
    return segments.join('/');
  }

  return applyTemplate(FOLDER_PRESETS.difficulty.template).join('/');
}

/**
 * Builds the repository folder and file paths.
 * Backward-compatible when the 2nd argument is a basePath string, and also accepts
 * an options object `{ basePath, folderPreset, folderTemplate, solutionFilename }`.
 *
 * @param {object} submission
 * @param {string|{
 *   basePath?: string,
 *   folderPreset?: string,
 *   folderTemplate?: string,
 *   solutionFilename?: string
 * }} [basePathOrOptions='']
 */
export function buildSubmissionPaths(submission, basePathOrOptions = '') {
  const options =
    typeof basePathOrOptions === 'string'
      ? { basePath: basePathOrOptions }
      : basePathOrOptions && typeof basePathOrOptions === 'object'
        ? basePathOrOptions
        : {};

  const langInfo = resolveLanguage(submission.language);
  const presetKey = String(options.folderPreset || 'difficulty').trim().toLowerCase();

  let activeTemplate = FOLDER_PRESETS.difficulty.template;
  if (presetKey === 'custom') {
    activeTemplate = String(options.folderTemplate || '').trim() || FOLDER_PRESETS.difficulty.template;
  } else if (FOLDER_PRESETS[presetKey]) {
    activeTemplate = FOLDER_PRESETS[presetKey].template;
  }

  const resolvedFolder = resolveFolderTemplate(activeTemplate, submission);

  const prefixParts = String(options.basePath || '')
    .split(/[/\\]+/)
    .map((p) => sanitizeSegment(p))
    .filter(Boolean);

  const folderParts = [...prefixParts, ...resolvedFolder.split('/').filter(Boolean)];
  const folderPath = folderParts.join('/');

  const customFilename = sanitizeFilename(options.solutionFilename);
  const solutionFilename = customFilename || `solution.${langInfo.ext}`;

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

function formatComplexityToken(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('`') && trimmed.endsWith('`') && trimmed.length >= 2) {
    return trimmed;
  }
  return `\`${trimmed}\``;
}

/**
 * Formats the "## Approach & Complexity" Markdown section from optional approach notes.
 * Returns an empty string if no complexity or note content is provided.
 *
 * @param {{ timeComplexity?: string, spaceComplexity?: string, notes?: string }|null|undefined} approachNotes
 * @returns {string}
 */
function buildApproachSection(approachNotes) {
  if (!approachNotes || typeof approachNotes !== 'object') return '';

  const time = formatComplexityToken(approachNotes.timeComplexity);
  const space = formatComplexityToken(approachNotes.spaceComplexity);
  const notes = String(approachNotes.notes || '').replace(/\r\n/g, '\n').trim();

  if (!time && !space && !notes) return '';

  const lines = ['## Approach & Complexity'];
  const bullets = [];
  if (time) bullets.push(`- **Time Complexity:** ${time}`);
  if (space) bullets.push(`- **Space Complexity:** ${space}`);

  if (bullets.length > 0) {
    lines.push('');
    lines.push(...bullets);
  }

  if (notes) {
    lines.push('');
    lines.push(notes);
  }

  return lines.join('\n');
}

/**
 * Inserts or replaces the "## Approach & Complexity" section in an existing problem README.md.
 * Preserves all surrounding sections (title, stats, problem statement, footer) cleanly.
 *
 * @param {string|null|undefined} existingReadme
 * @param {{ timeComplexity?: string, spaceComplexity?: string, notes?: string }|null|undefined} approachNotes
 * @returns {string}
 */
export function upsertApproachSection(existingReadme, approachNotes) {
  const normalizedExisting = typeof existingReadme === 'string'
    ? existingReadme.replace(/\r\n/g, '\n')
    : '';
  const section = buildApproachSection(approachNotes);

  if (!section) {
    return normalizedExisting;
  }

  if (!normalizedExisting.trim()) {
    return `${section}\n`;
  }

  const headingMatch = /(?:^|\n)(##[ \t]+Approach[ \t]*&[ \t]*Complexity[ \t]*)(?:\n|$)/i.exec(
    normalizedExisting
  );

  if (headingMatch) {
    const matchStart = headingMatch.index + (headingMatch[0].startsWith('\n') ? 1 : 0);
    const bodyStart = headingMatch.index + headingMatch[0].length;
    const remainder = normalizedExisting.slice(bodyStart);

    // Section continues until the next H1/H2 heading or horizontal rule footer.
    const nextBoundary = /(?:^|\n)(?:#{1,2}[ \t]+|---[ \t]*(?:\n|$))/.exec(remainder);
    const sectionEnd = nextBoundary
      ? bodyStart + nextBoundary.index + (nextBoundary[0].startsWith('\n') ? 1 : 0)
      : normalizedExisting.length;

    const before = normalizedExisting.slice(0, matchStart).trimEnd();
    const after = normalizedExisting.slice(sectionEnd).trimStart();

    const parts = [];
    if (before) parts.push(before);
    parts.push(section);
    if (after) parts.push(after);

    return `${parts.join('\n\n')}\n`;
  }

  // Insert right before "## Problem Statement" if present
  const statementMatch = /(?:^|\n)(##[ \t]+Problem[ \t]+Statement\b)/i.exec(normalizedExisting);
  if (statementMatch) {
    const insertIdx = statementMatch.index + (statementMatch[0].startsWith('\n') ? 1 : 0);
    const before = normalizedExisting.slice(0, insertIdx).trimEnd();
    const after = normalizedExisting.slice(insertIdx).trimStart();
    return `${before}\n\n${section}\n\n${after.trimEnd()}\n`;
  }

  // Otherwise insert right before the trailing horizontal rule footer if present
  const footerMatch = /\n(---[ \t]*\n\*Synced\b[\s\S]*)$/i.exec(normalizedExisting);
  if (footerMatch) {
    const before = normalizedExisting.slice(0, footerMatch.index).trimEnd();
    const after = footerMatch[1].trimStart();
    return `${before}\n\n${section}\n\n${after.trimEnd()}\n`;
  }

  return `${normalizedExisting.trimEnd()}\n\n${section}\n`;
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

  const approachSection = buildApproachSection(submission.approachNotes);
  if (approachSection) {
    lines.push('');
    lines.push(approachSection);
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
