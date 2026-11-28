// Fixed-window in-memory limiter. One process serves the API, so memory is enough;
// limits reset on restart, which is acceptable for abuse throttling.
export class RateLimiter {
  constructor() { this.buckets = new Map(); }
  /** true when allowed */
  hit(key, limit, windowMs, now = Date.now()) {
    let b = this.buckets.get(key);
    if (!b || now >= b.reset) { b = { n: 0, reset: now + windowMs }; this.buckets.set(key, b); }
    b.n++;
    if (this.buckets.size > 50000) for (const [k, v] of this.buckets) if (now >= v.reset) this.buckets.delete(k);
    return b.n <= limit;
  }
  retryAfter(key, now = Date.now()) {
    const b = this.buckets.get(key);
    return b ? Math.max(1, Math.ceil((b.reset - now) / 1000)) : 1;
  }
}
