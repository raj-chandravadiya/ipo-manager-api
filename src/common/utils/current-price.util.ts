import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { Op } from 'sequelize';
import { Configuration } from '../../modules/configurations/configuration.model.js';
import { ENABLE_IPO_PREMIUM_FEATURES } from '../../config/features.js';
import { Ipo } from '../../modules/ipos/ipo.model.js';
import { lookupService } from '../../modules/lookups/lookup.service.js';
import {
  assertSupportedSiteVersion,
  curlExecSimple,
  curlGet,
  PortalVersionMismatchError,
  safeFetchHtmlWithRetry,
  searchPortalForIpos,
} from './portal-scraper.util.js';

export const CURRENT_PRICE_STALE_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_PROVIDER_URL = 'https://www.ipopremium.in';

export interface CurrentPriceTarget {
  id: number;
  companyName: string;
  symbol?: string | null;
  maxPrice?: number | string | null;
  statusId?: number;
  status?: { code?: string | null } | null;
  currentPrice?: number | null;
  currentPercentage?: number | null;
  currentPriceFetchedAt?: Date | string | null;
}

interface SiteIpoItem {
  id: number;
  name?: string;
  company_name?: string;
  slug?: string;
  script_code?: string | null;
  current_status?: string;
}

const inFlightIpoRefreshes = new Map<number, Promise<void>>();

/**
 * Checks whether the cached current market price is missing or older than 10 minutes.
 */
export function isCurrentPriceStale(
  fetchedAt: Date | string | null | undefined,
  now: Date = new Date(),
  staleMs: number = CURRENT_PRICE_STALE_MS,
): boolean {
  if (!fetchedAt) return true;
  const parsedMs =
    fetchedAt instanceof Date ? fetchedAt.getTime() : new Date(fetchedAt).getTime();
  if (Number.isNaN(parsedMs)) return true;
  return now.getTime() - parsedMs > staleMs;
}

function stripSegmentSuffix(name: string): string {
  return name.replace(/(?:mainboard|bse\s*sme|nse\s*sme|sme)$/i, '').trim();
}

function normalizeForMatch(name: string): string {
  return stripSegmentSuffix(name)
    .toLowerCase()
    .replace(/\b(limited|ltd|ipo|india|private|pvt|industries|infra|projects|services)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function getSearchQuery(name: string): string {
  return stripSegmentSuffix(name)
    .replace(/\b(limited|ltd\.?|ipo)\b/gi, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchInList(
  target: Pick<CurrentPriceTarget, 'companyName' | 'symbol'>,
  items: SiteIpoItem[],
): SiteIpoItem | undefined {
  const normDbName = normalizeForMatch(target.companyName);
  const dbSymbol = (target.symbol || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  return items.find((item) => {
    const cleanName = cheerio
      .load(item.name || item.company_name || '')
      .text()
      .trim();
    const normItemName = normalizeForMatch(cleanName);

    if (dbSymbol && item.script_code) {
      const siteCode = item.script_code.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (siteCode && siteCode === dbSymbol) return true;
    }

    if (normItemName && normDbName === normItemName) return true;
    if (normItemName && normDbName.length >= 5 && normItemName.includes(normDbName)) return true;
    if (normItemName && normItemName.length >= 5 && normDbName.includes(normItemName)) return true;

    const slugClean = normalizeForMatch(item.slug || '');
    if (slugClean && (slugClean.includes(normDbName) || normDbName.includes(slugClean))) {
      return true;
    }

    return false;
  });
}

async function fetchYahooMarketQuote(symbol: string): Promise<number | null> {
  const parts = symbol.replace(/^(?:BAKI_|AI_)/i, '').split('_');
  const cleanSymbol = (parts[0] || '').trim().toUpperCase();
  if (!cleanSymbol) return null;

  const suffixes = ['.NS', '-SM.NS', '.BO'] as const;
  const candidates = await Promise.all(
    suffixes.map(async (suffix) => {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${cleanSymbol}${suffix}?interval=1d`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as any;
        const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (price !== undefined && price !== null && Number(price) > 0) {
          return Number(price);
        }
      } catch {
        // ignore network/timeout for this suffix
      }
      return null;
    }),
  );

  for (const price of candidates) {
    if (price !== null) return price;
  }

  return null;
}

function extractCurrentPriceFromDetailHtml(html: string): number | null {
  if (!html) return null;
  const $ = cheerio.load(html);
  let extracted: number | null = null;

  $('.ip-stat').each((_, el) => {
    if (extracted !== null) return;
    const label = $(el).find('.ip-stat__label').text().replace(/\s+/g, ' ').trim();
    if (/cmp|current\s*price|live\s*rate/i.test(label)) {
      const valText = $(el).find('.ip-stat__value').text().replace(/\s+/g, ' ').trim();
      const valMatch = valText.match(/₹?\s*([\d,.]+)/);
      if (valMatch && valMatch[1]) {
        const parsed = Number(valMatch[1].replace(/,/g, ''));
        if (parsed > 0) extracted = parsed;
      }
    }
  });

  if (extracted === null) {
    const ltpText = $('#ltp, .ip-quote__ltp').text().replace(/\s+/g, ' ').trim();
    const ltpMatch = ltpText.match(/₹?\s*([\d,.]+)/);
    if (ltpMatch && ltpMatch[1]) {
      const parsed = Number(ltpMatch[1].replace(/,/g, ''));
      if (parsed > 0) extracted = parsed;
    }
  }

  return extracted;
}

function applyPriceValuesToTarget(
  target: CurrentPriceTarget,
  values: {
    currentPrice: number | null;
    currentPercentage: number | null;
    currentPriceFetchedAt: Date;
  },
): void {
  const maybeModel = target as CurrentPriceTarget & {
    setDataValue?: (key: string, value: unknown) => void;
  };
  if (typeof maybeModel.setDataValue === 'function') {
    maybeModel.setDataValue('currentPrice', values.currentPrice);
    maybeModel.setDataValue('currentPercentage', values.currentPercentage);
    maybeModel.setDataValue('currentPriceFetchedAt', values.currentPriceFetchedAt);
  }
  target.currentPrice = values.currentPrice;
  target.currentPercentage = values.currentPercentage;
  target.currentPriceFetchedAt = values.currentPriceFetchedAt;
}

async function resolveProviderSettings(): Promise<{
  baseUrl: string;
  sessionCookie: string | undefined;
}> {
  let providerUrl = DEFAULT_PROVIDER_URL;
  let sessionCookie: string | undefined;

  try {
    let config = await Configuration.findOne({
      where: { referenceCode: 'CURRENT_PRICE_DETAILS_PROVIDER', isActive: true },
    });
    if (!config) {
      config = await Configuration.findOne({
        where: { referenceCode: 'IPO_DETAILS_PROVIDER', isActive: true },
      });
    }
    if (config?.value) {
      providerUrl = config.value;
    }

    const cookieConfig = await Configuration.findOne({
      where: {
        referenceCode: {
          [Op.in]: ['CURRENT_PRICE_SESSION_COOKIE', 'IPO_PREMIUM_SESSION_COOKIE'],
        },
        isActive: true,
      },
    });
    sessionCookie = cookieConfig?.value;
  } catch {
    // Fallback to default provider settings
  }

  return { baseUrl: providerUrl.replace(/\/+$/, ''), sessionCookie };
}

async function scrapeLivePriceForIpo(
  target: CurrentPriceTarget,
  portal: {
    baseUrl: string;
    cookieFile: string;
    signedUrl: string;
    siteItems: SiteIpoItem[];
    sessionCookie?: string;
  },
): Promise<number | null> {
  let matched =
    portal.siteItems.length > 0 ? findMatchInList(target, portal.siteItems) : undefined;

  if (!matched && portal.signedUrl) {
    const query = getSearchQuery(target.companyName);
    if (query) {
      const searchResults = searchPortalForIpos<SiteIpoItem>(
        portal.signedUrl,
        portal.cookieFile,
        portal.baseUrl,
        query,
      );
      matched = findMatchInList(target, searchResults);

      if (!matched && query.includes(' ')) {
        const fallbackQuery = query.split(' ')[0] || '';
        if (fallbackQuery) {
          const fallbackResults = searchPortalForIpos<SiteIpoItem>(
            portal.signedUrl,
            portal.cookieFile,
            portal.baseUrl,
            fallbackQuery,
          );
          matched = findMatchInList(target, fallbackResults);
        }
      }
    }
  }

  if (matched?.id) {
    const detailUrl = `${portal.baseUrl}/view/ipo/${matched.id}/${matched.slug || 'details'}`;

    // 1. Try portal live quote endpoint (works with optional session cookie or XHR headers)
    try {
      const detailsUrl = `${portal.baseUrl}/view/ipo/getDetails?ipo_id=${matched.id}`;
      const xhrHeaders = [
        '-b',
        portal.sessionCookie || portal.cookieFile,
        '-H',
        'X-Requested-With: XMLHttpRequest',
        '-H',
        'Accept: application/json, text/javascript, */*; q=0.01',
        '-H',
        `Referer: ${detailUrl}`,
      ];
      const res = curlExecSimple(detailsUrl, xhrHeaders, 4500);
      if (res && res.trim().startsWith('{')) {
        const parsed = JSON.parse(res);
        if (parsed?.ltp && Number(parsed.ltp) > 0) {
          return Number(parsed.ltp);
        }
      }
    } catch {
      // continue to detail HTML / exchange quote fallback
    }

    // 2. Try detail HTML page stats / LTP element
    try {
      const detailHtml = await safeFetchHtmlWithRetry(
        detailUrl,
        portal.cookieFile,
        `${portal.baseUrl}/`,
        undefined,
        1,
      );
      if (detailHtml) {
        const htmlPrice = extractCurrentPriceFromDetailHtml(detailHtml);
        if (htmlPrice !== null && htmlPrice > 0) {
          return htmlPrice;
        }
      }
    } catch {
      // continue to exchange quote fallback
    }
  }

  // 3. Fallback to NSE/BSE live exchange quote using portal script_code or DB symbol
  const candidateSymbols: string[] = [];
  if (matched?.script_code) candidateSymbols.push(matched.script_code);
  if (target.symbol && !candidateSymbols.includes(target.symbol)) {
    candidateSymbols.push(target.symbol);
  }

  for (const sym of candidateSymbols) {
    const quotePrice = await fetchYahooMarketQuote(sym);
    if (quotePrice !== null && quotePrice > 0) {
      return quotePrice;
    }
  }

  return null;
}

export interface RefreshCurrentPriceOptions {
  force?: boolean;
  fetcher?: (target: CurrentPriceTarget) => Promise<number | null> | number | null;
}

/**
 * Common on-demand Current Market Price (CMP) refresher.
 * For each LISTED IPO whose `currentPriceFetchedAt` is null or older than 10 minutes,
 * fetches live CMP from the scraper site / market feed, calculates `currentPercentage`
 * relative to `maxPrice`, stores both + `currentPriceFetchedAt` in DB, and updates
 * the in-memory target objects so callers immediately return fresh data.
 */
export async function refreshIpoCurrentPricesIfStale<T extends CurrentPriceTarget>(
  targets: T[],
  options: RefreshCurrentPriceOptions = {},
): Promise<void> {
  if (!ENABLE_IPO_PREMIUM_FEATURES) return;
  if (!targets || targets.length === 0) return;

  let listedStatusId: number | null = null;
  const needsStatusIdLookup = targets.some((t) => !t.status?.code);
  if (needsStatusIdLookup) {
    try {
      listedStatusId = await lookupService.getDetailId('IPO_STATUS', 'LISTED');
    } catch {
      listedStatusId = null;
    }
  }

  const now = new Date();
  const targetsByIpoId = new Map<number, T[]>();

  for (const target of targets) {
    if (!target || !target.id) continue;

    const isListed =
      target.status?.code === 'LISTED' ||
      (listedStatusId !== null && Number(target.statusId) === listedStatusId);

    if (!isListed) continue;
    if (!options.force && !isCurrentPriceStale(target.currentPriceFetchedAt, now)) continue;

    const existingList = targetsByIpoId.get(target.id) || [];
    existingList.push(target);
    targetsByIpoId.set(target.id, existingList);
  }

  if (targetsByIpoId.size === 0) return;

  // Separate already-in-flight refreshes from new work to deduplicate concurrent requests
  const pendingWaiters: Array<Promise<void>> = [];
  const staleEntries: Array<{ ipoId: number; group: T[] }> = [];

  for (const [ipoId, group] of targetsByIpoId.entries()) {
    const activePromise = !options.force ? inFlightIpoRefreshes.get(ipoId) : undefined;
    if (activePromise) {
      pendingWaiters.push(
        activePromise.then(async () => {
          const fresh = await Ipo.findByPk(ipoId, {
            attributes: ['id', 'currentPrice', 'currentPercentage', 'currentPriceFetchedAt'],
          });
          if (fresh) {
            for (const item of group) {
              applyPriceValuesToTarget(item, {
                currentPrice: fresh.currentPrice ?? null,
                currentPercentage: fresh.currentPercentage ?? null,
                currentPriceFetchedAt: fresh.currentPriceFetchedAt || now,
              });
            }
          }
        }),
      );
    } else {
      staleEntries.push({ ipoId, group });
    }
  }

  if (staleEntries.length > 0) {
    const batchPromise = (async () => {
      const cookieFile = path.join(os.tmpdir(), `cmp_ondemand_${Date.now()}.txt`);
      try {
        let portalPromise: Promise<{
          baseUrl: string;
          cookieFile: string;
          signedUrl: string;
          siteItems: SiteIpoItem[];
          sessionCookie?: string;
        }> | null = null;

        const getPortal = () => {
          if (!portalPromise) {
            portalPromise = (async () => {
              const { baseUrl, sessionCookie } = await resolveProviderSettings();
              let signedUrl = '';
              let siteItems: SiteIpoItem[] = [];
              try {
                const homeHtml = curlGet(`${baseUrl}/`, cookieFile);
                assertSupportedSiteVersion(homeHtml, (msg) => console.warn(msg));
                const match = homeHtml.match(/url:\s*"([^"]+)"/);
                if (match?.[1]) {
                  signedUrl = match[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
                  const jsonText = curlGet(
                    `${signedUrl}&start=0&length=100&all=true&all_ipos=true`,
                    cookieFile,
                    `${baseUrl}/`,
                  );
                  const parsed = JSON.parse(jsonText);
                  siteItems = parsed.data || [];
                }
              } catch (err) {
                if (err instanceof PortalVersionMismatchError) {
                  console.warn(`[CurrentPrice OnDemand] ${err.message}`);
                } else {
                  console.warn('[CurrentPrice OnDemand] Portal feed init notice:', err);
                }
              }
              return { baseUrl, cookieFile, signedUrl, siteItems, sessionCookie };
            })();
          }
          return portalPromise;
        };

        const processEntry = async (entry: { ipoId: number; group: T[] }) => {
          const { ipoId, group } = entry;
          const representative = group[0];
          if (!representative) return;

          const fetchedAt = new Date();
          let scrapedPrice: number | null = null;

          try {
            if (options.fetcher) {
              scrapedPrice = await options.fetcher(representative);
            } else {
              // Fast non-blocking Yahoo lookup first for NSE/NSE-SME/BSE symbols
              if (representative.symbol) {
                scrapedPrice = await fetchYahooMarketQuote(representative.symbol);
              }
              if (scrapedPrice === null) {
                const portal = await getPortal();
                scrapedPrice = await scrapeLivePriceForIpo(representative, portal);
              }
            }
          } catch (err) {
            console.warn(`[CurrentPrice OnDemand] Failed fetching CMP for IPO ${ipoId}:`, err);
          }

          const existingPrice =
            representative.currentPrice !== null && representative.currentPrice !== undefined
              ? Number(representative.currentPrice)
              : null;
          const existingPercentage =
            representative.currentPercentage !== null &&
            representative.currentPercentage !== undefined
              ? Number(representative.currentPercentage)
              : null;
          const maxPrice = Number(representative.maxPrice || 0);

          let nextPrice = existingPrice;
          let nextPercentage = existingPercentage;
          const dbUpdate: {
            currentPriceFetchedAt: Date;
            currentPrice?: number | null;
            currentPercentage?: number | null;
          } = {
            currentPriceFetchedAt: fetchedAt,
          };

          if (scrapedPrice !== null && Number.isFinite(scrapedPrice) && scrapedPrice > 0) {
            nextPrice = Number(scrapedPrice.toFixed(2));
            nextPercentage =
              maxPrice > 0
                ? Number((((nextPrice - maxPrice) / maxPrice) * 100).toFixed(2))
                : existingPercentage;
            dbUpdate.currentPrice = nextPrice;
            dbUpdate.currentPercentage = nextPercentage;
          }

          await Ipo.update(dbUpdate, { where: { id: ipoId } });

          for (const item of group) {
            applyPriceValuesToTarget(item, {
              currentPrice: nextPrice,
              currentPercentage: nextPercentage,
              currentPriceFetchedAt: fetchedAt,
            });
          }
        };

        const queue = [...staleEntries];
        const concurrency = Math.min(6, queue.length);
        await Promise.all(
          Array.from({ length: concurrency }, async () => {
            while (queue.length > 0) {
              const next = queue.shift();
              if (!next) break;
              await processEntry(next);
            }
          }),
        );
      } finally {
        if (fs.existsSync(cookieFile)) {
          try {
            fs.unlinkSync(cookieFile);
          } catch {
            // ignore
          }
        }
      }
    })();

    for (const { ipoId } of staleEntries) {
      inFlightIpoRefreshes.set(ipoId, batchPromise);
    }

    pendingWaiters.push(
      batchPromise.finally(() => {
        for (const { ipoId } of staleEntries) {
          if (inFlightIpoRefreshes.get(ipoId) === batchPromise) {
            inFlightIpoRefreshes.delete(ipoId);
          }
        }
      }),
    );
  }

  await Promise.all(pendingWaiters);
}
