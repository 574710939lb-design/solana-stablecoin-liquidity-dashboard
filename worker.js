import { loadConfig } from './src/config.js';
import { DashboardService } from './src/service.js';

let service;


function dashboard(env) {
  service ??= new DashboardService(loadConfig({
    DATA_MODE: 'coingecko',
    COINGECKO_API_KEY: env.COINGECKO_API_KEY,
    SOLANA_RPC_URL: 'https://public-solana-mainnet.rpcnode.dev',
    CACHE_TTL_MS: '180000',
  }), { fetchImpl: (url, options) => fetch(url, options) });
  return service.getDashboard();
}

function publicView(data) {
  const { warning, error, ...view } = data;
  if (error) view.error = 'The market data source is temporarily unavailable.';
  if (warning) view.warning = 'Showing the last available data snapshot.';
  view.pools = view.pools.map(({
    name, dex, address, stablecoins, reserveUsd, volume24hUsd,
    turnoverRatio, txns24h, divergenceScore, divergence,
  }) => ({
    name, dex, address: address.slice(0, 18), stablecoins, reserveUsd, volume24hUsd,
    turnoverRatio, txns24h, divergenceScore, divergence,
  }));
  view.mintSupplies = view.mintSupplies.map(({ symbol, mint, uiSupply, decimals, verifiedOnChain }) =>
    ({ symbol, mint, uiSupply, decimals, verifiedOnChain }));
  return view;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== '/' && url.pathname !== '/index.html') return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }

    const assetRequest = new Request(new URL('/', url));
    const cacheKey = new Request(new URL('/?cache=3', url));
    const cached = await caches.default.match(cacheKey);
    if (cached) return request.method === 'HEAD' ? new Response(null, cached) : cached;

    const [asset, result] = await Promise.all([env.ASSETS.fetch(assetRequest), dashboard(env)]);
    const data = publicView(result);
    const failureCode = /HTTP (401|403|429|5\d\d)/.exec(result.error || '')?.[1] ?? (result.error?.includes('Refusing to call') ? 'configuration' : 'unavailable');
    const json = JSON.stringify(data).replaceAll('<', '\\u003c');
    const page = new HTMLRewriter()
      .on('#meta', {
        element(element) {
          element.after('<p class="meta">Data by <a href="https://www.coingecko.com/en/api">CoinGecko API</a> · On-chain data powered by <a href="https://www.geckoterminal.com/">GeckoTerminal</a></p>', { html: true });
        },
      })
      .on('#cards', {
        element(element) {
          element.after('<p class="meta">Reserves use USD estimates reported by the data source. Token pricing outliers can skew the sample total. This total represents the sampled pools only.</p>', { html: true });
        },
      })
      .on('body', {
        element(element) {
          element.prepend('<script type="application/json" id="demo-data">' + json + '</script>', { html: true });
        },
      })
      .transform(asset);
    const response = new Response(page.body, {
      status: data.ok ? 200 : 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': data.ok && !data.cache?.stale ? 'public, max-age=60, s-maxage=180' : 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Demo-Upstream': data.ok ? 'ok' : failureCode },
    });
    if (data.ok && !data.cache?.stale) ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return request.method === 'HEAD' ? new Response(null, response) : response;
  },
};



