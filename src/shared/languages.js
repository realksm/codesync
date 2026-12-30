/**
 * Comprehensive language normalization and file extension mapping
 * across coding platforms (LeetCode, GeeksforGeeks, Codeforces, etc.).
 */

const LANGUAGE_MAP = {
  // Python
  python: { name: 'Python', ext: 'py', highlight: 'python' },
  python3: { name: 'Python3', ext: 'py', highlight: 'python' },
  py: { name: 'Python', ext: 'py', highlight: 'python' },
  pyth: { name: 'Python', ext: 'py', highlight: 'python' },
  pyth3: { name: 'Python3', ext: 'py', highlight: 'python' },
  pypy: { name: 'PyPy', ext: 'py', highlight: 'python' },
  pypy3: { name: 'PyPy3', ext: 'py', highlight: 'python' },
  pythondata: { name: 'Pandas', ext: 'py', highlight: 'python' },
  pandas: { name: 'Pandas', ext: 'py', highlight: 'python' },

  // C / C++
  cpp: { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  c_cpp: { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  'c++': { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  cpp14: { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  cpp17: { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  cpp20: { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  'c++14': { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  'c++17': { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  'c++20': { name: 'C++', ext: 'cpp', highlight: 'cpp' },
  c: { name: 'C', ext: 'c', highlight: 'c' },

  // Java / JVM
  java: { name: 'Java', ext: 'java', highlight: 'java' },
  kotlin: { name: 'Kotlin', ext: 'kt', highlight: 'kotlin' },
  scala: { name: 'Scala', ext: 'scala', highlight: 'scala' },

  // JavaScript / TypeScript
  javascript: { name: 'JavaScript', ext: 'js', highlight: 'javascript' },
  js: { name: 'JavaScript', ext: 'js', highlight: 'javascript' },
  typescript: { name: 'TypeScript', ext: 'ts', highlight: 'typescript' },
  ts: { name: 'TypeScript', ext: 'ts', highlight: 'typescript' },

  // Systems & Modern
  csharp: { name: 'C#', ext: 'cs', highlight: 'csharp' },
  'c#': { name: 'C#', ext: 'cs', highlight: 'csharp' },
  golang: { name: 'Go', ext: 'go', highlight: 'go' },
  go: { name: 'Go', ext: 'go', highlight: 'go' },
  rust: { name: 'Rust', ext: 'rs', highlight: 'rust' },
  swift: { name: 'Swift', ext: 'swift', highlight: 'swift' },
  dart: { name: 'Dart', ext: 'dart', highlight: 'dart' },

  // Scripting & Functional
  ruby: { name: 'Ruby', ext: 'rb', highlight: 'ruby' },
  php: { name: 'PHP', ext: 'php', highlight: 'php' },
  elixir: { name: 'Elixir', ext: 'ex', highlight: 'elixir' },
  erlang: { name: 'Erlang', ext: 'erl', highlight: 'erlang' },
  racket: { name: 'Racket', ext: 'rkt', highlight: 'racket' },
  haskell: { name: 'Haskell', ext: 'hs', highlight: 'haskell' },
  lua: { name: 'Lua', ext: 'lua', highlight: 'lua' },
  perl: { name: 'Perl', ext: 'pl', highlight: 'perl' },
  bash: { name: 'Bash', ext: 'sh', highlight: 'bash' },
  shell: { name: 'Shell', ext: 'sh', highlight: 'bash' },

  // SQL / Database
  mysql: { name: 'MySQL', ext: 'sql', highlight: 'sql' },
  mssql: { name: 'MS SQL Server', ext: 'sql', highlight: 'sql' },
  oraclesql: { name: 'Oracle', ext: 'sql', highlight: 'sql' },
  postgresql: { name: 'PostgreSQL', ext: 'sql', highlight: 'sql' },
  sql: { name: 'SQL', ext: 'sql', highlight: 'sql' },
};

/**
 * Resolves a raw platform language identifier (e.g. "python3", "C++", "mysql")
 * into a normalized descriptor `{ name, ext, highlight }`.
 *
 * @param {string} rawLang
 * @returns {{ name: string, ext: string, highlight: string }}
 */
export function resolveLanguage(rawLang) {
  if (!rawLang || typeof rawLang !== 'string') {
    return { name: 'Unknown', ext: 'txt', highlight: 'text' };
  }

  const normalized = rawLang.trim().toLowerCase().replace(/\s+/g, '');
  if (LANGUAGE_MAP[normalized]) {
    return LANGUAGE_MAP[normalized];
  }

  // Handle display names like "GNU G++20 13.2", "PYTH 3", "PyPy 3-64", "MS SQL Server", "Java 21"
  if (normalized.includes('pypy')) return LANGUAGE_MAP.pypy3;
  if (normalized.includes('python') || normalized.startsWith('pyth')) return LANGUAGE_MAP.python3;
  if (
    normalized.includes('c++') ||
    normalized.includes('g++') ||
    normalized.includes('cpp') ||
    normalized.includes('clang++')
  ) {
    return LANGUAGE_MAP.cpp;
  }
  if (normalized.includes('typescript')) return LANGUAGE_MAP.typescript;
  if (normalized.includes('javascript') || normalized.includes('node')) return LANGUAGE_MAP.javascript;
  if (normalized.includes('java')) return LANGUAGE_MAP.java;
  if (normalized.includes('c#') || normalized.includes('csharp')) return LANGUAGE_MAP.csharp;
  if (normalized.includes('sql') || normalized.includes('oracle') || normalized.includes('postgres')) {
    return LANGUAGE_MAP.sql;
  }
  if (normalized.includes('rust')) return LANGUAGE_MAP.rust;
  if (normalized.includes('kotlin')) return LANGUAGE_MAP.kotlin;
  if (normalized.includes('swift')) return LANGUAGE_MAP.swift;
  if (normalized.includes('ruby')) return LANGUAGE_MAP.ruby;
  if (normalized.includes('golang') || /^go\d/.test(normalized)) return LANGUAGE_MAP.go;
  if (normalized.includes('gnuc') || normalized.startsWith('gcc') || /^c\d+/.test(normalized)) {
    return LANGUAGE_MAP.c;
  }

  const fallbackExt = normalized.replace(/[^a-z0-9]/g, '').slice(0, 8) || 'txt';
  return {
    name: rawLang.trim(),
    ext: fallbackExt,
    highlight: fallbackExt,
  };
}
