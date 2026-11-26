import { execSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as cheerio from 'cheerio';
import dotenv from 'dotenv';

// Load environment variables (supports running from repo root or api directory)
const candidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'api/.env'),
];
for (const p of candidates) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}

import { connectDatabase } from '../config/database.js';
import { Ipo } from '../modules/ipos/ipo.model.js';
import { LookupDetail } from '../modules/lookups/lookup-detail.model.js';
import { Lookup } from '../modules/lookups/lookup.model.js';

// ============================================================================
// CONFIGURATION
// ============================================================================
export const SITE_URL = 'https://www.ipopremium.in';

// ============================================================================
// Month Lookups & Data Interfaces
// ============================================================================
const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export interface ParsedDateWithYear {
  year: number;
  month: number;
  day: number;
  formatted: string; // YYYY-MM-DD
}

export interface MonthDay {
  month: number;
  day: number;
}

export interface ResolvedDates {
  openDate: string;
  closeDate: string;
  allotmentDate: string | null;
  listingDate: string;
  listingYear: number;
}

interface SiteCatalogItem {
  id: number;
  name: string;
  slug: string;
  script_code?: string;
  listing_date?: string;
}

// ============================================================================
// Helper Utilities for Date Parsing & Year Inference
// ============================================================================

/**
 * Extracts month and day from strings like "Dec 29", "Jan 02", "2026-12-29", "11 Jan", etc.
 */
export function parseMonthDay(str?: string | null): MonthDay | null {
  if (!str) return null;
  const cleaned = str.replace(/<[^>]+>/g, '').replace(/(\d+)(st|nd|rd|th)\b/gi, '$1').replace(/\s+/g, ' ').trim();

  // Pattern YYYY-MM-DD
  const ymdMatch = cleaned.match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (ymdMatch && ymdMatch[1] && ymdMatch[2]) {
    return { month: parseInt(ymdMatch[1], 10), day: parseInt(ymdMatch[2], 10) };
  }

  // Pattern "Dec 29" or "December 29"
  const m1 = cleaned.match(/([a-zA-Z]{3,9})\s+(\d{1,2})/i);
  if (m1 && m1[1] && m1[2]) {
    const mon = MONTH_MAP[m1[1].toLowerCase()];
    if (mon) return { month: mon, day: parseInt(m1[2], 10) };
  }

  // Pattern "29 Dec" or "29 December"
  const m2 = cleaned.match(/(\d{1,2})\s+([a-zA-Z]{3,9})/i);
  if (m2 && m2[1] && m2[2]) {
    const mon = MONTH_MAP[m2[2].toLowerCase()];
    if (mon) return { month: mon, day: parseInt(m2[1], 10) };
  }

  return null;
}

/**
 * Extracts the full listing date with year from hero label / chips / meta.
 * Supports patterns like:
 *  - "Listed on Oct 23, 2026"
 *  - "Listed on 1st Jan 2026"
 *  - "Listed on Jan 11, 2023"
 *  - "Listed on 11 Jan 2023"
 */
export function parseListedOnLabel(rawText: string): ParsedDateWithYear | null {
  if (!rawText) return null;

  // Remove ordinal suffixes (1st -> 1, 2nd -> 2, 3rd -> 3, 23rd -> 23)
  const cleaned = rawText
    .replace(/(\d+)(st|nd|rd|th)\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  // Pattern A: "Listed on Oct 23, 2024" or "Listed on January 11, 2023"
  const mA = cleaned.match(/listed\s+on\s+([a-zA-Z]{3,9})\s+(\d{1,2})[,\s]+(\d{4})/i);
  if (mA && mA[1] && mA[2] && mA[3]) {
    const mon = MONTH_MAP[mA[1].toLowerCase()];
    if (mon) {
      const year = parseInt(mA[3], 10);
      const day = parseInt(mA[2], 10);
      return {
        year,
        month: mon,
        day,
        formatted: `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      };
    }
  }

  // Pattern B: "Listed on 1 Jan 2026" or "Listed on 11 Jan 2023"
  const mB = cleaned.match(/listed\s+on\s+(\d{1,2})\s+([a-zA-Z]{3,9})[,\s]+(\d{4})/i);
  if (mB && mB[1] && mB[2] && mB[3]) {
    const mon = MONTH_MAP[mB[2].toLowerCase()];
    if (mon) {
      const year = parseInt(mB[3], 10);
      const day = parseInt(mB[1], 10);
      return {
        year,
        month: mon,
        day,
        formatted: `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      };
    }
  }

  // Pattern C: Fallback any "Listed on ... YYYY" within sentence/meta
  const mC = cleaned.match(/listed\s+on\s+(.+?)(?:views|\.|$)/i);
  if (mC && mC[1]) {
    const segment = mC[1].trim();
    const yMatch = segment.match(/\b(20\d{2}|19\d{2})\b/);
    if (yMatch && yMatch[1] && yMatch[0]) {
      const year = parseInt(yMatch[1], 10);
      for (const [mName, mNum] of Object.entries(MONTH_MAP)) {
        if (segment.toLowerCase().includes(mName)) {
          const dMatch = segment.replace(yMatch[0], '').match(/\b(\d{1,2})\b/);
          if (dMatch && dMatch[1]) {
            const day = parseInt(dMatch[1], 10);
            return {
              year,
              month: mNum,
              day,
              formatted: `${year}-${String(mNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
            };
          }
        }
      }
    }
  }

  return null;
}

/**
 * Resolves all IPO dates (Open, Close, Allotment, Listing) using the anchor listingYear.
 * Accurately handles crossing year boundaries:
 *  - If Listing is in Jan/Feb (e.g. Jan 1, 2026) and Open/Close are in Dec/Nov (e.g. Dec 24),
 *    Open and Close are correctly attributed to the preceding year (2025).
 *  - Enforces: openDate <= closeDate <= allotmentDate <= listingDate.
 */
export function resolveIpoDatesWithYear(
  listingLabelDate: ParsedDateWithYear,
  rawDates: {
    listingMD?: MonthDay | null;
    allotmentMD?: MonthDay | null;
    closeMD?: MonthDay | null;
    openMD?: MonthDay | null;
  },
): ResolvedDates {
  const listingYear = listingLabelDate.year;

  // 1. Resolve Listing Date
  let listingMonth = listingLabelDate.month;
  let listingDay = listingLabelDate.day;
  if (rawDates.listingMD) {
    listingMonth = rawDates.listingMD.month;
    listingDay = rawDates.listingMD.day;
  }
  const listingDate = `${listingYear}-${String(listingMonth).padStart(2, '0')}-${String(listingDay).padStart(2, '0')}`;

  // 2. Resolve Allotment Date (must be <= listingDate)
  let allotmentDate: string | null = null;
  let allotYear = listingYear;
  let allotMonth = listingMonth;
  let allotDay = listingDay;

  if (rawDates.allotmentMD) {
    allotMonth = rawDates.allotmentMD.month;
    allotDay = rawDates.allotmentMD.day;

    // Boundary check: if allotment month is strictly greater than listing month
    // (e.g. Allotment in Dec (12), Listing in Jan (1)), it occurred in listingYear - 1
    if (allotMonth > listingMonth) {
      allotYear = listingYear - 1;
    } else if (allotMonth === listingMonth && allotDay > listingDay) {
      allotYear = listingYear - 1;
    } else {
      allotYear = listingYear;
    }
    allotmentDate = `${allotYear}-${String(allotMonth).padStart(2, '0')}-${String(allotDay).padStart(2, '0')}`;
  }

  // Reference for Close Date is Allotment Date (or Listing Date if allotment is missing)
  const refCloseYear = allotmentDate ? allotYear : listingYear;
  const refCloseMonth = allotmentDate ? allotMonth : listingMonth;
  const refCloseDay = allotmentDate ? allotDay : listingDay;

  // 3. Resolve Close Date (must be <= allotmentDate / listingDate)
  let closeYear = refCloseYear;
  let closeMonth = refCloseMonth;
  let closeDay = refCloseDay;

  if (rawDates.closeMD) {
    closeMonth = rawDates.closeMD.month;
    closeDay = rawDates.closeMD.day;

    if (closeMonth > refCloseMonth) {
      closeYear = refCloseYear - 1;
    } else if (closeMonth === refCloseMonth && closeDay > refCloseDay) {
      closeYear = refCloseYear - 1;
    } else {
      closeYear = refCloseYear;
    }
  }
  const closeDate = `${closeYear}-${String(closeMonth).padStart(2, '0')}-${String(closeDay).padStart(2, '0')}`;

  // 4. Resolve Open Date (must be <= closeDate)
  let openYear = closeYear;
  let openMonth = closeMonth;
  let openDay = closeDay;

  if (rawDates.openMD) {
    openMonth = rawDates.openMD.month;
    openDay = rawDates.openMD.day;

    if (openMonth > closeMonth) {
      openYear = closeYear - 1;
    } else if (openMonth === closeMonth && openDay > closeDay) {
      openYear = closeYear - 1;
    } else {
      openYear = closeYear;
    }
  }
  const openDate = `${openYear}-${String(openMonth).padStart(2, '0')}-${String(openDay).padStart(2, '0')}`;

  return {
    openDate,
    closeDate,
    allotmentDate,
    listingDate,
    listingYear,
  };
}

// ============================================================================
// Network Utilities
// ============================================================================
function curlGet(url: string, cookieFile: string, referer?: string): string {
  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  const cookieArg = fs.existsSync(cookieFile)
    ? `-b "${cookieFile}" -c "${cookieFile}"`
    : `-c "${cookieFile}"`;
  const refArg = referer ? `-H "Referer: ${referer}"` : '';
  const cmd = `curl.exe -s -L -g --max-time 15 ${cookieArg} -A "${userAgent}" ${refArg} "${url}"`;
  return execSync(cmd, { encoding: 'utf8', maxBuffer: 25 * 1024 * 1024, timeout: 20000 });
}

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

function searchPortal(
  signedUrl: string,
  cookieFile: string,
  baseUrl: string,
  query: string,
): SiteCatalogItem[] {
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
    const jsonText = curlGet(fullUrl, cookieFile, `${baseUrl}/`);
    const parsed = JSON.parse(jsonText);
    return parsed.data || [];
  } catch {
    return [];
  }
}

// ============================================================================
// Main Execution Function
// ============================================================================
async function run() {
  console.log('================================================================================');
  console.log('                 CORRECT IPO DATES & YEAR INFERENCE SCRIPT                     ');
  console.log('================================================================================');

  // Parse optional CLI options:
  // e.g. npm run correct:ipo-dates -- --start=0 --limit=100
  // e.g. npm run correct:ipo-dates -- --id=106
  const args = process.argv.slice(2);
  const startArg = args.find((a) => a.startsWith('--start='));
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const idArg = args.find((a) => a.startsWith('--id='));

  const startIndex = startArg ? parseInt(startArg.split('=')[1] || '0', 10) : 0;
  const maxLimit = limitArg ? parseInt(limitArg.split('=')[1] || '0', 10) : null;
  const specificId = idArg ? parseInt(idArg.split('=')[1] || '0', 10) : null;

  // 1. Connect to PostgreSQL Database
  console.log('\n[1/4] Connecting to PostgreSQL Database...');
  await connectDatabase();

  // 2. Fetch all LISTED IPOs from DB
  console.log('[2/4] Fetching LISTED IPOs from database...');
  const listedStatus = await LookupDetail.findOne({
    include: [{ model: Lookup, as: 'lookup', where: { code: 'IPO_STATUS' } }],
    where: { code: 'LISTED' },
  });

  const statusId = listedStatus ? listedStatus.id : 9;

  const whereClause: Record<string, any> = { statusId };
  if (specificId) {
    whereClause.id = specificId;
  }

  const allListedIpos = await Ipo.findAll({
    where: whereClause,
    order: [['id', 'ASC']],
  });

  const iposToProcess = maxLimit
    ? allListedIpos.slice(startIndex, startIndex + maxLimit)
    : allListedIpos.slice(startIndex);

  console.log(
    `✓ Found ${allListedIpos.length} total LISTED IPO(s) in DB. Target set for this run: ${iposToProcess.length} (starting at index ${startIndex}).`,
  );

  if (iposToProcess.length === 0) {
    console.log('No IPOs to process. Exiting.');
    process.exit(0);
  }

  // 3. Connect to Portal & Discover Signed URL
  const baseUrl = SITE_URL.replace(/\/+$/, '');
  console.log(`\n[3/4] Connecting to portal at ${baseUrl}...`);

  const tempDir = os.tmpdir();
  const cookieFile = path.join(tempDir, `fix_dates_cookie_${Date.now()}.txt`);

  try {
    const homeHtml = curlGet(baseUrl, cookieFile);
    const match = homeHtml.match(/url:\s*"([^"]+)"/);
    if (!match || !match[1]) {
      throw new Error('Could not discover signed AJAX data URL from IPO Premium home page.');
    }
    const signedUrl = match[1].replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    console.log(`✓ Discovered signed data URL: ${signedUrl}`);

    // Pre-load feed catalog (first 200 items in memory to fast-track most recent IPOs)
    console.log('Loading portal catalog index...');
    const catalogItems: SiteCatalogItem[] = [];
    try {
      for (const offset of [0, 100]) {
        const jsonText = curlGet(`${signedUrl}&start=${offset}&length=100`, cookieFile, `${baseUrl}/`);
        const parsed = JSON.parse(jsonText);
        if (parsed?.data && Array.isArray(parsed.data)) {
          catalogItems.push(...parsed.data);
        }
      }
      console.log(`✓ Pre-cached ${catalogItems.length} items from portal feed.`);
    } catch (e: any) {
      console.log(`Notice: Catalog pre-cache note: ${e.message}`);
    }

    // 4. One-by-one visit detail pages, extract listing date label, and correct all dates
    console.log('\n[4/4] Visiting detail pages and correcting dates with exact year...');
    let updatedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;

    for (let i = 0; i < iposToProcess.length; i++) {
      const ipo = iposToProcess[i];
      if (!ipo) continue;
      const indexStr = `[${i + 1}/${iposToProcess.length}] [ID: ${ipo.id}]`;
      process.stdout.write(`${indexStr} "${ipo.companyName}"... `);

      try {
        // Step A: Locate portal item (catalog match or portal search)
        const normDbName = normalizeForMatch(ipo.companyName);
        const dbSymbol = (ipo.symbol || '').toUpperCase().trim();

        let matched = catalogItems.find((it) => {
          if (dbSymbol && it.script_code && it.script_code.toUpperCase().trim() === dbSymbol) {
            return true;
          }
          const rawItemName = it.name ? cheerio.load(it.name).text() : it.slug;
          const normItem = normalizeForMatch(rawItemName);
          if (normDbName === normItem) return true;
          if (normDbName.length >= 6 && normItem.includes(normDbName)) return true;
          if (normItem.length >= 6 && normDbName.includes(normItem)) return true;
          const cleanSlug = normalizeForMatch(it.slug);
          if (cleanSlug.includes(normDbName) || normDbName.includes(cleanSlug)) return true;
          return false;
        });

        // If not in pre-cached catalog, perform live portal search
        if (!matched) {
          const query = getSearchQuery(ipo.companyName);
          const searchResults = searchPortal(signedUrl, cookieFile, baseUrl, query);
          matched = searchResults.find((it) => {
            if (dbSymbol && it.script_code && it.script_code.toUpperCase().trim() === dbSymbol) {
              return true;
            }
            const rawItemName = it.name ? cheerio.load(it.name).text() : it.slug;
            const normItem = normalizeForMatch(rawItemName);
            if (normDbName === normItem) return true;
            if (normDbName.length >= 6 && normItem.includes(normDbName)) return true;
            if (normItem.length >= 6 && normDbName.includes(normItem)) return true;
            const cleanSlug = normalizeForMatch(it.slug);
            if (cleanSlug.includes(normDbName) || normDbName.includes(cleanSlug)) return true;
            return false;
          });

          // Fallback single word search if still not found
          if (!matched && query.includes(' ')) {
            const firstWord = query.split(' ')[0] || '';
            if (firstWord.length >= 3) {
              const fbResults = searchPortal(signedUrl, cookieFile, baseUrl, firstWord);
              matched = fbResults.find((it) => {
                const rawItemName = it.name ? cheerio.load(it.name).text() : it.slug;
                const normItem = normalizeForMatch(rawItemName);
                return normDbName.includes(normItem) || normItem.includes(normDbName);
              });
            }
          }
        }

        if (!matched) {
          console.log(`- Skipped (No portal match found)`);
          skippedCount++;
          continue;
        }

        // Step B: Visit Detail Page
        const detailUrl = `${baseUrl}/view/ipo/${matched.id}/${matched.slug}`;
        const detailHtml = curlGet(detailUrl, cookieFile, `${baseUrl}/`);
        const $ = cheerio.load(detailHtml);

        // Step C: Extract Listing Date Label below IPO name
        let listingLabelText: string | null = null;

        // 1. Check .ip-hero chips (e.g. <span class="ip-chip">Listed on Oct 23, 2026</span>)
        $('.ip-hero .ip-chip, .ip-hero__meta span').each((_, el) => {
          const text = $(el).text().replace(/\s+/g, ' ').trim();
          if (/listed\s+on/i.test(text) && !listingLabelText) {
            listingLabelText = text;
          }
        });

        // 2. Check full .ip-hero__meta text
        if (!listingLabelText) {
          const heroMeta = $('.ip-hero__meta').text().replace(/\s+/g, ' ').trim();
          const matchMeta = heroMeta.match(/listed\s+on\s+[^·\n\r<]+/i);
          if (matchMeta && matchMeta[0]) {
            listingLabelText = matchMeta[0];
          }
        }

        // 3. Check <meta name="description"> or og:description
        if (!listingLabelText) {
          const metaDesc = $('meta[name="description"], meta[property="og:description"]').attr('content') || '';
          const matchDesc = metaDesc.match(/listed\s+on\s+[^.]+/i);
          if (matchDesc && matchDesc[0]) {
            listingLabelText = matchDesc[0];
          }
        }

        if (!listingLabelText) {
          console.log(`- Skipped (No "Listed on" label found on detail page)`);
          skippedCount++;
          continue;
        }

        const parsedLabel = parseListedOnLabel(listingLabelText);
        if (!parsedLabel) {
          console.log(`- Skipped (Could not parse date from label: "${listingLabelText}")`);
          skippedCount++;
          continue;
        }

        // Step D: Extract Timeline Steps from detail page (with fallback to existing DB dates)
        let openMD: MonthDay | null = null;
        let closeMD: MonthDay | null = null;
        let allotmentMD: MonthDay | null = null;
        let listingMD: MonthDay | null = null;

        $('.ip-timeline__step').each((_, el) => {
          const label = $(el).find('.ip-timeline__label').text().trim().toLowerCase();
          const dateText = $(el).find('.ip-timeline__date').text().trim();
          if (label.includes('open')) openMD = parseMonthDay(dateText);
          else if (label.includes('close')) closeMD = parseMonthDay(dateText);
          else if (label.includes('allotment')) allotmentMD = parseMonthDay(dateText);
          else if (label.includes('listing')) listingMD = parseMonthDay(dateText);
        });

        // Fallbacks from existing DB values if timeline step was empty
        if (!openMD && ipo.openDate) openMD = parseMonthDay(ipo.openDate);
        if (!closeMD && ipo.closeDate) closeMD = parseMonthDay(ipo.closeDate);
        if (!allotmentMD && ipo.allotmentDate) allotmentMD = parseMonthDay(ipo.allotmentDate);
        if (!listingMD && ipo.listingDate) listingMD = parseMonthDay(ipo.listingDate);

        // Step E: Compute Exact Dates With Year & Year-Boundary Crossing
        const resolved = resolveIpoDatesWithYear(parsedLabel, {
          listingMD,
          allotmentMD,
          closeMD,
          openMD,
        });

        // Step F: Update Database Record
        await ipo.update({
          openDate: resolved.openDate,
          closeDate: resolved.closeDate,
          allotmentDate: resolved.allotmentDate,
          listingDate: resolved.listingDate,
        });

        updatedCount++;
        console.log(
          `✓ Updated (Year: ${resolved.listingYear}) [Open: ${resolved.openDate} | Close: ${resolved.closeDate} | Allot: ${resolved.allotmentDate || 'N/A'} | List: ${resolved.listingDate}]`,
        );
      } catch (err: any) {
        errorCount++;
        console.log(`✗ Error: ${err.message}`);
      }
    }

    console.log('\n================================================================================');
    console.log('✓ DATE CORRECTION EXECUTION SUMMARY:');
    console.log(`  • Total LISTED IPOs in scope: ${iposToProcess.length}`);
    console.log(`  • Successfully Updated:       ${updatedCount}`);
    console.log(`  • Skipped:                    ${skippedCount}`);
    console.log(`  • Errors:                     ${errorCount}`);
    console.log('================================================================================');
  } finally {
    if (fs.existsSync(cookieFile)) {
      try {
        fs.unlinkSync(cookieFile);
      } catch {}
    }
  }

  process.exit(0);
}

run().catch((err) => {
  console.error('\nFatal script error:', err);
  process.exit(1);
});
