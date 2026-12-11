import test from 'node:test';
import assert from 'node:assert/strict';
import { DashboardService } from '../src/service.js';
import { TtlCache } from '../src/cache.js';

const baseConfig = { dataMode: 'fixture', coingeckoApiKey: '', solanaRpcUrl: 'http://localhost:8899', cacheTtlMs: 60000, upstreamTimeoutMs: 1000, port: 0 };

test('fixture mode: TEST DATA labelling, totals, reserve history unavailable', async () => {
  const svc = new DashboardService(baseConfig);
  const d = await svc.getDashboard();
  assert.equal(d.ok, true);
  assert.equal(d.isTestData, true);
  assert.match(d.testDataNotice, /TEST DATA/);
  assert.equal(d.pools.length, 10);
  assert.ok(d.totals.totalReserveUsd > 0);
  assert.ok(d.totals.aggregateTurnoverRatio > 0);
  assert.equal(d.reserveHistory.available, false);
  assert.match(d.sources.attribution, /CoinGecko/);
  assert.ok(d.pools.every((p) => p.divergence && 'turnoverRatio' in p));
  assert.ok(!JSON.stringify(d).includes('COINGECKO_API_KEY=')); // no secret material in payload
});

test('cache: second call is a hit', async () => {
  const svc = new DashboardService(baseConfig);
  const first = await svc.getDashboard();
  const second = await svc.getDashboard();
  assert.equal(first.cache.hit, false);
  assert.equal(second.cache.hit, true);
});

test('empty pools: empty flag, zero totals, no crash', async () => {
  const providers = {
    pools: { fetchPools: async () => ({ pools: [], source: 'test', isTestData: true }) },
    mints: { fetchMintSupplies: async () => [] },
  };
  const svc = new DashboardService(baseConfig, { providers });
  const d = await svc.getDashboard();
  assert.equal(d.ok, true);
  assert.equal(d.empty, true);
  assert.equal(d.totals.aggregateTurnoverRatio, null);
});

test('upstream timeout/failure with no cache: error payload with hint', async () => {
  const providers = {
    pools: { fetchPools: async () => { throw new Error('The operation timed out'); } },
    mints: { fetchMintSupplies: async () => [] },
  };
  const svc = new DashboardService(baseConfig, { providers });
  const d = await svc.getDashboard();
  assert.equal(d.ok, false);
  assert.match(d.error, /timed out/);
  assert.ok(d.hint.length > 0);
});

test('upstream failure with stale cache: serves stale + warning', async () => {
  let fail = false;
  const providers = {
    pools: { fetchPools: async () => { if (fail) throw new Error('boom'); return { pools: [{ name: 'USDC / USDT', dex: 'orca', baseSymbol: 'USDC', quoteSymbol: 'USDT', reserveUsd: 100, volume24hUsd: 50 }], source: 'test', isTestData: true }; } },
    mints: { fetchMintSupplies: async () => [] },
  };
  let now = 0;
  const cache = new TtlCache(1000, () => now);
  const svc = new DashboardService(baseConfig, { providers, cache });
  await svc.getDashboard();
  now += 5000; fail = true;
  const d = await svc.getDashboard();
  assert.equal(d.ok, true);
  assert.equal(d.cache.stale, true);
  assert.match(d.warning, /stale cache/);
});

test('coingecko mode without key: clear error, no live call attempted', async () => {
  const svc = new DashboardService({ ...baseConfig, dataMode: 'coingecko', coingeckoApiKey: '' });
  const d = await svc.getDashboard();
  assert.equal(d.ok, false);
  assert.match(d.hint, /COINGECKO_API_KEY is empty/);
});
