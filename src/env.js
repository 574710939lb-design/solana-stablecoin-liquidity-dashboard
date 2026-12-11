// Dependency-free .env loader (works on every Node >= 20 in engines).
// Values already present in the real process environment always win;
// the .env file only fills in keys that are not set at all.
import { readFileSync } from 'node:fs';

/** Parse .env text into a plain object. Supports comments, blank lines,
 *  an optional `export ` prefix, and single/double-quoted values. */
export function parseDotEnv(text) {
  const out = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
      if (m[2].trim().startsWith('"')) value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
    } else {
      // Unquoted: strip a trailing inline comment (` #...`).
      value = value.replace(/\s+#.*$/, '').trim();
    }
    out[m[1]] = value;
  }
  return out;
}

/**
 * Load `filePath` into `env` without overwriting keys already set there
 * (a key set to an empty string in the real environment still wins).
 * A missing file is not an error. Returns { loaded, applied: [keys] }.
 */
export function loadDotEnv(filePath, env = process.env) {
  let text;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { loaded: false, applied: [] };
    throw err;
  }
  const applied = [];
  for (const [key, value] of Object.entries(parseDotEnv(text))) {
    if (!(key in env)) {
      env[key] = value;
      applied.push(key);
    }
  }
  return { loaded: true, applied };
}
