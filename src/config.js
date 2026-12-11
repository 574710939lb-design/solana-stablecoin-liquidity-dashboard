// Verified Solana stablecoin mints (see README "Mint verification" for sources).
export const STABLECOINS = [
  { symbol: 'USDC', name: 'USD Coin', issuer: 'Circle', decimals: 6, mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  { symbol: 'USDT', name: 'Tether USD', issuer: 'Tether', decimals: 6, mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' },
  { symbol: 'PYUSD', name: 'PayPal USD', issuer: 'Paxos (for PayPal)', decimals: 6, mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo' },
  { symbol: 'EURC', name: 'Euro Coin', issuer: 'Circle', decimals: 6, mint: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr' },
];

// DEXes in scope for the sample (pool selection is by token, then filtered to these DEX ids when live).
export const DEXES_IN_SCOPE = ['raydium-clmm', 'raydium', 'orca', 'meteora', 'meteora-dlmm'];

export function loadConfig(env = process.env) {
  return {
    // Key is read server-side only and never serialized into any response.
    coingeckoApiKey: env.COINGECKO_API_KEY || '',
    dataMode: (env.DATA_MODE || 'fixture').toLowerCase(),
    solanaRpcUrl: env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com',
    port: Number(env.PORT || 4173),
    cacheTtlMs: Number(env.CACHE_TTL_MS || 60000),
    upstreamTimeoutMs: Number(env.UPSTREAM_TIMEOUT_MS || 8000),
  };
}
