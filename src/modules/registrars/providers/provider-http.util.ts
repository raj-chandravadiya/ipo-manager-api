import * as dns from 'node:dns';
import type * as cheerio from 'cheerio';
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

export const DEFAULT_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export function cleanCompanyName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/-?\s*ipo/gi, '')
    .replace(/\b(limited|ltd|pvt|private|corporation|corp|india)\b/gi, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function isCompanyNameMatch(candidateName: string, targetName: string): boolean {
  const candidate = cleanCompanyName(candidateName);
  const target = cleanCompanyName(targetName);
  if (!candidate || !target) return false;
  return candidate.includes(target) || target.includes(candidate);
}

export function parseShareCount(raw?: string | number | null): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  }
  const cleaned = String(raw || '').replace(/[^\d.-]/g, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

export class SimpleCookieJar {
  private readonly cookies = new Map<string, string>();

  storeFromResponse(res: Response): void {
    const rawCookies =
      typeof (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (res.headers as Headers & { getSetCookie: () => string[] }).getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie') as string]
          : [];

    for (const cookieStr of rawCookies) {
      const firstPair = cookieStr.split(';')[0]?.trim();
      if (!firstPair) continue;
      const eqIdx = firstPair.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = firstPair.slice(0, eqIdx).trim();
      const val = firstPair.slice(eqIdx + 1).trim();
      if (key) this.cookies.set(key, val);
    }
  }

  toHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

export interface ParsedHtmlAllotmentTable {
  found: boolean;
  sharesApplied: number;
  sharesAllotted: number;
  applicantName?: string;
  applicationNumber?: string;
  dpidClientId?: string;
  statusText?: string;
}

function assignFieldFromLabel(
  result: ParsedHtmlAllotmentTable,
  label: string,
  value: string,
): boolean {
  const key = label.toLowerCase().replace(/\s+/g, ' ').trim();
  const val = value.replace(/\s+/g, ' ').trim();
  if (!key || !val) return false;

  if (/allot/.test(key) && !/status|remark|amount|amt|date|type|price|refund/.test(key)) {
    result.sharesAllotted = parseShareCount(val);
    return true;
  }
  if (/applied|bid|req/.test(key) && !/amount|amt|price|val|date/.test(key)) {
    result.sharesApplied = parseShareCount(val);
    return true;
  }
  if (/appl.*no|app\s*no|application\s*(id|no|num)|form\s*no/.test(key)) {
    if (val !== '-' && val !== '0') result.applicationNumber = val;
    return true;
  }
  if (/dp|client|clid|beneficiary/.test(key)) {
    if (val !== '-') result.dpidClientId = val;
    return true;
  }
  if (/name|applicant|sole|holder/.test(key) && !/company|ipo|bank|issue/.test(key)) {
    if (val !== '-') result.applicantName = val;
    return true;
  }
  if (/status|remark/.test(key)) {
    result.statusText = val;
    return true;
  }
  return false;
}

export function extractAllotmentFromHtmlTables(
  $: cheerio.CheerioAPI,
  rootSelector = 'body',
): ParsedHtmlAllotmentTable {
  const result: ParsedHtmlAllotmentTable = {
    found: false,
    sharesApplied: 0,
    sharesAllotted: 0,
  };

  $(rootSelector)
    .find('table')
    .each((_, tableEl) => {
      if (result.found) return;
      const $table = $(tableEl);
      if ($table.find('table').length > 0) return;

      const rows = $table.find('tr').toArray();
      if (rows.length === 0) return;

      // 1. Horizontal header + data row(s)
      const headerRow = $table.find('thead tr').first()[0] || rows[0];
      const headerCells = $(headerRow)
        .find('th, td')
        .map((__, c) => $(c).text().replace(/\s+/g, ' ').trim())
        .get();

      const hasHeaderMatch = headerCells.some((h) =>
        /allot|applied|bid|applicant|appl.*no|dp|client/i.test(h),
      );

      if (hasHeaderMatch && rows.length >= 2) {
        const dataRows = $table.find('tbody tr').length > 0 && $table.find('thead tr').length > 0
          ? $table.find('tbody tr').toArray()
          : rows.slice(1);

        for (const row of dataRows) {
          const cells = $(row)
            .find('td')
            .map((__, c) => $(c).text().replace(/\s+/g, ' ').trim())
            .get();
          if (cells.length === 0) continue;

          let matchedAny = false;
          headerCells.forEach((header, idx) => {
            if (idx < cells.length && assignFieldFromLabel(result, header, cells[idx] || '')) {
              matchedAny = true;
            }
          });
          if (matchedAny) {
            result.found = true;
            return;
          }
        }
      }

      // 2. Vertical 2-column label/value pairs
      let matchedKv = 0;
      for (const row of rows) {
        const cells = $(row).find('th, td').toArray();
        if (cells.length >= 2) {
          for (let i = 0; i + 1 < cells.length; i += 2) {
            const label = $(cells[i]).text();
            const val = $(cells[i + 1]).text();
            if (assignFieldFromLabel(result, label, val)) {
              matchedKv++;
            }
          }
        }
      }
      if (matchedKv > 0) {
        result.found = true;
      }
    });

  return result;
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
    if (fresh.length > 0) {
      this.items = fresh;
      this.fetchedAtMs = Date.now();
    }
    return fresh;
  }
}
