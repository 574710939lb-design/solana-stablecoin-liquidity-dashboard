import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPoolsRequest, parsePoolsResponse, CoinGeckoProvider } from '../src/providers/coingecko.js';
import { buildRpcRequest, parseTokenSupply, SolanaRpcProvider } from '../src/providers/solanaRpc.js';
import { FixtureProvider } from '../src/providers/fixture.js';
import { STABLECOINS } from '../src/config.js';

const [USDC, USDT, PYUSD] = STABLECOINS;
const MINTS = new Set(STABLECOINS.map((s) => s.mint));
const SYMBOL_BY_MINT = new Map(STABLECOINS.map((s) => [s.mint, s.symbol]));
const tok = (mint) => ({ data: { id: `solana_${mint}`, type: 'token' } });

// Response shape copied from the real public GeckoTerminal payload structure
// (verified 2026-12-11); values here are invented for the test.
const SAMPLE_PAYLOAD = {
  data: [{
    id: 'solana_POOLADDR', type: 'pool',
    attributes: {
      address: 'POOLADDR', name: 'PYUSD / USDC', pool_created_at: '2025-01-01T00:00:00Z',
      reserve_in_usd: '15800000.5', volume_usd: { h24: '7400000.25' },
      transactions: { h24: { buys: 3000, sells: 2210 } },
      price_change_percentage: { h24: '0.01' },
    },
    relationships: { dex: { data: { id: 'orca', type: 'dex' } }, base_token: tok(PYUSD.mint), quote_token: tok(USDC.mint) },
  }, {
    id: 'solana_BROKEN', type: 'pool',
    attributes: { address: 'BROKEN', name: 'SOL / USDC', reserve_in_usd: null, volume_usd: {} },
    relationships: { dex: { data: { id: 'raydium-clmm', type: 'dex' } }, base_token: tok('So11111111111111111111111111111111111111112'), quote_token: tok(USDC.mint) },
  }],
};

test('buildPoolsRequest: pro onchain URL, key only in header', () => {
  const { url, headers } = buildPoolsRequest({ mint: STABLECOINS[0].mint, apiKey: 'TEST-KEY-NOT-REAL' });
  assert.match(url, /^https:\/\/pro-api\.coingecko\.com\/api\/v3\/onchain\/networks\/solana\/tokens\/.+\/pools\?page=1$/);
  assert.equal(headers['x-cg-pro-api-key'], 'TEST-KEY-NOT-REAL');
  assert.ok(!url.includes('TEST-KEY-NOT-REAL'));
});

test('parsePoolsResponse: maps reserve/volume/txns, null-safe, mint-matched', () => {
  const pools = parsePoolsResponse(SAMPLE_PAYLOAD, { stablecoinMints: MINTS, symbolByMint: SYMBOL_BY_MINT });
  assert.equal(pools.length, 2);
  assert.equal(pools[0].reserveUsd, 15800000.5);
  assert.equal(pools[0].volume24hUsd, 7400000.25);
  assert.equal(pools[0].txns24h, 5210);
  assert.equal(pools[0].dex, 'orca');
  assert.equal(pools[0].baseMint, PYUSD.mint);
  assert.equal(pools[0].quoteMint, USDC.mint);
  assert.deepEqual(pools[0].stablecoins, ['PYUSD', 'USDC']);
  assert.equal(pools[0].involvesStablecoin, true);
  assert.equal(pools[1].reserveUsd, null);
  assert.equal(pools[1].volume24hUsd, null);
  assert.deepEqual(parsePoolsResponse({}), []);
  assert.deepEqual(parsePoolsResponse(null), []);
});

test('parsePoolsResponse: fee-tier suffix in display name still matches by mint', () => {
  const payload = { data: [{
    id: 'solana_FEEPOOL', type: 'pool',
    attributes: { address: 'FEEPOOL', name: 'USDC / SOL 0.25%', reserve_in_usd: '1000', volume_usd: { h24: '10' } },
    relationships: { dex: { data: { id: 'orca', type: 'dex' } }, base_token: tok(USDC.mint), quote_token: tok('So11111111111111111111111111111111111111112') },
  }] };
  const [pool] = parsePoolsResponse(payload, { stablecoinMints: MINTS, symbolByMint: SYMBOL_BY_MINT });
  assert.equal(pool.involvesStablecoin, true);
  assert.deepEqual(pool.stablecoins, ['USDC']);
  assert.equal(pool.quoteSymbol, 'SOL'); // fee suffix stripped for display/filter
});

test('parsePoolsResponse: same symbol, different mint (impostor/wrapper) does NOT match', () => {
  const payload = { data: [{
    id: 'solana_FAKEPOOL', type: 'pool',
    attributes: { address: 'FAKEPOOL', name: 'USDC / USDT', reserve_in_usd: '999999', volume_usd: { h24: '10' } },
    relationships: {
      dex: { data: { id: 'orca', type: 'dex' } },
      base_token: tok('FakeUsdcMint1111111111111111111111111111111'),
      quote_token: tok('BridgedUsdtMint111111111111111111111111111'),
    },
  }] };
  const [pool] = parsePoolsResponse(payload, { stablecoinMints: MINTS, symbolByMint: SYMBOL_BY_MINT });
  assert.equal(pool.involvesStablecoin, false);
  assert.deepEqual(pool.stablecoins, []);
});

test('parsePoolsResponse: missing token relationships => no match, no crash', () => {
  const payload = { data: [
    { id: 'solana_NOREL', type: 'pool',
      attributes: { address: 'NOREL', name: 'USDC / SOL', reserve_in_usd: '5', volume_usd: { h24: '1' } },
      relationships: { dex: { data: { id: 'orca', type: 'dex' } } } },
    { id: 'solana_NOREL2', type: 'pool',
      attributes: { address: 'NOREL2', name: 'USDC / SOL', reserve_in_usd: '5', volume_usd: { h24: '1' } } },
  ] };
  const pools = parsePoolsResponse(payload, { stablecoinMints: MINTS, symbolByMint: SYMBOL_BY_MINT });
  assert.equal(pools.length, 2);
  assert.ok(pools.every((p) => p.involvesStablecoin === false && p.baseMint === null && p.quoteMint === null));
});

test('CoinGeckoProvider: same-name different-mint pool filtered out of sample (mock fetch)', async () => {
  const payload = { data: [
    SAMPLE_PAYLOAD.data[0],
    { id: 'solana_FAKEPOOL', type: 'pool',
      attributes: { address: 'FAKEPOOL', name: 'USDC / USDT', reserve_in_usd: '999999', volume_usd: { h24: '10' } },
      relationships: { dex: { data: { id: 'orca', type: 'dex' } },
        base_token: tok('FakeUsdcMint1111111111111111111111111111111'),
        quote_token: tok('BridgedUsdtMint111111111111111111111111111') } },
  ] };
  const p = new CoinGeckoProvider({ apiKey: 'TEST-KEY-NOT-REAL', fetchImpl: async () => ({ ok: true, json: async () => payload }) });
  const { pools } = await p.fetchPools([USDC], { dexesInScope: ['orca'] });
  assert.deepEqual(pools.map((x) => x.address), ['POOLADDR']);
});

test('CoinGeckoProvider: refuses live call without key', async () => {
  const p = new CoinGeckoProvider({ apiKey: '' });
  await assert.rejects(() => p.fetchPoolsForMint(STABLECOINS[0].mint), /COINGECKO_API_KEY is not set/);
});

test('CoinGeckoProvider: dedupes pools across mints, filters DEX scope (mock fetch)', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => SAMPLE_PAYLOAD }; };
  const p = new CoinGeckoProvider({ apiKey: 'TEST-KEY-NOT-REAL', fetchImpl });
  const { pools, isTestData } = await p.fetchPools(STABLECOINS.slice(0, 2), { dexesInScope: ['orca'] });
  assert.equal(calls, 2);
  assert.equal(isTestData, false);
  assert.deepEqual(pools.map((x) => x.address), ['POOLADDR']); // deduped + raydium filtered out
});

test('CoinGeckoProvider: HTTP error surfaces', async () => {
  const p = new CoinGeckoProvider({ apiKey: 'TEST-KEY-NOT-REAL', fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(() => p.fetchPoolsForMint(STABLECOINS[0].mint), /HTTP 429/);
});

test('Solana RPC: request shape + supply parsing + per-mint failure isolation', async () => {
  assert.deepEqual(buildRpcRequest('getTokenSupply', ['MINT']), { jsonrpc: '2.0', id: 1, method: 'getTokenSupply', params: ['MINT'] });
  assert.deepEqual(
    parseTokenSupply({ result: { context: { slot: 123 }, value: { amount: '1000000', decimals: 6, uiAmount: 1 } } }),
    { uiSupply: 1, decimals: 6, rawAmount: '1000000', slot: 123 });
  assert.throws(() => parseTokenSupply({ error: { message: 'bad mint' } }), /bad mint/);

  let n = 0;
  const rpc = new SolanaRpcProvider({
    rpcUrl: 'http://localhost:8899',
    fetchImpl: async () => {
      n++;
      if (n === 2) throw new Error('network down');
      return { ok: true, json: async () => ({ result: { context: { slot: 7 }, value: { amount: '5', decimals: 6, uiAmount: 5 } } }) };
    },
  });
  const supplies = await rpc.fetchMintSupplies(STABLECOINS.slice(0, 3));
  assert.equal(supplies[0].verifiedOnChain, true);
  assert.equal(supplies[1].verifiedOnChain, false);
  assert.match(supplies[1].error, /network down/);
  assert.equal(supplies[2].verifiedOnChain, true);
});

test('FixtureProvider: labelled test data, 10 pools, unverified mint supplies', async () => {
  const fx = new FixtureProvider();
  const { pools, isTestData, source } = await fx.fetchPools();
  assert.equal(isTestData, true);
  assert.equal(source, 'synthetic-fixtures');
  assert.equal(pools.length, 10);
  const supplies = await fx.fetchMintSupplies(STABLECOINS);
  assert.ok(supplies.every((s) => s.verifiedOnChain === false));
});
