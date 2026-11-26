import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { Configuration } from '../modules/configurations/configuration.model.js';
import { IpoSubscriptionDetail } from '../modules/ipos/ipo-subscription-detail.model.js';
import { Ipo } from '../modules/ipos/ipo.model.js';
import { LookupDetail } from '../modules/lookups/lookup-detail.model.js';
import { Lookup } from '../modules/lookups/lookup.model.js';
import type { TaskContext } from './types.js';

// ============================================================================
// 1. Unified Interface for Scraped Subscription Data
// All subscription detail providers must return this exact structure.
// ============================================================================
export interface ScrapedSubscriptionBreakup {
  subscriptionType: 'BY_SHARE' | 'BY_APPLICATION';
  categoryCode: string; // 'QIB' | 'HNI' | 'HNI_10_PLUS' | 'HNI_2_TO_10' | 'RETAIL' | 'EMPLOYEE' | 'SHAREHOLDER'
  offeredUnits: number;
  appliedUnits: number;
  subscriptionTimes: number;
}

export interface ScrapedIpoSubscriptionData {
  dbIpoId: number;
  companyName: string;
  symbol: string | null;
  items: ScrapedSubscriptionBreakup[];
  sourceUrl?: string;
  found?: boolean;
}

export interface TargetIpo {
  id: number;
  companyName: string;
  symbol: string | null;
  maxPrice?: number;
}

interface SiteIpoItem {
  id: number;
  name: string;
  slug: string;
  script_code?: string;
  current_status?: string;
  premium?: string;
  max_price?: number;
}

// ============================================================================
// Helper Utilities for Name Normalization, Category Mapping & Safe curl
// ============================================================================
function normalizeForMatch(str: string): string {
  return str
    .toLowerCase()
    .replace(/\s*\((sme|mainboard|nse sme|bse sme|nse|bse)\)/gi, '')
    .replace(/\s*ipo$/i, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+(ltd|limited|pvt|private|india)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSearchQuery(name: string): string {
  const cleaned = name
    .replace(/\s*\((sme|mainboard|nse sme|bse sme|nse|bse)\)/gi, '')
    .replace(/\s*ipo$/i, '')
    .replace(/\s+(ltd|limited|pvt|private|india)\b/gi, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').filter(Boolean);
  if (words.length <= 2) return cleaned;
  return `${words[0]} ${words[1]}`;
}

function mapCategoryCode(rawCategory: string): string | null {
  const norm = rawCategory.trim();

  if (/qib/i.test(norm)) return 'QIB';
  if (/shni|(?:2|3)\s*[-to]+\s*10|2\s*\+/i.test(norm)) return 'HNI_2_TO_10';
  if (/bhni|10\s*\+|10\s*l/i.test(norm)) return 'HNI_10_PLUS';
  if (/^(?:hnis?|nii)$/i.test(norm) || /^hnis?\b/i.test(norm)) return 'HNI';
  if (/retail|individual/i.test(norm)) return 'RETAIL';
  if (/employee/i.test(norm)) return 'EMPLOYEE';
  if (/shareholder/i.test(norm)) return 'SHAREHOLDER';

  return null;
}

function curlGet(url: string, cookieFile: string, referer?: string): string {
  const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
  const cookieArg = fs.existsSync(cookieFile)
    ? `-b "${cookieFile}" -c "${cookieFile}"`
    : `-c "${cookieFile}"`;
  const refArg = referer ? `-H "Referer: ${referer}"` : '';
  const cmd = `curl.exe -s -g ${cookieArg} -A "${userAgent}" ${refArg} "${url}"`;
  return execSync(cmd, { encoding: 'utf8', maxBuffer: 25 * 1024 * 1024 });
}

function searchPortalForIpos(
  signedUrl: string,
  cookieFile: string,
  baseUrl: string,
  query: string,
): SiteIpoItem[] {
  const params = new URLSearchParams({
    draw: '1',
    start: '0',
    length: '25',
    'search[value]': query,
    'search[regex]': 'false',
    all: 'true',
    eq: 'false',
    sme: 'false',
    all_ipos: 'true',
    upcoming_ipos: 'false',
    open_ipos: 'false',
    closed_ipos: 'false',
  });

  const columns = [
    { data: 'name', searchable: 'true', orderable: 'false' },
    { data: 'premium', searchable: 'false', orderable: 'false' },
    { data: 'open', searchable: 'true', orderable: 'false' },
    { data: 'close', searchable: 'true', orderable: 'false' },
    { data: 'price', searchable: 'false', orderable: 'false' },
    { data: 'lot_size', searchable: 'true', orderable: 'false' },
    { data: 'issue_size', searchable: 'false', orderable: 'false' },
    { data: 'lm', searchable: 'false', orderable: 'false' },
    { data: 'allotment_date', searchable: 'false', orderable: 'false' },
    { data: 'listing_date', searchable: 'false', orderable: 'false' },
    { data: 'action', searchable: 'false', orderable: 'false' },
  ];

  columns.forEach((col, idx) => {
    params.append(`columns[${idx}][data]`, col.data);
    params.append(`columns[${idx}][name]`, '');
    params.append(`columns[${idx}][searchable]`, col.searchable);
    params.append(`columns[${idx}][orderable]`, col.orderable);
    params.append(`columns[${idx}][search][value]`, '');
    params.append(`columns[${idx}][search][regex]`, 'false');
  });

  try {
    const fullUrl = `${signedUrl}&${params.toString()}`;
    const jsonText = curlGet(fullUrl, cookieFile, baseUrl);
    const parsed = JSON.parse(jsonText);
    return parsed.data || [];
  } catch {
    return [];
  }
}

function findMatchInList(target: TargetIpo, items: SiteIpoItem[]): SiteIpoItem | undefined {
  const normDbName = normalizeForMatch(target.companyName);
  const dbSymbol = (target.symbol || '').toUpperCase().trim();

  return items.find((item) => {
    // 1. Match by symbol
    if (dbSymbol && !dbSymbol.startsWith('BAKI_') && !dbSymbol.startsWith('AI_')) {
      const itemSymbol = (item.script_code || '').toUpperCase().trim();
      if (itemSymbol && itemSymbol === dbSymbol) return true;
    }

    // 2. Match by normalized company name
    const rawItemName = item.name ? cheerio.load(item.name).text() : item.slug;
    const normItemName = normalizeForMatch(rawItemName);

    if (normDbName === normItemName) return true;
    if (normDbName.length >= 5 && normItemName.includes(normDbName)) return true;
    if (normItemName.length >= 5 && normDbName.includes(normItemName)) return true;

    // 3. Match by slug
    const slugClean = normalizeForMatch(item.slug);
    if (slugClean.includes(normDbName) || normDbName.includes(slugClean)) return true;

    return false;
  });
}

/**
 * Extracts subscription details from the HTML of an IPO detail page.
 */
function extractSubscriptionFromHtml(html: string): ScrapedSubscriptionBreakup[] {
  const $ = cheerio.load(html);
  const items: ScrapedSubscriptionBreakup[] = [];

  const subSec = $('#sec-subscription, #ipo-subscription');
  if (subSec.length === 0) return items;

  // 1. Subscription Details (No. of Shares) -> BY_SHARE
  const shareSection = subSec.find(
    '.subscription-details-no-of-shares, .sp-sub-section:has(table:has(th:contains("Offered"))):not(.subscription-demand-in-rs-crore)',
  );
  const shareTable = shareSection.find('table').first();
  if (shareTable.length > 0) {
    shareTable.find('tr').slice(1).each((_, tr) => {
      const cells = $(tr).find('td, th');
      if (cells.length < 4) return;
      const rawCat = $(cells[0]).text().replace(/\s+/g, ' ').trim();
      const categoryCode = mapCategoryCode(rawCat);
      if (!categoryCode) return;

      const rawOffered = $(cells[1]).text().replace(/,/g, '').replace(/[^0-9.]/g, '').trim();
      const rawApplied = $(cells[2]).text().replace(/,/g, '').replace(/[^0-9.]/g, '').trim();
      const rawTimes = $(cells[3]).text().replace(/,/g, '').replace(/[^0-9.]/g, '').trim();

      items.push({
        subscriptionType: 'BY_SHARE',
        categoryCode,
        offeredUnits: rawOffered ? Number(rawOffered) : 0,
        appliedUnits: rawApplied ? Number(rawApplied) : 0,
        subscriptionTimes: rawTimes ? Number(rawTimes) : 0,
      });
    });
  }

  // 2. Application-Wise Breakup (Approx. no. of Apps) -> BY_APPLICATION
  const appSection = subSec.find(
    '[class*="application-wise-breakup"], .sp-sub-section:has(table:has(th:contains("Reserved")))',
  );
  const appTable = appSection.find('table').first();
  if (appTable.length > 0) {
    appTable.find('tr').slice(1).each((_, tr) => {
      const cells = $(tr).find('td, th');
      if (cells.length < 4) return;
      const rawCat = $(cells[0]).text().replace(/\s+/g, ' ').trim();
      const categoryCode = mapCategoryCode(rawCat);
      if (!categoryCode) return;

      const rawReserved = $(cells[1]).text().replace(/,/g, '').replace(/[^0-9.]/g, '').trim();
      const rawApplied = $(cells[2]).text().replace(/,/g, '').replace(/[^0-9.]/g, '').trim();
      const rawTimes = $(cells[3]).text().replace(/,/g, '').replace(/[^0-9.]/g, '').trim();

      items.push({
        subscriptionType: 'BY_APPLICATION',
        categoryCode,
        offeredUnits: rawReserved ? Number(rawReserved) : 0,
        appliedUnits: rawApplied ? Number(rawApplied) : 0,
        subscriptionTimes: rawTimes ? Number(rawTimes) : 0,
      });
    });
  }

  return items;
}

// ============================================================================
// 2. Provider Function: IPO Premium (https://www.ipopremium.in)
// Fetches subscription details for the specified target IPOs.
// ============================================================================
export async function fetchSubscriptionFromIpoPremium(
  siteUrl = 'https://www.ipopremium.in',
  targetIpos: TargetIpo[],
  log: (msg: string) => void = console.log,
): Promise<ScrapedIpoSubscriptionData[]> {
  const tempDir = os.tmpdir();
  const cookieFile = path.join(tempDir, `sub_cookie_${Date.now()}.txt`);

  try {
    const baseUrl = siteUrl.replace(/\/+$/, '');
    log(`[IpoPremium Subscriptions] Fetching home page from ${baseUrl}...`);

    const homeHtml = curlGet(baseUrl, cookieFile);

    const match = homeHtml.match(/url:\s*"([^"]+)"/);
    if (!match || !match[1]) {
      throw new Error('Could not discover signed AJAX data URL from IPO Premium home page.');
    }

    const signedUrl = match[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    log(`[IpoPremium Subscriptions] Discovered signed data URL: ${signedUrl}`);

    // Request the first page of AJAX data (up to 100 items)
    const jsonText = curlGet(`${signedUrl}&start=0&length=100`, cookieFile, baseUrl);
    const parsed = JSON.parse(jsonText);
    const siteItems: SiteIpoItem[] = parsed.data || [];

    const results: ScrapedIpoSubscriptionData[] = [];

    for (const target of targetIpos) {
      // 1. Check if present in initial page
      let matched = findMatchInList(target, siteItems);

      // 2. If not found in initial page, search using portal search field
      if (!matched) {
        const query = getSearchQuery(target.companyName);
        log(
          `[IpoPremium Subscriptions] DB IPO [${target.id}] "${target.companyName}" not in first page. Searching portal with query "${query}"...`,
        );

        const searchResults = searchPortalForIpos(signedUrl, cookieFile, baseUrl, query);
        matched = findMatchInList(target, searchResults);

        if (!matched && query.includes(' ')) {
          const fallbackQuery = query.split(' ')[0] || '';
          if (fallbackQuery) {
            log(`[IpoPremium Subscriptions] Retrying search with fallback keyword "${fallbackQuery}"...`);
            const fallbackResults = searchPortalForIpos(signedUrl, cookieFile, baseUrl, fallbackQuery);
            matched = findMatchInList(target, fallbackResults);
          }
        }
      }

      if (!matched) {
        log(`[IpoPremium Subscriptions] ✗ No portal match found for DB IPO [${target.id}] "${target.companyName}"`);
        results.push({
          dbIpoId: target.id,
          companyName: target.companyName,
          symbol: target.symbol,
          items: [],
          found: false,
        });
        continue;
      }

      const detailUrl = `${baseUrl}/view/ipo/${matched.id}/${matched.slug}`;
      log(
        `[IpoPremium Subscriptions] Visiting detail page for [${target.id}] "${target.companyName}" -> ${detailUrl}`,
      );

      try {
        const detailHtml = curlGet(detailUrl, cookieFile, baseUrl);
        const subscriptionBreakups = extractSubscriptionFromHtml(detailHtml);

        results.push({
          dbIpoId: target.id,
          companyName: target.companyName,
          symbol: target.symbol,
          items: subscriptionBreakups,
          sourceUrl: detailUrl,
          found: true,
        });

        log(
          `[IpoPremium Subscriptions] ✓ Extracted ${subscriptionBreakups.length} subscription breakup items for "${target.companyName}"`,
        );
      } catch (err) {
        log(`[IpoPremium Subscriptions] Warning: Failed to fetch detail page for ${matched.slug}: ${err}`);
        results.push({
          dbIpoId: target.id,
          companyName: target.companyName,
          symbol: target.symbol,
          items: [],
          sourceUrl: detailUrl,
          found: false,
        });
      }
    }

    return results;
  } finally {
    if (fs.existsSync(cookieFile)) {
      try {
        fs.unlinkSync(cookieFile);
      } catch {
        // ignore
      }
    }
  }
}

// ============================================================================
// 3. Common Persistence Function: Save Subscription Details to Database
// Used across all subscription providers to upsert into ipo_subscription_details.
// ============================================================================
export async function saveSubscriptionDetailsToDb(
  subscriptionData: ScrapedIpoSubscriptionData[],
  log: (msg: string) => void = console.log,
): Promise<{ insertedOrUpdated: number; iposUpdated: number; totalIpos: number }> {
  // Resolve SUBSCRIPTION_TYPE lookup IDs
  const subTypeDetails = await LookupDetail.findAll({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'SUBSCRIPTION_TYPE' } }],
  });
  const subTypeMap: Record<string, number> = {};
  for (const t of subTypeDetails) {
    subTypeMap[t.code] = t.id;
  }
  const BY_SHARE_ID = subTypeMap.BY_SHARE || 10;
  const BY_APPLICATION_ID = subTypeMap.BY_APPLICATION || 11;

  // Resolve SUBSCRIPTION_CATEGORY lookup IDs
  const subCatDetails = await LookupDetail.findAll({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'SUBSCRIPTION_CATEGORY' } }],
  });
  const subCatMap: Record<string, number> = {};
  for (const c of subCatDetails) {
    subCatMap[c.code] = c.id;
  }

  let insertedOrUpdated = 0;
  let iposUpdated = 0;

  for (const ipoData of subscriptionData) {
    if (!ipoData.found || ipoData.items.length === 0) {
      continue;
    }

    let ipoItemCount = 0;
    for (const item of ipoData.items) {
      const typeId = item.subscriptionType === 'BY_APPLICATION' ? BY_APPLICATION_ID : BY_SHARE_ID;
      const categoryId = subCatMap[item.categoryCode];

      if (!categoryId) {
        log(`[DB] Warning: Unknown category code "${item.categoryCode}" for IPO [${ipoData.dbIpoId}]`);
        continue;
      }

      const existing = await IpoSubscriptionDetail.findOne({
        where: {
          ipoId: ipoData.dbIpoId,
          subscriptionTypeId: typeId,
          categoryId,
        },
      });

      if (existing) {
        await existing.update({
          offeredUnits: item.offeredUnits,
          appliedUnits: item.appliedUnits,
          subscriptionTimes: item.subscriptionTimes,
        });
      } else {
        await IpoSubscriptionDetail.create({
          ipoId: ipoData.dbIpoId,
          subscriptionTypeId: typeId,
          categoryId,
          offeredUnits: item.offeredUnits,
          appliedUnits: item.appliedUnits,
          subscriptionTimes: item.subscriptionTimes,
        });
      }

      insertedOrUpdated++;
      ipoItemCount++;
    }

    if (ipoItemCount > 0) {
      log(
        `[DB] ✓ Upserted ${ipoItemCount} subscription rows for "${ipoData.companyName}" (IPO ID: ${ipoData.dbIpoId})`,
      );
      iposUpdated++;
    }
  }

  return {
    insertedOrUpdated,
    iposUpdated,
    totalIpos: subscriptionData.length,
  };
}

// ============================================================================
// 4. Main Scheduler Handler: updateSubscriptionDetails
// Runs every 30 minutes to fetch and store subscription details for OPEN IPOs.
// ============================================================================
export async function updateSubscriptionDetailsHandler(context: TaskContext) {
  context.log('Starting updateSubscriptionDetails scheduler execution...');

  // 1. Resolve Subscription details provider from configurations table
  let config = await Configuration.findOne({
    where: { referenceCode: 'SUBSCRIPTION_DETAILS_PROVIDER', isActive: true },
  });
  if (!config) {
    config = await Configuration.findOne({
      where: { referenceCode: 'IPO_DETAILS_PROVIDER', isActive: true },
    });
  }

  const providerUrl = config?.value || 'https://www.ipopremium.in';
  context.log(`Using Subscription details provider URL from configuration: "${providerUrl}"`);

  // 2. Fetch IPOs from DB whose status is OPEN
  const openStatus = await LookupDetail.findOne({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'IPO_STATUS' } }],
    where: { code: 'OPEN' },
  });
  const openStatusId = openStatus ? openStatus.id : 6;

  const openIpos = await Ipo.findAll({
    where: { statusId: openStatusId },
    order: [['id', 'ASC']],
  });

  context.log(`Found ${openIpos.length} OPEN IPO(s) in DB to update subscription details.`);
  if (openIpos.length === 0) {
    return {
      success: true,
      providerUrl,
      openIposCount: 0,
      insertedOrUpdated: 0,
      iposUpdated: 0,
      message: 'No OPEN IPOs found in DB.',
    };
  }

  // 3. Fetch subscription details from provider
  const subResults = await fetchSubscriptionFromIpoPremium(
    providerUrl,
    openIpos.map((i) => ({
      id: i.id,
      companyName: i.companyName,
      symbol: i.symbol,
      maxPrice: i.maxPrice,
    })),
    context.log,
  );

  // 4. Persist subscription details into ipo_subscription_details table
  const dbResult = await saveSubscriptionDetailsToDb(subResults, context.log);

  context.log(
    `Completed updateSubscriptionDetails: ${dbResult.insertedOrUpdated} records upserted across ${dbResult.iposUpdated} IPOs.`,
  );

  return {
    success: true,
    providerUrl,
    totalOpenIpos: openIpos.length,
    iposUpdated: dbResult.iposUpdated,
    totalRecordsUpserted: dbResult.insertedOrUpdated,
    summary: subResults
      .filter((r) => r.found)
      .map((r) => ({
        id: r.dbIpoId,
        companyName: r.companyName,
        totalItems: r.items.length,
      })),
  };
}
