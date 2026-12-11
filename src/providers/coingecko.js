// CoinGecko onchain (GeckoTerminal-style) provider.
// Live mode uses the CoinGecko Analyst (pro) API with a server-side env key.
// Field names below were verified 2026-12-11 against the public, keyless
// GeckoTerminal API (api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}/pools):
//   attributes.reserve_in_usd, attributes.volume_usd.h24,
//   attributes.transactions.h24.{buys,sells}, attributes.price_change_percentage.h24,
//   relationships.dex.data.id, attributes.name / address,
//   relationships.base_token.data.id / relationships.quote_token.data.id
//   (token ids are "<network>_<mint>", e.g. "solana_EPjFWdd5…TDt1v").
// The pro onchain endpoints return the same pool shape; re-verify once a key exists.
//
// Sample membership is decided ONLY by matching base_token/quote_token mint
// addresses against the verified stablecoin mint table — never by the pool
// display name. Display names carry fee tiers ("USDC / SOL 0.25%") and
// same-symbol impostors / bridged wrappers share symbols, so name matching
// both misses real pools and admits wrong ones.
//
// Sampling: exactly POOL_PAGES_PER_MINT page(s) per stablecoin mint
// (page=1 only in v1; page size is API-defined — the public GeckoTerminal
// endpoint returns up to 20 pools per page, re-verify against pro).
// Order: fetch per mint → parse → verified-mint match filter → DEX-scope
// filter → dedupe by pool address (first occurrence wins).

export const COINGECKO_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
export const GECKOTERMINAL_PUBLIC_BASE = 'https://api.geckoterminal.com/api/v2';
export const POOL_PAGES_PER_MINT = 1;

/** Build (but do not send) the request for pools of one token. Key goes in header only. */
export function buildPoolsRequest({ mint, apiKey, base = COINGECKO_PRO_BASE, page = 1 }) {
  if (!mint) throw new Error('mint is required');
  const url = `${base}/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/pools?page=${page}`;
  const headers = { accept: 'application/json' };
  if (apiKey) headers['x-cg-pro-api-key'] = apiKey;
  return { url, headers };
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** Extract the mint from a relationships token id ("solana_<mint>" or a bare mint). */
export function mintFromTokenId(id) {
  if (!id || typeof id !== 'string') return null;
  const idx = id.indexOf('_');
  const mint = idx === -1 ? id : id.slice(idx + 1);
  return mint || null;
}

// Display-only cleanup: "SOL 0.25%" -> "SOL". Never used for sample membership.
const cleanDisplaySymbol = (s) => s.replace(/\s+\d+(?:\.\d+)?%$/, '').trim();

/**
 * Parse a GeckoTerminal/CoinGecko-onchain pools payload into dashboard pool rows.
 * `stablecoinMints`: Set of verified Solana mint addresses.
 * `symbolByMint`: Map mint -> symbol, for labelling matched stablecoins.
 * A pool involves a sample stablecoin iff its base_token or quote_token mint
 * is in the verified table; missing relationship fields => no match.
 */
export function parsePoolsResponse(json, { stablecoinMints = new Set(), symbolByMint = new Map() } = {}) {
  const rows = Array.isArray(json?.data) ? json.data : [];
  return rows.map((row) => {
    const a = row.attributes ?? {};
    const rel = row.relationships ?? {};
    const baseMint = mintFromTokenId(rel.base_token?.data?.id);
    const quoteMint = mintFromTokenId(rel.quote_token?.data?.id);
    const [rawBase = '', rawQuote = ''] = String(a.name ?? '').split('/').map((s) => s.trim());
    // Prefer the verified symbol for matched mints; display name only otherwise.
    const baseSymbol = (baseMint && symbolByMint.get(baseMint)) || cleanDisplaySymbol(rawBase);
    const quoteSymbol = (quoteMint && symbolByMint.get(quoteMint)) || cleanDisplaySymbol(rawQuote);
    const stablecoins = [baseMint, quoteMint]
      .filter((m) => m && stablecoinMints.has(m))
      .map((m) => symbolByMint.get(m) ?? m);
    const buys = num(a.transactions?.h24?.buys), sells = num(a.transactions?.h24?.sells);
    return {
      address: a.address ?? row.id ?? null,
      name: a.name ?? 'Unknown pool',
      dex: rel.dex?.data?.id ?? 'unknown',
      baseSymbol, quoteSymbol, baseMint, quoteMint,
      stablecoins,
      involvesStablecoin: stablecoins.length > 0,
      reserveUsd: num(a.reserve_in_usd),
      volume24hUsd: num(a.volume_usd?.h24),
      txns24h: buys === null || sells === null ? null : buys + sells,
      priceChange24hPct: num(a.price_change_percentage?.h24),
      poolCreatedAt: a.pool_created_at ?? null,
    };
  }).filter((p) => p.address);
}

export class CoinGeckoProvider {
  constructor({ apiKey, fetchImpl = fetch, timeoutMs = 8000, base = COINGECKO_PRO_BASE, pagesPerMint = POOL_PAGES_PER_MINT } = {}) {
    this.apiKey = apiKey; this.fetchImpl = fetchImpl; this.timeoutMs = timeoutMs; this.base = base;
    this.pagesPerMint = pagesPerMint;
    this.mode = 'coingecko';
  }
  async fetchPoolsForMint(mint, opts = {}, page = 1) {
    if (!this.apiKey) throw new Error('COINGECKO_API_KEY is not set (server env). Refusing to call live API without a key.');
    const { url, headers } = buildPoolsRequest({ mint, apiKey: this.apiKey, base: this.base, page });
    const res = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw new Error(`CoinGecko onchain pools request failed: HTTP ${res.status}`);
    return parsePoolsResponse(await res.json(), opts);
  }
  /**
   * Fetch POOL_PAGES_PER_MINT page(s) per stablecoin mint, keep pools whose
   * base/quote mint matches the verified table, filter to DEX scope, dedupe
   * by pool address (first occurrence wins).
   */
  async fetchPools(stablecoins, { dexesInScope = [] } = {}) {
    const stablecoinMints = new Set(stablecoins.map((s) => s.mint));
    const symbolByMint = new Map(stablecoins.map((s) => [s.mint, s.symbol]));
    const byAddress = new Map();
    for (const coin of stablecoins) {
      for (let page = 1; page <= this.pagesPerMint; page++) {
        const pools = await this.fetchPoolsForMint(coin.mint, { stablecoinMints, symbolByMint }, page);
        for (const pool of pools) {
          if (!pool.involvesStablecoin) continue;
          if (dexesInScope.length && !dexesInScope.includes(pool.dex)) continue;
          if (!byAddress.has(pool.address)) byAddress.set(pool.address, pool);
        }
      }
    }
    return { pools: [...byAddress.values()], source: 'coingecko-onchain', isTestData: false };
  }
}
