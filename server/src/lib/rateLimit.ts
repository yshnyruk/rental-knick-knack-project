/**
 * Sliding-window counter in memory. Enough because the API runs as exactly one instance;
 * with several instances, move it to Postgres or Redis.
 */
export function slidingWindow(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return {
    /** Records a hit for key and says whether it is within the limit. */
    take(key: string): boolean {
      const since = Date.now() - windowMs;
      const recent = (hits.get(key) ?? []).filter((t) => t > since);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(Date.now());
      hits.set(key, recent);
      if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => t > since)) hits.delete(k);
      return true;
    },
  };
}
