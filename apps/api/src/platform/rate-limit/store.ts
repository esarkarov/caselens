/** One count to take: `max` requests per `windowMs` for `key` in the counter named `counter`. */
export interface Charge {
  readonly counter: string;
  readonly key: string;
  readonly max: number;
  readonly windowMs: number;
}

/** What a granted take counted, so that a part of it can be given back in the same window. */
export interface Receipt {
  readonly taken: readonly (Charge & { readonly windowStart: number })[];
}

export type Taken =
  | { readonly allowed: true; readonly receipt: Receipt }
  | { readonly allowed: false; readonly counter: string; readonly retryAfterMs: number };

/**
 * Fixed windows that start at a key's first counted request. `take` is all or nothing: a refused
 * request counts against no key. Phase 8 can put a shared store behind this interface.
 */
export interface CounterStore {
  take(charges: readonly Charge[], now: number): Promise<Taken>;
  /** Undoes the receipt's counts for these counters, unless their window has ended since. */
  giveBack(receipt: Receipt, counters: readonly string[], now: number): Promise<void>;
}

interface Entry {
  count: number;
  readonly windowStart: number;
}

export interface MemoryStoreOptions {
  /** Keys held per counter. When it is full of live keys, a new key is refused, never evicted. */
  readonly maxKeysPerCounter: number;
}

export const DEFAULT_MAX_KEYS_PER_COUNTER = 10_000;

export function createMemoryStore(
  options: MemoryStoreOptions = { maxKeysPerCounter: DEFAULT_MAX_KEYS_PER_COUNTER },
): CounterStore {
  // One map per counter, and a counter has one window length, so insertion order is expiry order.
  const counters = new Map<string, Map<string, Entry>>();

  const entriesOf = (counter: string) => {
    let entries = counters.get(counter);
    if (!entries) {
      entries = new Map();
      counters.set(counter, entries);
    }
    return entries;
  };

  const live = (entry: Entry | undefined, windowMs: number, now: number): entry is Entry =>
    entry !== undefined && now < entry.windowStart + windowMs;

  const sweep = (entries: Map<string, Entry>, windowMs: number, now: number) => {
    for (const [key, entry] of entries) {
      if (live(entry, windowMs, now)) return;
      entries.delete(key);
    }
  };

  const refusal = (charge: Charge, entries: Map<string, Entry>, now: number) => {
    const entry = entries.get(charge.key);
    if (live(entry, charge.windowMs, now)) {
      return entry.count >= charge.max ? entry.windowStart + charge.windowMs - now : null;
    }
    sweep(entries, charge.windowMs, now);
    if (entries.size < options.maxKeysPerCounter) return null;
    const [oldest] = entries.values();
    return oldest === undefined ? null : oldest.windowStart + charge.windowMs - now;
  };

  return {
    take(charges, now) {
      let refused: { counter: string; retryAfterMs: number } | null = null;
      for (const charge of charges) {
        const retryAfterMs = refusal(charge, entriesOf(charge.counter), now);
        if (retryAfterMs !== null && (refused === null || retryAfterMs > refused.retryAfterMs)) {
          refused = { counter: charge.counter, retryAfterMs };
        }
      }
      if (refused) return Promise.resolve({ allowed: false, ...refused });

      const taken = charges.map((charge) => {
        const entries = entriesOf(charge.counter);
        const entry = entries.get(charge.key);
        if (live(entry, charge.windowMs, now)) {
          entry.count += 1;
          return { ...charge, windowStart: entry.windowStart };
        }
        entries.delete(charge.key);
        entries.set(charge.key, { count: 1, windowStart: now });
        return { ...charge, windowStart: now };
      });
      return Promise.resolve({ allowed: true, receipt: { taken } });
    },

    giveBack(receipt, names, now) {
      for (const charge of receipt.taken) {
        if (!names.includes(charge.counter)) continue;
        const entry = counters.get(charge.counter)?.get(charge.key);
        if (
          live(entry, charge.windowMs, now) &&
          entry.windowStart === charge.windowStart &&
          entry.count > 0
        ) {
          entry.count -= 1;
        }
      }
      return Promise.resolve();
    },
  };
}
