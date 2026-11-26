import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { Op } from 'sequelize';
import { Configuration } from '../modules/configurations/configuration.model.js';
import { Ipo } from '../modules/ipos/ipo.model.js';
import { LookupDetail } from '../modules/lookups/lookup-detail.model.js';
import { Lookup } from '../modules/lookups/lookup.model.js';
import type { TaskContext } from './types.js';

// ============================================================================
// 1. Unified Interface for Scraped IPO Data
// All detail provider functions must return this exact shape.
// ============================================================================
export interface ScrapedIpoData {
  companyName: string;
  symbol: string | null;
  ipoType: 'MAIN_BOARD' | 'SME';
  minPrice: number;
  maxPrice: number;
  lotSize: number;
  issueSize: number | null; // in crores
  openDate: string; // YYYY-MM-DD
  closeDate: string; // YYYY-MM-DD
  allotmentDate: string | null; // YYYY-MM-DD
  listingDate: string | null; // YYYY-MM-DD
  leadManagers: string | null;
  registrar: string | null;
  registrarUrl: string | null;
}

// ============================================================================
// Helper Utilities for Date Parsing & Sanitization
// ============================================================================
function parseDateToYMD(raw?: string | null, fallbackYear = new Date().getFullYear()): string | null {
  if (!raw) return null;
  const str = raw.replace(/\s+/g, ' ').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  const months: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };

  const m = str.match(/([a-zA-Z]{3})[a-z]*\s+(\d{1,2})(?:[,\s]+(\d{4}))?/i);
  if (m && m[1] && m[2]) {
    const mon = months[m[1].toLowerCase()];
    if (!mon) return null;
    const day = String(m[2]).padStart(2, '0');
    const year = m[3] ? m[3] : String(fallbackYear);
    return `${year}-${String(mon).padStart(2, '0')}-${day}`;
  }
  return null;
}

function cleanIpoName(rawName: string): string {
  return rawName
    .replace(/\s*\((sme|mainboard|nse sme|bse sme|nse|bse)\)/gi, '')
    .replace(/\s*ipo$/i, '')
    .trim();
}

function sanitizeSymbol(symbol?: string | null): string | null {
  if (!symbol) return null;
  const s = symbol.trim().toUpperCase();
  // Filter out placeholder/TBD codes (like "BAKI_..." or "TBD" or "NA")
  if (/^baki/i.test(s) || s === 'TBD' || s === 'NA' || s === 'N/A' || s === '-') {
    return null;
  }
  return s;
}

// ============================================================================
// Helper: Secure curl execution to handle Cloudflare TLS & cookies
// ============================================================================
function curlGet(url: string, cookieFile: string, referer?: string): string {
  const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
  const cookieArg = fs.existsSync(cookieFile)
    ? `-b "${cookieFile}" -c "${cookieFile}"`
    : `-c "${cookieFile}"`;
  const refArg = referer ? `-H "Referer: ${referer}"` : '';
  const cmd = `curl.exe -s ${cookieArg} -A "${userAgent}" ${refArg} "${url}"`;
  return execSync(cmd, { encoding: 'utf8', maxBuffer: 25 * 1024 * 1024 });
}

// ============================================================================
// 2. Provider Function: IPO Premium (https://www.ipopremium.in)
// ============================================================================
export async function fetchFromIpoPremium(
  siteUrl = 'https://www.ipopremium.in',
  log: (msg: string) => void = console.log,
): Promise<ScrapedIpoData[]> {
  const tempDir = os.tmpdir();
  const cookieFile = path.join(tempDir, `ip_cookie_${Date.now()}.txt`);

  try {
    const baseUrl = siteUrl.replace(/\/+$/, '');
    log(`[IpoPremium] Fetching home page from ${baseUrl}...`);

    const homeHtml = curlGet(baseUrl, cookieFile);

    // Extract signed AJAX URL from home script
    const match = homeHtml.match(/url:\s*"([^"]+)"/);
    if (!match || !match[1]) {
      log(`[IpoPremium] Debug: homeHtml length = ${homeHtml.length}, title = ${homeHtml.match(/<title>(.*?)<\/title>/i)?.[1] || 'none'}`);
      throw new Error('Could not discover signed AJAX data URL from IPO Premium home page.');
    }

    const signedUrl = match[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    log(`[IpoPremium] Discovered signed data URL: ${signedUrl}`);

    // Request the AJAX data
    const jsonText = curlGet(signedUrl, cookieFile, baseUrl);
    const parsed = JSON.parse(jsonText);
    const allItems: Array<{
      id: number;
      name: string;
      slug: string;
      type?: string;
      current_status?: string;
      script_code?: string;
      open?: string;
      close?: string;
      allotment_date?: string;
      listing_date?: string;
      min_price?: number;
      max_price?: number;
      lot_size?: string | number;
      issue_size?: string;
    }> = parsed.data || [];

    // Filter only upcoming status IPOs
    const upcomingList = allItems.filter(
      (item) => (item.current_status || '').toLowerCase() === 'upcoming',
    );

    log(`[IpoPremium] Found ${upcomingList.length} upcoming IPO(s) on the portal.`);

    const scrapedResults: ScrapedIpoData[] = [];

    // Visit each upcoming IPO detail page
    for (const item of upcomingList) {
      const detailUrl = `${baseUrl}/view/ipo/${item.id}/${item.slug}`;
      log(`[IpoPremium] Visiting detail page for [${item.id}] ${item.slug}...`);

      try {
        const detailHtml = curlGet(detailUrl, cookieFile, baseUrl);
        const $ = cheerio.load(detailHtml);

        // 1. IPO Name: remove mainboard or SME in brackets
        let rawName = $('.ip-hero__name').text().trim() || $('h1').text().trim();
        if (!rawName) {
          rawName = item.name ? cheerio.load(item.name).text().trim() : item.slug;
        }
        const companyName = cleanIpoName(rawName);

        // 2. IPO Type (Mainboard or SME from tags below the name)
        let ipoType: 'MAIN_BOARD' | 'SME' = 'MAIN_BOARD';
        const metaText = $('.ip-hero__meta').text().toLowerCase();
        if (metaText.includes('sme') || (item.type || '').toUpperCase() === 'SME') {
          ipoType = 'SME';
        }

        // 3. Symbol (e.g. JPL, MCL; if not shown then skip/null)
        let symbol: string | null = null;
        $('tr').each((_, tr) => {
          const rowText = $(tr).text().replace(/\s+/g, ' ').trim();
          const symMatch = rowText.match(/(?:Symbol|Script Code|NSE Code|BSE Code)\s*[:]?\s*([A-Za-z0-9]+)/i);
          if (symMatch && symMatch[1] && !symbol) {
            symbol = symMatch[1].toUpperCase();
          }
        });
        if (!symbol) {
          symbol = item.script_code || null;
        }
        symbol = sanitizeSymbol(symbol);

        // 4. Min Price & Max Price
        let minPrice = item.min_price || 0;
        let maxPrice = item.max_price || minPrice;
        const priceStatText = $('.ip-stat:contains("Price")').text();
        const priceMatch = priceStatText.match(/₹?\s*([\d,]+)(?:\s*[–\-to]+\s*₹?\s*([\d,]+))?/i);
        if (priceMatch && priceMatch[1]) {
          minPrice = Number(priceMatch[1].replace(/,/g, ''));
          maxPrice = priceMatch[2] ? Number(priceMatch[2].replace(/,/g, '')) : minPrice;
        }

        // 5. Lot Size
        let lotSize = Number(item.lot_size) || 1;
        const lotStatText = $('.ip-stat:contains("Lot")').text();
        const lotMatch = lotStatText.match(/(\d[\d,]*)\s*shares/i);
        if (lotMatch && lotMatch[1]) {
          lotSize = Number(lotMatch[1].replace(/,/g, ''));
        }

        // 6. Issue Size (in crs)
        let issueSize: number | null = null;
        const issueStatText =
          $('.ip-stat:contains("Price")').text() + ' ' + $('tr:contains("Total Issue Size")').text();
        const issueMatch = issueStatText.match(/₹?\s*([\d,.]+)\s*(?:cr|crore)/i);
        if (issueMatch && issueMatch[1]) {
          issueSize = Number(issueMatch[1].replace(/,/g, ''));
        } else if (item.issue_size) {
          const fallbackMatch = item.issue_size.match(/([\d,.]+)/);
          if (fallbackMatch && fallbackMatch[1]) {
            issueSize = Number(fallbackMatch[1].replace(/,/g, ''));
          }
        }

        // 7. Dates (Open, Close, Allotment, Listing)
        let openDate: string | null = null;
        let closeDate: string | null = null;
        let allotmentDate: string | null = null;
        let listingDate: string | null = null;

        $('.ip-timeline__step').each((_, el) => {
          const label = $(el).find('.ip-timeline__label').text().trim().toLowerCase();
          const dateText = $(el).find('.ip-timeline__date').text().trim();
          if (label.includes('open')) openDate = parseDateToYMD(dateText);
          else if (label.includes('close')) closeDate = parseDateToYMD(dateText);
          else if (label.includes('allotment')) allotmentDate = parseDateToYMD(dateText);
          else if (label.includes('listing')) listingDate = parseDateToYMD(dateText);
        });

        // Fallbacks from list data if detail timeline is incomplete
        if (!openDate && item.open) openDate = parseDateToYMD(item.open);
        if (!closeDate && item.close) closeDate = parseDateToYMD(item.close);
        if (!allotmentDate && item.allotment_date) allotmentDate = parseDateToYMD(item.allotment_date);
        if (!listingDate && item.listing_date) listingDate = parseDateToYMD(item.listing_date);

        // If open or close date is not established yet, provide current/future placeholder
        if (!openDate) openDate = new Date().toISOString().slice(0, 10);
        if (!closeDate) closeDate = openDate;

        // 8. Lead Managers
        const leadManagersList: string[] = [];
        $('#sec-lead-managers .ip-list li a, #sec-lead-managers a').each((_, el) => {
          const lm = $(el).text().trim();
          if (lm && !leadManagersList.includes(lm)) leadManagersList.push(lm);
        });
        const leadManagers = leadManagersList.length > 0 ? leadManagersList.join(', ') : null;

        // 9. Registrar & Registrar URL
        let registrar: string | null = null;
        let registrarUrl: string | null = null;
        const regEl = $('#sec-registrar .ip-contact div:has(i.fa-building) a');
        if (regEl.length > 0) {
          registrar = regEl.text().trim() || null;
        }
        const regUrlEl = $('#sec-registrar .ip-contact div:has(i.fa-globe) a');
        if (regUrlEl.length > 0) {
          registrarUrl = regUrlEl.attr('href') || null;
        }

        scrapedResults.push({
          companyName,
          symbol,
          ipoType,
          minPrice,
          maxPrice,
          lotSize,
          issueSize,
          openDate,
          closeDate,
          allotmentDate,
          listingDate,
          leadManagers,
          registrar,
          registrarUrl,
        });

        log(`[IpoPremium] ✓ Successfully parsed: "${companyName}" (Type: ${ipoType}, Symbol: ${symbol || 'None'})`);
      } catch (err) {
        log(`[IpoPremium] Warning: Failed to parse detail page for ${item.slug}: ${err}`);
      }
    }

    return scrapedResults;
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
// 3. Common Function: Store Scraped Upcoming IPOs into Database
// Used by all provider functions to persist IPOs with status "UPCOMING"
// ============================================================================
export async function saveUpcomingIposToDb(
  iposData: ScrapedIpoData[],
  log: (msg: string) => void = console.log,
): Promise<{ inserted: number; updated: number; total: number }> {
  // Resolve UPCOMING status from lookup_details
  const upcomingDetail = await LookupDetail.findOne({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'IPO_STATUS' } }],
    where: { code: 'UPCOMING' },
  });
  const upcomingStatusId = upcomingDetail ? upcomingDetail.id : 5;

  // Resolve IPO_TYPE lookup IDs
  const ipoTypeDetails = await LookupDetail.findAll({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'IPO_TYPE' } }],
  });
  const typeMap: Record<string, number> = {};
  for (const t of ipoTypeDetails) {
    typeMap[t.code] = t.id;
  }
  const MAIN_BOARD_ID = typeMap.MAIN_BOARD || 3;
  const SME_ID = typeMap.SME || 4;

  let inserted = 0;
  let updated = 0;

  for (const item of iposData) {
    const ipoTypeId = item.ipoType === 'SME' ? SME_ID : MAIN_BOARD_ID;

    // Check if IPO already exists by companyName or symbol
    const existingWhere: Array<Record<string, unknown>> = [
      { companyName: { [Op.iLike]: item.companyName } },
    ];
    if (item.symbol) {
      existingWhere.push({ symbol: item.symbol });
    }

    const existingIpo = await Ipo.findOne({
      where: {
        [Op.or]: existingWhere,
      },
    });

    if (existingIpo) {
      // Update existing record with refreshed upcoming data
      await existingIpo.update({
        symbol: item.symbol || existingIpo.symbol,
        ipoTypeId,
        minPrice: item.minPrice || existingIpo.minPrice,
        maxPrice: item.maxPrice || existingIpo.maxPrice,
        lotSize: item.lotSize || existingIpo.lotSize,
        issueSize: item.issueSize !== null ? item.issueSize : existingIpo.issueSize,
        openDate: item.openDate || existingIpo.openDate,
        closeDate: item.closeDate || existingIpo.closeDate,
        allotmentDate: item.allotmentDate || existingIpo.allotmentDate,
        listingDate: item.listingDate || existingIpo.listingDate,
        leadManagers: item.leadManagers || existingIpo.leadManagers,
        registrar: item.registrar || existingIpo.registrar,
        registrarUrl: item.registrarUrl || existingIpo.registrarUrl,
      });
      log(`[DB] Updated existing IPO: "${item.companyName}" (ID: ${existingIpo.id})`);
      updated++;
    } else {
      // Create new IPO entry with UPCOMING status
      const created = await Ipo.create({
        companyName: item.companyName,
        symbol: item.symbol,
        ipoTypeId,
        statusId: upcomingStatusId, // UPCOMING
        minPrice: item.minPrice,
        maxPrice: item.maxPrice,
        lotSize: item.lotSize,
        issueSize: item.issueSize,
        openDate: item.openDate,
        closeDate: item.closeDate,
        allotmentDate: item.allotmentDate,
        listingDate: item.listingDate,
        leadManagers: item.leadManagers,
        registrar: item.registrar,
        registrarUrl: item.registrarUrl,
        isManualCreation: false,
        isAllotmentDeclared: false,
      });
      log(`[DB] ✓ Inserted new UPCOMING IPO: "${item.companyName}" (ID: ${created.id})`);
      inserted++;
    }
  }

  return { inserted, updated, total: iposData.length };
}

// ============================================================================
// 4. Main Scheduler Handler: fetchUpcomingIpos
// ============================================================================
export async function fetchUpcomingIposHandler(context: TaskContext) {
  context.log('Starting fetchUpcomingIpos scheduler execution...');

  // 1. Fetch provider site URL from configurations table
  const config = await Configuration.findOne({
    where: {
      referenceCode: 'IPO_DETAILS_PROVIDER',
      isActive: true,
    },
  });

  const providerUrl = config?.value || 'https://www.ipopremium.in';
  context.log(`Using IPO details provider URL from configuration: "${providerUrl}"`);

  // 2. Fetch upcoming IPOs using provider function (currently IPO Premium)
  const scrapedIpos = await fetchFromIpoPremium(providerUrl, context.log);

  if (scrapedIpos.length === 0) {
    context.log('No upcoming IPOs found to store.');
    return {
      success: true,
      providerUrl,
      fetchedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
    };
  }

  // 3. Persist fetched upcoming IPOs to PostgreSQL using common function
  const dbResult = await saveUpcomingIposToDb(scrapedIpos, context.log);

  context.log(
    `Completed fetchUpcomingIpos: ${dbResult.inserted} inserted, ${dbResult.updated} updated (Total: ${dbResult.total})`,
  );

  return {
    success: true,
    providerUrl,
    fetchedCount: scrapedIpos.length,
    insertedCount: dbResult.inserted,
    updatedCount: dbResult.updated,
    items: scrapedIpos.map((i) => ({
      companyName: i.companyName,
      symbol: i.symbol,
      ipoType: i.ipoType,
      dates: `${i.openDate} to ${i.closeDate}`,
    })),
  };
}
