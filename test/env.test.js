import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseDotEnv, loadDotEnv } from '../src/env.js';
import { isMainModule } from '../server.js';

function tmpEnvFile(content) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dash-env-'));
  const file = path.join(dir, '.env');
  writeFileSync(file, content);
  return file;
}

test('parseDotEnv: comments, export prefix, quotes, inline comment', () => {
  const parsed = parseDotEnv([
    '# comment',
    '',
    'DATA_MODE=coingecko',
    'export PORT=4173',
    'QUOTED="hello world"',
    "SINGLE='single quoted'",
    'WITH_COMMENT=fixture # trailing note',
    'EMPTY=',
    'NOT_A_PAIR',
  ].join('\n'));
  assert.deepEqual(parsed, {
    DATA_MODE: 'coingecko', PORT: '4173', QUOTED: 'hello world',
    SINGLE: 'single quoted', WITH_COMMENT: 'fixture', EMPTY: '',
  });
});

test('loadDotEnv: fills unset keys from file', () => {
  const file = tmpEnvFile('DATA_MODE=coingecko\nCOINGECKO_API_KEY=from-file\n');
  const env = {};
  const { loaded, applied } = loadDotEnv(file, env);
  assert.equal(loaded, true);
  assert.deepEqual(applied.sort(), ['COINGECKO_API_KEY', 'DATA_MODE']);
  assert.equal(env.DATA_MODE, 'coingecko');
  assert.equal(env.COINGECKO_API_KEY, 'from-file');
});

test('loadDotEnv: real environment values win, even empty ones', () => {
  const file = tmpEnvFile('DATA_MODE=coingecko\nCOINGECKO_API_KEY=from-file\nPORT=9999\n');
  const env = { DATA_MODE: 'fixture', COINGECKO_API_KEY: '' };
  const { applied } = loadDotEnv(file, env);
  assert.equal(env.DATA_MODE, 'fixture');       // not overwritten
  assert.equal(env.COINGECKO_API_KEY, '');      // set-but-empty still wins
  assert.equal(env.PORT, '9999');               // unset key filled
  assert.deepEqual(applied, ['PORT']);
});

test('loadDotEnv: missing file is not an error', () => {
  const env = { DATA_MODE: 'fixture' };
  const { loaded, applied } = loadDotEnv(path.join(tmpdir(), 'dash-no-such-dir-xyz', '.env'), env);
  assert.equal(loaded, false);
  assert.deepEqual(applied, []);
  assert.deepEqual(env, { DATA_MODE: 'fixture' });
});

test('isMainModule: true for own path, incl. spaces and # needing escaping', () => {
  const tricky = path.join(tmpdir(), 'my dash #1', 'server.js');
  assert.equal(isMainModule(tricky, pathToFileURL(tricky).href), true);
  const plain = path.resolve('server.js');
  assert.equal(isMainModule(plain, pathToFileURL(plain).href), true);
  // Relative argv[1] resolves against cwd.
  assert.equal(isMainModule('server.js', pathToFileURL(path.resolve('server.js')).href), true);
});

test('isMainModule: false when imported / different entry / no argv[1]', () => {
  const self = path.resolve('server.js');
  assert.equal(isMainModule(path.resolve('test/env.test.js'), pathToFileURL(self).href), false);
  assert.equal(isMainModule(undefined, pathToFileURL(self).href), false);
  assert.equal(isMainModule('', pathToFileURL(self).href), false);
});
