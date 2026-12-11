import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from './src/config.js';
import { loadDotEnv } from './src/env.js';
import { DashboardService } from './src/service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// .env fills unset keys only; real environment values take precedence.
loadDotEnv(path.join(here, '.env'));
const config = loadConfig();
const service = new DashboardService(config);

const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/index.html': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
};

export function createApp(svc = service) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/dashboard') {
        const payload = await svc.getDashboard();
        res.writeHead(payload.ok ? 200 : 502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(payload));
      }
      if (url.pathname === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, mode: config.dataMode, hasCoinGeckoKey: Boolean(config.coingeckoApiKey) }));
      }
      const file = STATIC[url.pathname];
      if (file) {
        const body = await readFile(path.join(here, file[0]));
        res.writeHead(200, { 'content-type': file[1] });
        return res.end(body);
      }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(err.message ?? err) }));
    }
  });
}

/**
 * True when this file is the process entry point (`node server.js` / npm start),
 * false when imported (tests). pathToFileURL handles Windows drive letters,
 * backslashes and percent-escaping (spaces, #, …) that a hand-built
 * `file://${process.argv[1]}` string gets wrong.
 */
export function isMainModule(argv1 = process.argv[1], moduleUrl = import.meta.url) {
  if (!argv1) return false;
  return pathToFileURL(path.resolve(argv1)).href === moduleUrl;
}

if (isMainModule()) {
  createApp().listen(config.port, () => {
    console.log(`Solana stablecoin liquidity dashboard: http://localhost:${config.port} (mode=${config.dataMode}${config.dataMode === 'fixture' ? ', TEST DATA' : ''})`);
  });
}
