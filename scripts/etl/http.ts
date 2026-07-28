/**
 * HTTP for the ETL: retries, throttling, and a hard stop on rate limits.
 *
 * Every source here is a free public endpoint with no key and no contract with
 * us. Hammering them is both rude and self-defeating — Polymarket's CLOB and
 * Kalshi's public API both shed load by returning 429, and an ETL that retries
 * a 429 immediately just extends its own ban. So requests are serialised
 * through a small concurrency gate, 429/5xx back off exponentially with jitter,
 * and 4xx other than 429 fail fast because retrying a malformed request never
 * turns it into a good one.
 */

export interface HttpOptions {
  /** Requests in flight at once. Kept low; these are courtesy limits. */
  concurrency?: number;
  /** Attempts per URL, including the first. */
  retries?: number;
  /** Milliseconds to wait before the first retry; doubles each attempt. */
  backoffMs?: number;
  timeoutMs?: number;
}

const DEFAULTS: Required<HttpOptions> = {
  concurrency: 4,
  retries: 5,
  backoffMs: 800,
  timeoutMs: 30_000,
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Semaphore. Node has no built-in, and pulling a dep in for ten lines is silly. */
class Gate {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private readonly limit: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
  }

  release(): void {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  }
}

export class Http {
  private readonly gate: Gate;
  private readonly opts: Required<HttpOptions>;

  constructor(opts: HttpOptions = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.gate = new Gate(this.opts.concurrency);
  }

  async json<T>(url: string): Promise<T> {
    const text = await this.text(url);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new HttpError(0, url, `response was not JSON (${text.slice(0, 120)})`);
    }
  }

  async text(url: string): Promise<string> {
    await this.gate.acquire();
    try {
      let wait = this.opts.backoffMs;
      let lastErr: Error | null = null;

      for (let attempt = 0; attempt < this.opts.retries; attempt++) {
        if (attempt > 0) {
          // Jitter so a fan-out of failed requests does not retry in lockstep.
          await sleep(wait * (0.75 + Math.random() * 0.5));
          wait *= 2;
        }

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
        try {
          const res = await fetch(url, {
            signal: ctrl.signal,
            headers: { accept: "application/json", "user-agent": "isobar-etl/1.0" },
          });

          if (res.ok) return await res.text();

          // 429 and 5xx are worth waiting out. Anything else is our fault.
          if (res.status !== 429 && res.status < 500) {
            throw new HttpError(res.status, url, `HTTP ${res.status} ${res.statusText}`);
          }
          // Honour Retry-After when the server bothers to send one.
          const retryAfter = Number(res.headers.get("retry-after"));
          if (Number.isFinite(retryAfter) && retryAfter > 0) {
            wait = Math.max(wait, retryAfter * 1000);
          }
          lastErr = new HttpError(res.status, url, `HTTP ${res.status} ${res.statusText}`);
        } catch (err) {
          if (err instanceof HttpError) throw err;
          lastErr = err as Error;
        } finally {
          clearTimeout(timer);
        }
      }

      throw lastErr ?? new HttpError(0, url, "request failed");
    } finally {
      this.gate.release();
    }
  }
}

/**
 * Map with bounded concurrency and a progress callback, so a 5,000-market
 * price-history crawl reports where it is instead of looking hung for an hour.
 */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  let done = 0;

  const worker = async () => {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
      done++;
      if (onProgress && (done % 25 === 0 || done === items.length)) {
        onProgress(done, items.length);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
