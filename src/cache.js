// Tiny TTL cache with stale-on-error support.
export class TtlCache {
  constructor(ttlMs = 60000, now = () => Date.now()) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.store = new Map();
  }
  get(key) {
    const hit = this.store.get(key);
    if (!hit) return null;
    return { value: hit.value, ageMs: this.now() - hit.at, fresh: this.now() - hit.at < this.ttlMs };
  }
  set(key, value) { this.store.set(key, { value, at: this.now() }); }
  clear() { this.store.clear(); }
}
