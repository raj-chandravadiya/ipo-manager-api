import * as dns from 'node:dns';
import type { DeclaredIpoOption } from '../registrar.types.js';

// Prefer IPv4 DNS resolution to avoid intermittent IPv6 ENOTFOUND / timeout failures on IPv4 networks
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore on older runtimes
}

export function extractNetworkErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error && cause.message) {
    return `${err.message}: ${cause.message}`;
  }
  return err.message;
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: { retries?: number; timeoutMs?: number } = {},
): Promise<Response> {
  const retries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? 15000;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(timeoutMs),
      });
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
  }

  throw new Error(extractNetworkErrorMessage(lastError));
}

export class DeclaredIposCache {
  private items: DeclaredIpoOption[] = [];
  private fetchedAtMs = 0;
  private readonly ttlMs: number;

  constructor(ttlMs = 2 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  async getOrLoad(loader: () => Promise<DeclaredIpoOption[]>): Promise<DeclaredIpoOption[]> {
    if (this.items.length > 0 && Date.now() - this.fetchedAtMs < this.ttlMs) {
      return this.items;
    }
    const fresh = await loader();
    this.items = fresh;
    this.fetchedAtMs = Date.now();
    return fresh;
  }
}
