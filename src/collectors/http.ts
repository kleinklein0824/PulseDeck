import { getNetworkConfig } from '@/lib/settings';

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(url: string, status: number, message?: string) {
    super(message ?? `HTTP ${status} for ${url}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

interface HostRule {
  maxConcurrency: number;
  minDelayMs: number;
}

const HOST_RULES: Record<string, HostRule> = {
  'api.npmjs.org': { maxConcurrency: 2, minDelayMs: 250 },
  'registry.npmjs.org': { maxConcurrency: 3, minDelayMs: 120 },
  'registry.npmmirror.com': { maxConcurrency: 2, minDelayMs: 250 },
  'api.github.com': { maxConcurrency: 3, minDelayMs: 150 },
  'marketplace.visualstudio.com': { maxConcurrency: 3, minDelayMs: 150 },
  'open-vsx.org': { maxConcurrency: 2, minDelayMs: 250 },
};

const DEFAULT_RULE: HostRule = { maxConcurrency: 3, minDelayMs: 100 };

class HostLimiter {
  private active = 0;
  private lastRequestAt = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly rule: HostRule) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      const wait = this.rule.minDelayMs - (Date.now() - this.lastRequestAt);
      if (wait > 0) {
        await sleep(wait);
      }
      this.lastRequestAt = Date.now();
      return await fn();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.rule.maxConcurrency) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.active += 1;
        resolve();
      });
    });
  }

  private release() {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

const limiters = new Map<string, HostLimiter>();

function getLimiter(url: string): HostLimiter {
  const host = new URL(url).hostname;
  let limiter = limiters.get(host);
  if (!limiter) {
    limiter = new HostLimiter(HOST_RULES[host] ?? DEFAULT_RULE);
    limiters.set(host, limiter);
  }
  return limiter;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchRetryOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  acceptNotModified?: boolean;
  proxyUrlOverride?: string | null;
  disableProxy?: boolean;
}

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

const proxyAgentCache = new Map<string, unknown>();

async function dispatchFetch(
  url: string,
  init: RequestInit,
  proxyUrlOverride?: string | null,
  disableProxy?: boolean
): Promise<Response> {
  if (disableProxy) {
    return fetch(url, init);
  }

  let effectiveProxy = proxyUrlOverride;
  if (effectiveProxy === undefined) {
    const netCfg = await getNetworkConfig();
    effectiveProxy = netCfg.effectiveProxyUrl;
  }

  if (!effectiveProxy) {
    return fetch(url, init);
  }

  const undici = await import('undici');
  let agent = proxyAgentCache.get(effectiveProxy);
  if (!agent) {
    agent = new undici.ProxyAgent(effectiveProxy);
    proxyAgentCache.set(effectiveProxy, agent);
  }

  const res = await undici.fetch(url, {
    ...(init as unknown as Parameters<typeof undici.fetch>[1]),
    dispatcher: agent as InstanceType<typeof undici.ProxyAgent>,
  });
  return res as unknown as Response;
}

export async function fetchWithRetry(
  url: string,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const {
    timeoutMs = 12_000,
    maxRetries = 3,
    acceptNotModified = false,
    proxyUrlOverride,
    disableProxy = false,
    headers,
    signal,
    ...rest
  } = options;

  const limiter = getLimiter(url);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);

    try {
      const response = await limiter.run(() =>
        dispatchFetch(
          url,
          {
            ...rest,
            headers: {
              'User-Agent': 'PulseDeck-Download-Monitor/1.0',
              ...headers,
            },
            signal: combinedSignal,
          },
          proxyUrlOverride,
          disableProxy
        )
      );

      if (acceptNotModified && response.status === 304) {
        return response;
      }

      if (response.ok) {
        return response;
      }

      if (RETRYABLE_STATUSES.has(response.status) && attempt < maxRetries) {
        const retryAfter = response.headers.get('retry-after');
        const delayMs = parseRetryAfterMs(retryAfter) ?? backoffMs(attempt);
        await sleep(delayMs);
        continue;
      }

      const bodyPreview = await response.text().catch(() => '');
      throw new HttpError(
        url,
        response.status,
        `HTTP ${response.status} (${response.statusText}): ${bodyPreview.slice(0, 200)}`
      );
    } catch (err) {
      if (err instanceof HttpError) {
        throw err;
      }
      if (signal?.aborted) {
        throw err;
      }
      if (attempt < maxRetries) {
        await sleep(backoffMs(attempt));
        continue;
      }
      throw err;
    }
  }

  throw new Error(`Exceeded max retries for ${url}`);
}

export async function fetchJsonWithRetry<T>(
  url: string,
  options: FetchRetryOptions = {}
): Promise<T> {
  const res = await fetchWithRetry(url, options);
  return (await res.json()) as T;
}

function backoffMs(attempt: number): number {
  const base = 1000 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 400);
  return base + jitter;
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 30_000);
  }
  const ts = Date.parse(headerVal);
  if (!Number.isNaN(ts)) {
    return Math.max(0, Math.min(ts - Date.now(), 30_000));
  }
  return null;
}
