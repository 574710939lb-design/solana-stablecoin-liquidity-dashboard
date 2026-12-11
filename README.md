# Hot or Deep? Solana Stablecoin Pool Liquidity vs. Turnover Dashboard

Which Solana stablecoin pools trade **hot relative to their depth**, and which sit
**deep but idle**? This dashboard ranks stablecoin DEX pools (Raydium, Orca, Meteora)
by turnover — trailing-24h volume per dollar of current reserve — and by a divergence
score comparing each pool's turnover rank with its reserve rank inside the sample.
The table and insight panel highlight where relative turnover and reserve ranks differ.

- **Live demo:** https://solana-stablecoin-liquidity-demo.holdoutradar.workers.dev
- Built for Superteam Earn — Long Tail: Analytics, Data & Media with CoinGecko Data.
  New project built during the hackathon (December 2026).

![Live dashboard overview](screenshots/01-live-overview.jpg)
![Live pool table filtered to EURC](screenshots/02-live-eurc-filter.jpg)
![Live Solana mint verification and method panel](screenshots/03-live-mints-method.jpg)

Screenshots captured on December 11, 2026. Pool metrics and counts update as the API sample changes.

## Quick start

Requires **Node.js ≥ 20**. Extract this bundle and open a terminal in the dashboard folder, or clone the published repository once its URL is available. The Node.js app has no package dependencies.

```bash
npm start            # http://localhost:4173
npm test             # 30 unit tests (node:test)
```

Windows (PowerShell or cmd.exe): the same `npm start` / `npm test` commands work.

By default the app runs in **fixture mode**: synthetic demo data, banner-labelled
**TEST DATA**, fully offline, no key needed.

## Configuration

Copy `.env.example` to `.env` and edit, or set real environment variables
(real environment values always win over `.env`; a missing `.env` is fine —
`npm start` loads it with a dependency-free loader):

```bash
# Linux / macOS
cp .env.example .env
# Windows PowerShell:  Copy-Item .env.example .env
# Windows cmd.exe:     copy .env.example .env
```

| Variable | Meaning |
|---|---|
| `DATA_MODE` | `fixture` (default, synthetic TEST DATA) or `coingecko` (live) |
| `COINGECKO_API_KEY` | CoinGecko Analyst (pro) API key — **server-side only**, never sent to the browser, never commit a real key |
| `SOLANA_RPC_URL` | Read-only Solana JSON-RPC endpoint (public default) |
| `PORT` | Local preview port (default 4173) |
| `CACHE_TTL_MS` | Upstream pool-data cache TTL (default 60000) |
| `UPSTREAM_TIMEOUT_MS` | Upstream request timeout (default 8000) |

Live mode:

```bash
# Linux / macOS (bash)
DATA_MODE=coingecko COINGECKO_API_KEY="YOUR_PRIVATE_KEY" npm start
```

```powershell
# Windows PowerShell
$env:DATA_MODE = "coingecko"; $env:COINGECKO_API_KEY = "<your key>"; npm start
```

## How CoinGecko API is used

CoinGecko data drives the whole product — every metric derives from it:

- Pool reserve (`reserve_in_usd`), 24h volume (`volume_usd.h24`), 24h transaction
  counts come from CoinGecko’s on-chain (GeckoTerminal) pool data.
- Live mode calls `GET https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/{mint}/pools`
  once per sample stablecoin mint, with the Analyst key in the `x-cg-pro-api-key`
  **header, server-side only**. The key never reaches the browser. The local Node.js health route reports only whether a key is configured.
- **Sample membership is decided by mint address, not display name**: a pool counts
  only if its `base_token`/`quote_token` relationship mint matches the verified
  stablecoin mint table below. Fee-tier names ("USDC / SOL 0.25%") and same-symbol
  impostor/bridged mints are handled correctly; pools with missing token
  relationships are excluded.
- The Node.js service has a 60-second default data cache. The hosted Worker caches fresh responses for up to 180 seconds at the edge. The UI labels stale responses and surfaces upstream failures.
- Field names were verified against the public, keyless GeckoTerminal API, which
  returns the same pool shape; live Analyst mode was verified end to end on
  2026-12-11 (62 sample pools with reserve and 24h volume in that run — a
  point-in-time measurement, not a fixed live count).

Data source attribution, shown in the UI wherever the data appears:
[Data by CoinGecko API](https://www.coingecko.com/en/api)

## How Solana is used

- The sample is defined by **verified Solana mint addresses**. See the Goldsky Solana stablecoin transfer documentation and [Solana’s PYUSD page](https://solana.com/pyusd) for address references:

  | Symbol | Mint | Issuer |
  |---|---|---|
  | USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | Circle |
  | USDT | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` | Tether |
  | PYUSD | `2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo` | Paxos (for PayPal), Token-2022 |
  | EURC | `HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr` | Circle |

- Read-only JSON-RPC `getTokenSupply` runs against each verified mint (public
  endpoint by default, SOLANA_RPC_URL to override locally). The mint table shows the supply, decimals and verification result. The hosted demo uses [RpcNode](https://rpcnode.dev/public-nodes) for these read-only calls.
- No wallet connection, no signing, no transactions — read-only by design.

## Method

- **Turnover ratio** = `volume24hUsd / reserveUsd` — trailing-24h traded volume per
  dollar of current pool reserve.
- **Divergence score** = `percentileRank(turnoverRatio) − percentileRank(reserveUsd)`
  within the sample, in [−1, 1]. ≥ +0.35 → **hot but shallow**; ≤ −0.35 →
  **deep but idle**; otherwise **balanced**. It is a relative, within-sample signal,
  not an absolute risk measure.
- **Aggregate turnover** = Σ volume24h / Σ reserve over the sample. The reserve values are estimates reported by the upstream data source. Token pricing outliers can skew the sample total. The score does not measure executable trade size, slippage, or depeg probability.
- **Sample scope:** pools involving USDC, USDT, PYUSD or EURC (by verified mint) on
  Raydium (incl. CLMM), Orca, or Meteora (incl. DLMM).
- **Sampling, honestly:** one page per stablecoin mint (`page=1` only; page size is
  API-defined). Order: fetch per mint → parse → verified-mint match filter →
  DEX-scope filter → dedupe by pool address (first occurrence wins). Pools beyond
  page 1 per mint are not in the v1 sample, so long-tail pools are under-represented.
- **Historical reserve series: unavailable in v1**, labelled as such in the UI.
  OHLCV volume is never presented as reserve history.
- Fixture mode uses 10 invented pools with placeholder addresses, designed so both
  divergence signals appear. **Fixture figures are not market data** and the page
  says so in a banner.

## Architecture

```
server.js                  stdlib HTTP server: static UI + /api/dashboard + /api/health
src/env.js                 dependency-free .env loader (real env values win)
src/config.js              verified mints, DEX scope, env config (key server-side only)
src/metrics.js             turnover, percentile ranks, divergence, sort/filter (pure)
src/cache.js               TTL cache with stale-on-error
src/service.js             orchestration: providers → enrichment → payload
src/providers/fixture.js   synthetic demo data (TEST DATA)
src/providers/coingecko.js CoinGecko onchain pools: request builder + response parser
src/providers/solanaRpc.js read-only getTokenSupply verification
public/                    dashboard UI (sort/filter table, insight panel, method panel)
fixtures/pools.json        synthetic pools + mint supplies (clearly labelled)
test/                      30 node:test unit tests
```

Zero npm dependencies; Node ≥ 20 standard library only.

## Hosted demo

The Cloudflare Worker in worker.js and wrangler.toml serves the same dashboard with CoinGecko data rendered into the HTML payload for the view. The working deployment uses a server-side Cloudflare secret called COINGECKO_API_KEY. For an independent deployment, choose a Worker name in your own Cloudflare account and configure this secret using the Wrangler secret prompt. The Worker uses the public RpcNode endpoint for read-only Solana supply checks.

## Tests

`npm test` — 30 tests, all passing. Coverage: metric math and thresholds, sort/filter,
cache freshness/staleness, CoinGecko request construction (key in header, never URL)
and response parsing, mint-based sample matching (fee-tier names, same-symbol
different-mint impostors, missing token relationships), no-key refusal, dedupe/DEX
filtering with mock fetch, RPC parsing and per-mint failure isolation, fixture
labelling, empty-sample / timeout / error / stale-cache states, `.env` loading
precedence, and entry-point detection across path escaping.

## Disclosure

Muse assisted with implementation, tests and submission materials during the hackathon. Codex verified the live deployment and screenshots. Live checks ran on December 11, 2026. Offline fixtures are synthetic and visibly labelled TEST DATA.

## Attribution

[Data by CoinGecko API](https://www.coingecko.com/en/api) — pool reserve, volume and
related onchain market data. Mint supply via read-only Solana JSON-RPC.
