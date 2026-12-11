import test from 'node:test';
import assert from 'node:assert/strict';
import { turnoverRatio, percentileRank, classifyDivergence, enrichPools, sortPools, filterPools } from '../src/metrics.js';
import { TtlCache } from '../src/cache.js';

test('turnoverRatio: volume/reserve, null on zero/missing reserve', () => {
  assert.equal(turnoverRatio(50, 100), 0.5);
  assert.equal(turnoverRatio(50, 0), null);
  assert.equal(turnoverRatio(null, 100), null);
  assert.equal(turnoverRatio(50, undefined), null);
});

test('percentileRank: extremes and ties', () => {
  assert.equal(percentileRank(10, [10, 20, 30]), 0.5 / 3);
  assert.equal(percentileRank(30, [10, 20, 30]), 2.5 / 3);
  assert.equal(percentileRank(20, [20, 20]), 0.5);
  assert.equal(percentileRank(null, [1, 2]), null);
});

test('classifyDivergence thresholds', () => {
  assert.equal(classifyDivergence(0.35), 'hot-shallow');
  assert.equal(classifyDivergence(-0.35), 'deep-idle');
  assert.equal(classifyDivergence(0.1), 'balanced');
  assert.equal(classifyDivergence(null), 'insufficient-data');
});

test('enrichPools flags hot-shallow vs deep-idle and does not mutate input', () => {
  const pools = [
    { name: 'deep', reserveUsd: 1000, volume24hUsd: 10 },
    { name: 'mid', reserveUsd: 500, volume24hUsd: 250 },
    { name: 'hot', reserveUsd: 100, volume24hUsd: 400 },
  ];
  const out = enrichPools(pools);
  assert.equal(out.find((p) => p.name === 'hot').divergence, 'hot-shallow');
  assert.equal(out.find((p) => p.name === 'deep').divergence, 'deep-idle');
  assert.equal(pools[0].turnoverRatio, undefined);
});

test('sortPools: desc default, nulls last both directions', () => {
  const pools = [{ name: 'a', reserveUsd: 5 }, { name: 'b', reserveUsd: null }, { name: 'c', reserveUsd: 9 }];
  assert.deepEqual(sortPools(pools, 'reserveUsd', 'desc').map((p) => p.name), ['c', 'a', 'b']);
  assert.deepEqual(sortPools(pools, 'reserveUsd', 'asc').map((p) => p.name), ['a', 'c', 'b']);
});

test('filterPools: dex/stablecoin/divergence/min reserve', () => {
  const pools = [
    { dex: 'orca', baseSymbol: 'PYUSD', quoteSymbol: 'USDC', divergence: 'balanced', reserveUsd: 100 },
    { dex: 'raydium', baseSymbol: 'SOL', quoteSymbol: 'USDT', divergence: 'hot-shallow', reserveUsd: 50 },
  ];
  assert.equal(filterPools(pools, { stablecoin: 'PYUSD' }).length, 1);
  assert.equal(filterPools(pools, { divergence: 'hot-shallow' }).length, 1);
  assert.equal(filterPools(pools, { minReserveUsd: 60 }).length, 1);
  assert.equal(filterPools(pools, {}).length, 2);
});

test('TtlCache: fresh then stale', () => {
  let now = 1000;
  const cache = new TtlCache(500, () => now);
  cache.set('k', 42);
  assert.equal(cache.get('k').fresh, true);
  now += 600;
  const hit = cache.get('k');
  assert.equal(hit.fresh, false);
  assert.equal(hit.value, 42); // stale value still available for stale-on-error
  assert.equal(cache.get('missing'), null);
});
