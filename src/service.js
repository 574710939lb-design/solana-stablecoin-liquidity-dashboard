import { STABLECOINS, DEXES_IN_SCOPE } from './config.js';
import { enrichPools, DIVERGENCE_LABELS } from './metrics.js';
import { TtlCache } from './cache.js';
import { FixtureProvider } from './providers/fixture.js';
import { CoinGeckoProvider } from './providers/coingecko.js';
import { SolanaRpcProvider } from './providers/solanaRpc.js';

export const FORMULAS = {
  turnoverRatio: 'turnoverRatio = volume24hUsd / reserveUsd (24h traded volume per dollar of current pool reserve)',
  divergenceScore: 'divergenceScore = percentileRank(turnoverRatio) − percentileRank(reserveUsd) within the sample, in [−1, 1]; ≥ +0.35 = hot but shallow, ≤ −0.35 = deep but idle',
  reserveHistory: 'Historical reserve series: UNAVAILABLE in v1 — no real reserve-history source wired yet. OHLCV volume is never used as a reserve substitute; history will come from real reserve history or our own timestamped snapshots.',
};

export function buildProviders(config, deps = {}) {
  if (config.dataMode === 'coingecko') {
    return {
      pools: new CoinGeckoProvider({ apiKey: config.coingeckoApiKey, timeoutMs: config.upstreamTimeoutMs, fetchImpl: deps.fetchImpl }),
      mints: new SolanaRpcProvider({ rpcUrl: config.solanaRpcUrl, timeoutMs: config.upstreamTimeoutMs, fetchImpl: deps.fetchImpl }),
    };
  }
  const fixture = new FixtureProvider(deps.fixturePath);
  return { pools: fixture, mints: fixture };
}

export class DashboardService {
  constructor(config, deps = {}) {
    this.config = config;
    this.providers = deps.providers ?? buildProviders(config, deps);
    this.cache = deps.cache ?? new TtlCache(config.cacheTtlMs);
    this.now = deps.now ?? (() => new Date());
  }

  async getDashboard() {
    const cached = this.cache.get('dashboard');
    if (cached?.fresh) return { ...cached.value, cache: { hit: true, ageMs: cached.ageMs } };
    try {
      const value = await this.load();
      this.cache.set('dashboard', value);
      return { ...value, cache: { hit: false, ageMs: 0 } };
    } catch (err) {
      if (cached) return { ...cached.value, cache: { hit: true, stale: true, ageMs: cached.ageMs }, warning: `Upstream failed (${err.message}); serving stale cache.` };
      return this.errorPayload(err);
    }
  }

  async load() {
    const [{ pools, source, isTestData }, mintSupplies] = await Promise.all([
      this.providers.pools.fetchPools(STABLECOINS, { dexesInScope: DEXES_IN_SCOPE }),
      this.providers.mints.fetchMintSupplies(STABLECOINS),
    ]);
    const enriched = enrichPools(pools);
    const totals = {
      poolCount: enriched.length,
      totalReserveUsd: sum(enriched.map((p) => p.reserveUsd)),
      totalVolume24hUsd: sum(enriched.map((p) => p.volume24hUsd)),
    };
    totals.aggregateTurnoverRatio = totals.totalReserveUsd > 0 ? totals.totalVolume24hUsd / totals.totalReserveUsd : null;
    return {
      ok: true,
      mode: this.config.dataMode,
      isTestData,
      testDataNotice: isTestData ? 'TEST DATA / 测试数据 — synthetic fixtures for development and demo. Not live market data; do not draw market conclusions.' : null,
      generatedAt: this.now().toISOString(),
      sample: {
        stablecoins: STABLECOINS,
        dexesInScope: DEXES_IN_SCOPE,
        description: 'Pools involving USDC, USDT, PYUSD or EURC on Raydium (incl. CLMM), Orca and Meteora (incl. DLMM). Fixture mode: 10 invented pools with placeholder addresses.',
      },
      sources: {
        pools: source,
        mintSupply: mintSupplies[0]?.source ?? null,
        attribution: 'Pool market data powered by CoinGecko (onchain / GeckoTerminal). Mint supply verified via read-only Solana JSON-RPC getTokenSupply.',
      },
      formulas: FORMULAS,
      divergenceLabels: DIVERGENCE_LABELS,
      reserveHistory: { available: false, note: FORMULAS.reserveHistory },
      totals,
      pools: enriched,
      mintSupplies,
      empty: enriched.length === 0,
    };
  }

  errorPayload(err) {
    return {
      ok: false, mode: this.config.dataMode, isTestData: this.config.dataMode !== 'coingecko',
      generatedAt: this.now().toISOString(), pools: [], mintSupplies: [], empty: true,
      error: String(err.message ?? err),
      hint: this.config.dataMode === 'coingecko' && !this.config.coingeckoApiKey
        ? 'DATA_MODE=coingecko but COINGECKO_API_KEY is empty. Set it in the server environment (never in the browser) or use DATA_MODE=fixture.'
        : 'Upstream request failed or timed out. Check network / RPC URL, then retry.',
      sources: { attribution: 'Pool market data powered by CoinGecko (onchain / GeckoTerminal).' },
      formulas: FORMULAS, reserveHistory: { available: false, note: FORMULAS.reserveHistory },
    };
  }
}

function sum(values) { return values.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0); }
