// Pure metric helpers — shared by server enrichment and unit tests.

/** Turnover ratio = 24h volume (USD) / current reserve (USD). Null when reserve is missing/zero. */
export function turnoverRatio(volume24hUsd, reserveUsd) {
  if (!Number.isFinite(volume24hUsd) || !Number.isFinite(reserveUsd) || reserveUsd <= 0) return null;
  return volume24hUsd / reserveUsd;
}

/** Percentile rank (0..1) of value within values; ties get the average rank. */
export function percentileRank(value, values) {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length || !Number.isFinite(value)) return null;
  let below = 0, equal = 0;
  for (const v of sorted) { if (v < value) below++; else if (v === value) equal++; }
  return (below + equal / 2) / sorted.length;
}

/**
 * Divergence score = percentile(turnover) - percentile(reserve), in [-1, 1].
 * Positive: trading activity ranks far above liquidity depth ("hot but shallow").
 * Negative: deep reserves but quiet trading ("deep but idle").
 */
export function classifyDivergence(score) {
  if (score === null || score === undefined || !Number.isFinite(score)) return 'insufficient-data';
  if (score >= 0.35) return 'hot-shallow';
  if (score <= -0.35) return 'deep-idle';
  return 'balanced';
}

export const DIVERGENCE_LABELS = {
  'hot-shallow': 'Hot but shallow — turnover rank ≫ liquidity rank',
  'deep-idle': 'Deep but idle — liquidity rank ≫ turnover rank',
  balanced: 'Balanced — activity and depth rank together',
  'insufficient-data': 'Insufficient data',
};

/** Enrich raw pools with ratio + divergence. Input pools are not mutated. */
export function enrichPools(pools) {
  const withRatio = pools.map((p) => ({ ...p, turnoverRatio: turnoverRatio(p.volume24hUsd, p.reserveUsd) }));
  const reserves = withRatio.map((p) => p.reserveUsd);
  const ratios = withRatio.map((p) => p.turnoverRatio);
  return withRatio.map((p) => {
    const reservePct = percentileRank(p.reserveUsd, reserves);
    const turnoverPct = percentileRank(p.turnoverRatio, ratios);
    const divergenceScore = reservePct === null || turnoverPct === null ? null : turnoverPct - reservePct;
    return { ...p, reservePercentile: reservePct, turnoverPercentile: turnoverPct, divergenceScore, divergence: classifyDivergence(divergenceScore) };
  });
}

/** Sort copy by key ('reserveUsd' | 'volume24hUsd' | 'turnoverRatio' | 'divergenceScore' | 'name'), nulls last. */
export function sortPools(pools, key = 'reserveUsd', dir = 'desc') {
  const sign = dir === 'asc' ? 1 : -1;
  return [...pools].sort((a, b) => {
    const av = a[key], bv = b[key];
    if (av === null || av === undefined) return 1;
    if (bv === null || bv === undefined) return -1;
    if (typeof av === 'string') return sign * av.localeCompare(bv);
    return sign * (av - bv);
  });
}

export function filterPools(pools, { dex = 'all', stablecoin = 'all', divergence = 'all', minReserveUsd = 0 } = {}) {
  return pools.filter((p) =>
    (dex === 'all' || p.dex === dex) &&
    (stablecoin === 'all' || p.baseSymbol === stablecoin || p.quoteSymbol === stablecoin) &&
    (divergence === 'all' || p.divergence === divergence) &&
    (p.reserveUsd ?? 0) >= minReserveUsd);
}
