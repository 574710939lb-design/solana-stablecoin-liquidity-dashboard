// Read-only Solana JSON-RPC verification (no wallet, no signing, no transactions).

export function buildRpcRequest(method, params, id = 1) {
  return { jsonrpc: '2.0', id, method, params };
}

/** Parse a getTokenSupply result: { value: { amount, decimals, uiAmount } }. */
export function parseTokenSupply(json) {
  if (json?.error) throw new Error(`Solana RPC error: ${json.error.message ?? JSON.stringify(json.error)}`);
  const v = json?.result?.value;
  if (!v) return null;
  return { uiSupply: v.uiAmount ?? null, decimals: v.decimals ?? null, rawAmount: v.amount ?? null, slot: json.result.context?.slot ?? null };
}

export class SolanaRpcProvider {
  constructor({ rpcUrl, fetchImpl = fetch, timeoutMs = 8000 } = {}) {
    this.rpcUrl = rpcUrl; this.fetchImpl = fetchImpl; this.timeoutMs = timeoutMs;
  }
  async call(method, params) {
    const res = await this.fetchImpl(this.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildRpcRequest(method, params)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
    return res.json();
  }
  /** Verify each mint exists on-chain and read its supply. Failures are per-mint, not fatal. */
  async fetchMintSupplies(stablecoins) {
    const out = [];
    for (const coin of stablecoins) {
      try {
        const supply = parseTokenSupply(await this.call('getTokenSupply', [coin.mint]));
        out.push({ symbol: coin.symbol, mint: coin.mint, uiSupply: supply?.uiSupply ?? null, decimals: supply?.decimals ?? coin.decimals, slot: supply?.slot ?? null, verifiedOnChain: supply !== null, source: 'solana-rpc-getTokenSupply' });
      } catch (err) {
        out.push({ symbol: coin.symbol, mint: coin.mint, uiSupply: null, decimals: coin.decimals, slot: null, verifiedOnChain: false, source: 'solana-rpc-getTokenSupply', error: String(err.message ?? err) });
      }
    }
    return out;
  }
}
