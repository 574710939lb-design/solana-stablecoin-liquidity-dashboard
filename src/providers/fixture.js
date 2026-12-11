import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(here, '..', '..', 'fixtures', 'pools.json');

/** Demo provider: synthetic fixtures only. Always labelled TEST DATA upstream. */
export class FixtureProvider {
  constructor(fixturePath = FIXTURE_PATH) { this.fixturePath = fixturePath; this.mode = 'fixture'; }
  async load() { return JSON.parse(await readFile(this.fixturePath, 'utf8')); }
  async fetchPools() {
    const data = await this.load();
    return { pools: data.pools, source: 'synthetic-fixtures', isTestData: true };
  }
  async fetchMintSupplies(stablecoins) {
    const data = await this.load();
    const bySymbol = new Map(data.mintSupplyFixture.map((m) => [m.symbol, m]));
    return stablecoins.map((s) => ({
      symbol: s.symbol, mint: s.mint,
      uiSupply: bySymbol.get(s.symbol)?.uiSupply ?? null,
      decimals: bySymbol.get(s.symbol)?.decimals ?? s.decimals,
      verifiedOnChain: false, source: 'synthetic-fixtures',
    }));
  }
}
