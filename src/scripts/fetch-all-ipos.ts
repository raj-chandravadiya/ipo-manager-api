import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as cheerio from "cheerio";
import dotenv from "dotenv";
import { Op } from "sequelize";

// Load environment variables (supports running from repo root or api directory)
const rootEnv = path.resolve(process.cwd(), ".env");
const apiEnv = path.resolve(process.cwd(), "api/.env");
if (fs.existsSync(rootEnv)) {
	dotenv.config({ path: rootEnv });
} else if (fs.existsSync(apiEnv)) {
	dotenv.config({ path: apiEnv });
} else {
	dotenv.config();
}

import {
	assertSupportedSiteVersion,
	curlExecSimple,
	curlGet,
	curlGetWithStatus,
	PORTAL_FEED_COLUMNS,
	safeCurlGet,
	safeFetchHtmlWithRetry,
	SUPPORTED_SITE_RELEASE_VERSION,
} from "../common/utils/portal-scraper.util.js";
import { connectDatabase } from "../config/database.js";
import { IpoSubscriptionDetail } from "../modules/ipos/ipo-subscription-detail.model.js";
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";

// ============================================================================
// CONFIGURATION
// By default, running 'npm run fetch:all-ipos' automatically processes ALL pages
// in one go from Page 1 to the last page.
//
// Optional CLI controls:
//   --page=2        Run ONLY Page 2
//   --start-page=3  Start from Page 3 and proceed to the end
//   --max-pages=5   Process at most 5 pages in this run
//   --force         Bypass portal release version check
// ============================================================================
export const PAGE_SIZE = 100; // Items per page (portal maximum is 100)
export const SITE_URL = "https://www.ipopremium.in"; // Hardcoded portal URL (no configuration table entry)
export { SUPPORTED_SITE_RELEASE_VERSION };

// ============================================================================
// Month Lookups & Data Structures
// ============================================================================
const MONTH_MAP: Record<string, number> = {
	jan: 1,
	january: 1,
	feb: 2,
	february: 2,
	mar: 3,
	march: 3,
	apr: 4,
	april: 4,
	may: 5,
	jun: 6,
	june: 6,
	jul: 7,
	july: 7,
	aug: 8,
	august: 8,
	sep: 9,
	september: 9,
	oct: 10,
	october: 10,
	nov: 11,
	november: 11,
	dec: 12,
	december: 12,
};

export interface MonthDay {
	month: number;
	day: number;
}

export interface ParsedDateWithYear {
	year: number;
	month: number;
	day: number;
	formatted: string; // YYYY-MM-DD
}

export interface ScrapedSubscriptionBreakup {
	subscriptionType: "BY_SHARE" | "BY_APPLICATION";
	categoryCode: string;
	offeredUnits: number;
	appliedUnits: number;
	subscriptionTimes: number;
}

export interface ScrapedAllIpoData {
	companyName: string;
	symbol: string | null;
	ipoType: "MAIN_BOARD" | "SME";
	status: "UPCOMING" | "OPEN" | "CLOSED" | "ALLOTTED" | "LISTED";
	minPrice: number;
	maxPrice: number;
	lotSize: number;
	issueSize: number | null;
	openDate: string;
	closeDate: string;
	allotmentDate: string | null;
	listingDate: string | null;
	leadManagers: string | null;
	registrar: string | null;
	registrarUrl: string | null;
	gmpPrice: number;
	gmpPercentage: number | null;
	listingPrice: number | null;
	listingPercentage: number | null;
	currentPrice: number | null;
	currentPercentage: number | null;
	subscriptions: ScrapedSubscriptionBreakup[];
}

// ============================================================================
// Helper Utilities for Date Parsing & Year Inference
// ============================================================================

/**
 * Extracts month and day from strings like "Dec 29", "Jan 02", "2026-12-29", "11 Jan", etc.
 */
function parseMonthDay(str?: string | null): MonthDay | null {
	if (!str) return null;
	const cleaned = str
		.replace(/<[^>]+>/g, "")
		.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1")
		.replace(/\s+/g, " ")
		.trim();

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
 * Parses full listing date with year from hero label, chips, or meta tag.
 * Handles:
 *  - "Listed on Oct 23, 2026"
 *  - "Listed on 1st Jan 2026"
 *  - "Listed on Jan 11, 2023"
 *  - "Listed on 11 Jan 2023"
 */
function parseListedOnLabel(rawText: string): ParsedDateWithYear | null {
	if (!rawText) return null;

	const cleaned = rawText
		.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1")
		.replace(/\s+/g, " ")
		.trim();

	// Pattern A: "Listed on Oct 23, 2024" or "Listed on January 11, 2023"
	const mA = cleaned.match(
		/listed\s+on\s+([a-zA-Z]{3,9})\s+(\d{1,2})[,\s]+(\d{4})/i,
	);
	if (mA && mA[1] && mA[2] && mA[3]) {
		const mon = MONTH_MAP[mA[1].toLowerCase()];
		if (mon) {
			const year = parseInt(mA[3], 10);
			const day = parseInt(mA[2], 10);
			return {
				year,
				month: mon,
				day,
				formatted: `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
			};
		}
	}

	// Pattern B: "Listed on 1 Jan 2026" or "Listed on 11 Jan 2023"
	const mB = cleaned.match(
		/listed\s+on\s+(\d{1,2})\s+([a-zA-Z]{3,9})[,\s]+(\d{4})/i,
	);
	if (mB && mB[1] && mB[2] && mB[3]) {
		const mon = MONTH_MAP[mB[2].toLowerCase()];
		if (mon) {
			const year = parseInt(mB[3], 10);
			const day = parseInt(mB[1], 10);
			return {
				year,
				month: mon,
				day,
				formatted: `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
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
					const dMatch = segment.replace(yMatch[0], "").match(/\b(\d{1,2})\b/);
					if (dMatch && dMatch[1]) {
						const day = parseInt(dMatch[1], 10);
						return {
							year,
							month: mNum,
							day,
							formatted: `${year}-${String(mNum).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
						};
					}
				}
			}
		}
	}

	return null;
}

/**
 * Resolves all IPO dates for LISTED IPOs using the anchor listingYear.
 * Accurately handles crossing year boundaries:
 *  - If Listing is in Jan/Feb (e.g. 1st Jan 2026) and Open/Close are in Dec/Nov (e.g. 24 Dec),
 *    Open and Close are correctly attributed to the preceding year (2025).
 *  - Enforces: openDate <= closeDate <= allotmentDate <= listingDate.
 */
function resolveIpoDatesWithYear(
	listingLabelDate: ParsedDateWithYear,
	rawDates: {
		listingMD?: MonthDay | null;
		allotmentMD?: MonthDay | null;
		closeMD?: MonthDay | null;
		openMD?: MonthDay | null;
	},
): {
	openDate: string;
	closeDate: string;
	allotmentDate: string | null;
	listingDate: string;
	listingYear: number;
} {
	const listingYear = listingLabelDate.year;

	// 1. Resolve Listing Date
	let listingMonth = listingLabelDate.month;
	let listingDay = listingLabelDate.day;
	if (rawDates.listingMD) {
		listingMonth = rawDates.listingMD.month;
		listingDay = rawDates.listingMD.day;
	}
	const listingDate = `${listingYear}-${String(listingMonth).padStart(2, "0")}-${String(listingDay).padStart(2, "0")}`;

	// 2. Resolve Allotment Date (must be <= listingDate)
	let allotmentDate: string | null = null;
	let allotYear = listingYear;
	let allotMonth = listingMonth;
	let allotDay = listingDay;

	if (rawDates.allotmentMD) {
		allotMonth = rawDates.allotmentMD.month;
		allotDay = rawDates.allotmentMD.day;

		if (allotMonth > listingMonth) {
			allotYear = listingYear - 1;
		} else if (allotMonth === listingMonth && allotDay > listingDay) {
			allotYear = listingYear - 1;
		} else {
			allotYear = listingYear;
		}
		allotmentDate = `${allotYear}-${String(allotMonth).padStart(2, "0")}-${String(allotDay).padStart(2, "0")}`;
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
	const closeDate = `${closeYear}-${String(closeMonth).padStart(2, "0")}-${String(closeDay).padStart(2, "0")}`;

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
	const openDate = `${openYear}-${String(openMonth).padStart(2, "0")}-${String(openDay).padStart(2, "0")}`;

	return {
		openDate,
		closeDate,
		allotmentDate,
		listingDate,
		listingYear,
	};
}

/**
 * Resolves dates for upcoming/open IPOs where no historical listing label exists yet.
 * Forward resolves with rollover support (e.g. Dec -> Jan rolls year to year + 1).
 */
function resolveUpcomingIpoDates(
	rawDates: {
		openMD?: MonthDay | null;
		closeMD?: MonthDay | null;
		allotmentMD?: MonthDay | null;
		listingMD?: MonthDay | null;
	},
	baseYear = new Date().getFullYear(),
): {
	openDate: string;
	closeDate: string;
	allotmentDate: string | null;
	listingDate: string | null;
} {
	const openMD = rawDates.openMD || {
		month: new Date().getMonth() + 1,
		day: new Date().getDate(),
	};
	let openYear = baseYear;
	const openDate = `${openYear}-${String(openMD.month).padStart(2, "0")}-${String(openMD.day).padStart(2, "0")}`;

	let closeYear = openYear;
	let closeDate = openDate;
	if (rawDates.closeMD) {
		if (rawDates.closeMD.month < openMD.month) {
			closeYear = openYear + 1;
		}
		closeDate = `${closeYear}-${String(rawDates.closeMD.month).padStart(2, "0")}-${String(rawDates.closeMD.day).padStart(2, "0")}`;
	}

	let allotmentDate: string | null = null;
	let allotYear = closeYear;
	if (rawDates.allotmentMD) {
		if (
			rawDates.allotmentMD.month < (rawDates.closeMD?.month || openMD.month)
		) {
			allotYear = closeYear + 1;
		}
		allotmentDate = `${allotYear}-${String(rawDates.allotmentMD.month).padStart(2, "0")}-${String(rawDates.allotmentMD.day).padStart(2, "0")}`;
	}

	let listingDate: string | null = null;
	let listYear = allotmentDate ? allotYear : closeYear;
	if (rawDates.listingMD) {
		const refMonth =
			rawDates.allotmentMD?.month || rawDates.closeMD?.month || openMD.month;
		if (rawDates.listingMD.month < refMonth) {
			listYear = (allotmentDate ? allotYear : closeYear) + 1;
		}
		listingDate = `${listYear}-${String(rawDates.listingMD.month).padStart(2, "0")}-${String(rawDates.listingMD.day).padStart(2, "0")}`;
	}

	return { openDate, closeDate, allotmentDate, listingDate };
}

function cleanIpoName(rawName: string): string {
	return rawName
		.replace(/\s*\((sme|mainboard|nse sme|bse sme|nse|bse)\)/gi, "")
		.replace(/\s*ipo$/i, "")
		.replace(/\s+/g, " ")
		.trim();
}

function sanitizeSymbol(symbol?: string | null): string | null {
	if (!symbol) return null;
	const s = symbol.trim().toUpperCase();
	if (
		/^baki/i.test(s) ||
		/^ai_/i.test(s) ||
		s === "TBD" ||
		s === "NA" ||
		s === "N/A" ||
		s === "-"
	) {
		return null;
	}
	return s;
}

/**
 * Fetches live regular market quote for a stock symbol from NSE or BSE via exchange market feed.
 */
function fetchMarketQuote(symbol: string): number | null {
	const parts = symbol.replace(/^(?:BAKI_|AI_)/i, "").split("_");
	const firstPart = parts[0] || "";
	const cleanSymbol = firstPart.trim().toUpperCase();
	if (
		!cleanSymbol ||
		cleanSymbol === "TBD" ||
		cleanSymbol === "NA" ||
		cleanSymbol === "-"
	) {
		return null;
	}

	for (const suffix of [".NS", ".BO"]) {
		try {
			const url = `https://query1.finance.yahoo.com/v8/finance/chart/${cleanSymbol}${suffix}?interval=1d`;
			const res = curlExecSimple(url, [], 8000);
			const data = JSON.parse(res);
			const meta = data.chart?.result?.[0]?.meta;
			if (meta?.regularMarketPrice && Number(meta.regularMarketPrice) > 0) {
				return Number(meta.regularMarketPrice);
			}
		} catch {
			// try next suffix
		}
	}

	return null;
}

/**
 * Maps raw category names from subscription tables to canonical lookup codes.
 */
function mapCategoryCode(rawCategory: string): string | null {
	const norm = rawCategory.trim();

	if (/qib/i.test(norm)) return "QIB";
	if (/shni|(?:2|3)\s*[-to]+\s*10|2\s*\+/i.test(norm)) return "HNI_2_TO_10";
	if (/bhni|10\s*\+|10\s*l/i.test(norm)) return "HNI_10_PLUS";
	if (/^(?:hnis?|nii)$/i.test(norm) || /^hnis?\b/i.test(norm)) return "HNI";
	if (/retail|individual/i.test(norm)) return "RETAIL";
	if (/employee/i.test(norm)) return "EMPLOYEE";
	if (/shareholder/i.test(norm)) return "SHAREHOLDER";

	return null;
}

/**
 * Extracts subscription details from the HTML of an IPO detail page.
 */
function extractSubscriptionFromHtml(
	html: string,
): ScrapedSubscriptionBreakup[] {
	const $ = cheerio.load(html);
	const items: ScrapedSubscriptionBreakup[] = [];

	const subSec = $("#sec-subscription, #ipo-subscription");
	if (subSec.length === 0) return items;

	// 1. Subscription Details (No. of Shares) -> BY_SHARE
	const shareSection = subSec.find(
		'.subscription-details-no-of-shares, .sp-sub-section:has(table:has(th:contains("Offered"))):not(.subscription-demand-in-rs-crore)',
	);
	const shareTable = shareSection.find("table").first();
	if (shareTable.length > 0) {
		shareTable
			.find("tr")
			.slice(1)
			.each((_, tr) => {
				const cells = $(tr).find("td, th");
				if (cells.length < 4) return;
				const rawCat = $(cells[0]).text().replace(/\s+/g, " ").trim();
				const categoryCode = mapCategoryCode(rawCat);
				if (!categoryCode) return;

				const rawOffered = $(cells[1])
					.text()
					.replace(/,/g, "")
					.replace(/[^0-9.]/g, "")
					.trim();
				const rawApplied = $(cells[2])
					.text()
					.replace(/,/g, "")
					.replace(/[^0-9.]/g, "")
					.trim();
				const rawTimes = $(cells[3])
					.text()
					.replace(/,/g, "")
					.replace(/[^0-9.]/g, "")
					.trim();

				items.push({
					subscriptionType: "BY_SHARE",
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
	const appTable = appSection.find("table").first();
	if (appTable.length > 0) {
		appTable
			.find("tr")
			.slice(1)
			.each((_, tr) => {
				const cells = $(tr).find("td, th");
				if (cells.length < 4) return;
				const rawCat = $(cells[0]).text().replace(/\s+/g, " ").trim();
				const categoryCode = mapCategoryCode(rawCat);
				if (!categoryCode) return;

				const rawReserved = $(cells[1])
					.text()
					.replace(/,/g, "")
					.replace(/[^0-9.]/g, "")
					.trim();
				const rawApplied = $(cells[2])
					.text()
					.replace(/,/g, "")
					.replace(/[^0-9.]/g, "")
					.trim();
				const rawTimes = $(cells[3])
					.text()
					.replace(/,/g, "")
					.replace(/[^0-9.]/g, "")
					.trim();

				items.push({
					subscriptionType: "BY_APPLICATION",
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
// Main Execution Function
// ============================================================================
async function run() {
	console.log(
		"================================================================================",
	);
	console.log(
		"                   IPO DATA FETCHER SCRIPT (AUTOMATED ALL PAGES)                ",
	);
	console.log(
		"================================================================================",
	);

	// Parse CLI flags:
	// e.g. npm run fetch:all-ipos
	// e.g. npm run fetch:all-ipos -- --page=2
	// e.g. npm run fetch:all-ipos -- --start-page=3
	// e.g. npm run fetch:all-ipos -- --max-pages=5
	// e.g. npm run fetch:all-ipos -- --force
	const args = process.argv.slice(2);
	const pageArg = args.find(
		(a) => a.startsWith("--page=") || a.startsWith("-p="),
	);
	const cliPage = pageArg ? parseInt(pageArg.split("=")[1] || "", 10) : null;
	const startPageArg = args.find(
		(a) => a.startsWith("--start-page=") || a.startsWith("-sp="),
	);
	const cliStartPage = startPageArg
		? parseInt(startPageArg.split("=")[1] || "", 10)
		: null;
	const maxPagesArg = args.find(
		(a) => a.startsWith("--max-pages=") || a.startsWith("-m="),
	);
	const cliMaxPages = maxPagesArg
		? parseInt(maxPagesArg.split("=")[1] || "", 10)
		: null;
	const forceVersion =
		args.includes("--force") || args.includes("--skip-version-check");

	console.log(`Target Site URL: ${SITE_URL}`);
	console.log(`Page Size:       ${PAGE_SIZE}`);

	// 1. Connect to Database
	console.log("\n[1/4] Connecting to PostgreSQL Database...");
	await connectDatabase();

	// 2. Resolve Lookup IDs
	console.log(
		"[2/4] Resolving lookup codes for IPO types, statuses, and subscriptions...",
	);
	const lookups = await Lookup.findAll({
		include: [{ model: LookupDetail, as: "details" }],
	});

	const ipoTypeLookup = lookups.find((l) => l.code === "IPO_TYPE");
	const ipoStatusLookup = lookups.find((l) => l.code === "IPO_STATUS");
	const subTypeLookup = lookups.find((l) => l.code === "SUBSCRIPTION_TYPE");
	const subCatLookup = lookups.find((l) => l.code === "SUBSCRIPTION_CATEGORY");

	const mainBoardDetail = ipoTypeLookup?.details?.find(
		(d) => d.code === "MAIN_BOARD",
	);
	const smeDetail = ipoTypeLookup?.details?.find((d) => d.code === "SME");

	const MAIN_BOARD_ID = mainBoardDetail ? mainBoardDetail.id : 3;
	const SME_ID = smeDetail ? smeDetail.id : 4;

	const statusMap: Record<string, number> = {};
	if (ipoStatusLookup?.details) {
		for (const d of ipoStatusLookup.details) {
			statusMap[d.code] = d.id;
		}
	}

	const byShareDetail = subTypeLookup?.details?.find(
		(d) => d.code === "BY_SHARE",
	);
	const byAppDetail = subTypeLookup?.details?.find(
		(d) => d.code === "BY_APPLICATION",
	);
	const BY_SHARE_ID = byShareDetail ? byShareDetail.id : 10;
	const BY_APPLICATION_ID = byAppDetail ? byAppDetail.id : 11;

	const subCatMap: Record<string, number> = {};
	if (subCatLookup?.details) {
		for (const d of subCatLookup.details) {
			subCatMap[d.code] = d.id;
		}
	}

	const tempDir = os.tmpdir();
	const cookieFile = path.join(tempDir, `fetch_all_cookie_${Date.now()}.txt`);

	try {
		const baseUrl = SITE_URL.replace(/\/+$/, "");
		console.log(`\n[3/4] Connecting to portal at ${baseUrl}...`);

		const { statusCode, body: homeHtml } = curlGetWithStatus(baseUrl, cookieFile);
		if (statusCode === 0 || statusCode >= 400) {
			console.warn(
				`[Portal HTTP] Received HTTP ${statusCode} from ${baseUrl} (${homeHtml.length} bytes)`,
			);
		}
		const releaseInfo = assertSupportedSiteVersion(homeHtml, console.log, {
			force: forceVersion,
		});

		let match = homeHtml.match(/url:\s*"([^"]+)"/);
		if (!match || !match[1]) {
			throw new Error(
				"Could not discover signed AJAX data URL from IPO Premium home page.",
			);
		}

		let signedUrl = match[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
		console.log(`✓ Discovered signed data URL: ${signedUrl}`);

		// Columns structure required by DataTables backend
		const columns = PORTAL_FEED_COLUMNS;

		// Helper to fetch feed data for a specific page offset
		function fetchFeedPage(targetPage: number): {
			data: any[];
			recordsTotal: number;
		} {
			const start = (targetPage - 1) * PAGE_SIZE;
			const params = new URLSearchParams({
				draw: String(targetPage),
				start: String(start),
				length: String(PAGE_SIZE),
				"search[value]": "",
				"search[regex]": "false",
				all: "true",
				eq: "false",
				sme: "false",
				all_ipos: "true",
				upcoming_ipos: "false",
				open_ipos: "false",
				closed_ipos: "false",
			});

			columns.forEach((col, idx) => {
				params.append(`columns[${idx}][data]`, col.data);
				params.append(`columns[${idx}][name]`, "");
				params.append(`columns[${idx}][searchable]`, col.searchable);
				params.append(`columns[${idx}][orderable]`, col.orderable);
				params.append(`columns[${idx}][search][value]`, "");
				params.append(`columns[${idx}][search][regex]`, "false");
			});

			try {
				const fullUrl = `${signedUrl}&${params.toString()}`;
				const jsonText = curlGet(fullUrl, cookieFile, `${baseUrl}/`);
				const parsed = JSON.parse(jsonText);
				return {
					data: parsed.data || [],
					recordsTotal: parsed.recordsTotal || 0,
				};
			} catch {
				// If signature expired during a long continuous run, refresh it
				console.log(
					`\nNotice: Re-refreshing portal signature for page ${targetPage}...`,
				);
				const freshHome = curlGet(baseUrl, cookieFile);
				const m = freshHome.match(/url:\s*"([^"]+)"/);
				if (m && m[1]) {
					signedUrl = m[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
					const fullUrl = `${signedUrl}&${params.toString()}`;
					const jsonText = curlGet(fullUrl, cookieFile, `${baseUrl}/`);
					const parsed = JSON.parse(jsonText);
					return {
						data: parsed.data || [],
						recordsTotal: parsed.recordsTotal || 0,
					};
				}
				return { data: [], recordsTotal: 0 };
			}
		}

		// Initial call to determine total catalog items and pages
		const initialFeed = fetchFeedPage(1);
		const totalRecords = initialFeed.recordsTotal || 0;
		const totalPages = Math.ceil(totalRecords / PAGE_SIZE) || 1;

		// Determine target page range
		let startPage = 1;
		let endPage = totalPages;

		if (cliPage) {
			startPage = cliPage;
			endPage = cliPage;
		} else if (cliStartPage) {
			startPage = cliStartPage;
			if (cliMaxPages) {
				endPage = Math.min(totalPages, startPage + cliMaxPages - 1);
			}
		} else if (cliMaxPages) {
			endPage = Math.min(totalPages, cliMaxPages);
		}

		console.log(
			`✓ Portal Catalog: Total ${totalRecords} IPOs across ${totalPages} pages.`,
		);
		console.log(
			`✓ Execution Plan: Processing Page ${startPage} to Page ${endPage} (${endPage - startPage + 1} pages total) automatically in one continuous go.\n`,
		);

		const todayStr = new Intl.DateTimeFormat("en-CA", {
			timeZone: "Asia/Kolkata",
		}).format(new Date());

		let grandTotalProcessed = 0;
		let grandTotalInserted = 0;
		let grandTotalUpdated = 0;
		let grandTotalSubsStored = 0;

		console.log(
			"[4/4] Starting automated page-by-page fetching and processing...\n",
		);

		// ========================================================================
		// Outer Loop: Iterates through each page from startPage to endPage
		// ========================================================================
		for (let currentPage = startPage; currentPage <= endPage; currentPage++) {
			console.log(
				"================================================================================",
			);
			console.log(
				`>>> [PAGE ${currentPage}/${endPage}] Fetching feed items for Page ${currentPage}...`,
			);
			console.log(
				"================================================================================",
			);

			const feed =
				currentPage === 1 && initialFeed.data.length > 0
					? initialFeed
					: fetchFeedPage(currentPage);

			const siteItems = feed.data || [];
			console.log(
				`✓ Loaded ${siteItems.length} items on Page ${currentPage}.\n`,
			);

			if (siteItems.length === 0) {
				console.log(
					`No items found on Page ${currentPage}. Proceeding to next page.`,
				);
				continue;
			}

			let pageInserted = 0;
			let pageUpdated = 0;
			let pageSubs = 0;

			// ======================================================================
			// Inner Loop: Processes all IPO items on the current page
			// ======================================================================
			for (let i = 0; i < siteItems.length; i++) {
				grandTotalProcessed++;
				const item = siteItems[i];
				const indexStr = `[P${currentPage}:${i + 1}/${siteItems.length}] (#${grandTotalProcessed}/${totalRecords})`;
				const detailUrl = `${baseUrl}/view/ipo/${item.id}/${item.slug}`;

				process.stdout.write(`${indexStr} Processing "${item.slug}"... `);

				try {
					// 1. Fetch detail HTML (with automatic 429 rate-limit retry & 404 fallback)
					const detailHtml = await safeFetchHtmlWithRetry(
						detailUrl,
						cookieFile,
						`${baseUrl}/`,
					);

					// Polite delay (>1s) to let live rates settle and respect 30 req/min rate limit
					await new Promise((resolve) => setTimeout(resolve, 2100));

					const $ = detailHtml ? cheerio.load(detailHtml) : null;

					// 2. Company Name
					let rawName = $
						? $(".ip-hero__name").text().trim() || $("h1").text().trim()
						: "";
					if (!rawName) {
						rawName = item.name
							? cheerio.load(item.name).text().trim()
							: item.slug;
					}
					const companyName = cleanIpoName(rawName);

					// 3. IPO Type (Mainboard or SME)
					let ipoType: "MAIN_BOARD" | "SME" = "MAIN_BOARD";
					const metaText = $ ? $(".ip-hero__meta").text().toLowerCase() : "";
					if (
						metaText.includes("sme") ||
						(item.type || "").toUpperCase() === "SME"
					) {
						ipoType = "SME";
					}

					// 4. Symbol
					let symbol: string | null = null;
					if ($) {
						$("tr").each((_, tr) => {
							const rowText = $(tr).text().replace(/\s+/g, " ").trim();
							const symMatch = rowText.match(
								/(?:Symbol|Script Code|NSE Code|BSE Code)\s*[:]?\s*([A-Za-z0-9]+)/i,
							);
							if (symMatch && symMatch[1] && !symbol) {
								symbol = symMatch[1].toUpperCase();
							}
						});
					}
					if (!symbol && item.script_code) {
						symbol = item.script_code;
					}
					symbol = sanitizeSymbol(symbol);

					// 5. Min & Max Price (strictly from Price Band card, NEVER from Unlisted Price card)
					let minPrice = Number(item.min_price) || 0;
					let maxPrice = Number(item.max_price) || minPrice;
					let priceBandIssueSubText = "";
					if ($) {
						$(".ip-stat").each((_, el) => {
							const label = $(el)
								.find(".ip-stat__label")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							if (
								/price\s*band|issue\s*price/i.test(label) &&
								!/unlisted|current/i.test(label)
							) {
								const valText = $(el)
									.find(".ip-stat__value")
									.text()
									.replace(/\s+/g, " ")
									.trim();
								priceBandIssueSubText = $(el)
									.find(".ip-stat__sub")
									.text()
									.replace(/\s+/g, " ")
									.trim();
								const priceMatch = valText.match(
									/₹?\s*([\d,]+(?:\.\d+)?)(?:\s*[–\-to]+\s*₹?\s*([\d,]+(?:\.\d+)?))?/i,
								);
								if (priceMatch && priceMatch[1]) {
									const parsedMin = Number(priceMatch[1].replace(/,/g, ""));
									const parsedMax = priceMatch[2]
										? Number(priceMatch[2].replace(/,/g, ""))
										: parsedMin;
									if (parsedMin > 0 || parsedMax > 0) {
										minPrice = parsedMin;
										maxPrice = parsedMax;
									}
								}
							}
						});
					}

					// 6. Lot Size (strictly from Lot Size card)
					let lotSize = Number(item.lot_size) || 1;
					if ($) {
						$(".ip-stat").each((_, el) => {
							const label = $(el)
								.find(".ip-stat__label")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							if (/lot\s*size/i.test(label)) {
								const valText = $(el)
									.find(".ip-stat__value")
									.text()
									.replace(/\s+/g, " ")
									.trim();
								const lotMatch = valText.match(/(\d[\d,]*)\s*shares/i);
								if (lotMatch && lotMatch[1]) {
									lotSize = Number(lotMatch[1].replace(/,/g, ""));
								}
							}
						});
					}

					// 7. Issue Size (in crores) - prefer positive figure from Price Band sub or Total Issue Size table
					let issueSize: number | null = null;
					if (priceBandIssueSubText) {
						const subIssueMatch = priceBandIssueSubText.match(
							/₹?\s*([\d,.]+)\s*(?:cr|crore)/i,
						);
						if (subIssueMatch && subIssueMatch[1]) {
							const val = Number(subIssueMatch[1].replace(/,/g, ""));
							if (val > 0) issueSize = val;
						}
					}
					if (issueSize === null && $) {
						const totalIssueText = $('tr:contains("Total Issue Size")')
							.text()
							.replace(/\s+/g, " ")
							.trim();
						const tableIssueMatch = totalIssueText.match(
							/(?:₹|upto|to)?\s*([\d,.]+)\s*(?:cr|crore)/i,
						);
						if (tableIssueMatch && tableIssueMatch[1]) {
							const val = Number(tableIssueMatch[1].replace(/,/g, ""));
							if (val > 0) issueSize = val;
						}
					}
					if (issueSize === null && item.issue_size) {
						const fallbackMatch = item.issue_size.match(/([\d,.]+)/);
						if (fallbackMatch && fallbackMatch[1]) {
							const val = Number(fallbackMatch[1].replace(/,/g, ""));
							if (val > 0) issueSize = val;
						}
					}

					// 8. Extract Listing Date Label below IPO name (to determine exact historical year)
					let listingLabelText: string | null = null;
					if ($) {
						// Check .ip-chip or chips inside hero
						$(".ip-hero .ip-chip, .ip-hero__meta span").each((_, el) => {
							const text = $(el).text().replace(/\s+/g, " ").trim();
							if (/listed\s+on/i.test(text) && !listingLabelText) {
								listingLabelText = text;
							}
						});

						// Check hero meta text
						if (!listingLabelText) {
							const heroMeta = $(".ip-hero__meta")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							const matchMeta = heroMeta.match(/listed\s+on\s+[^·\n\r<]+/i);
							if (matchMeta && matchMeta[0]) {
								listingLabelText = matchMeta[0];
							}
						}

						// Check meta description tags
						if (!listingLabelText) {
							const metaDesc =
								$(
									'meta[name="description"], meta[property="og:description"]',
								).attr("content") || "";
							const matchDesc = metaDesc.match(/listed\s+on\s+[^.]+/i);
							if (matchDesc && matchDesc[0]) {
								listingLabelText = matchDesc[0];
							}
						}
					}

					const parsedListedLabel = listingLabelText
						? parseListedOnLabel(listingLabelText)
						: null;

					// 9. Extract Timeline Month & Day
					let openMD: MonthDay | null = null;
					let closeMD: MonthDay | null = null;
					let allotmentMD: MonthDay | null = null;
					let listingMD: MonthDay | null = null;

					if ($) {
						$(".ip-timeline__step").each((_, el) => {
							const label = $(el)
								.find(".ip-timeline__label")
								.text()
								.trim()
								.toLowerCase();
							const dateText = $(el).find(".ip-timeline__date").text().trim();
							if (label.includes("open")) openMD = parseMonthDay(dateText);
							else if (label.includes("close"))
								closeMD = parseMonthDay(dateText);
							else if (label.includes("allotment"))
								allotmentMD = parseMonthDay(dateText);
							else if (label.includes("listing"))
								listingMD = parseMonthDay(dateText);
						});
					}

					// Fallbacks from feed item dates if timeline was empty
					if (!openMD && item.open) openMD = parseMonthDay(item.open);
					if (!closeMD && item.close) closeMD = parseMonthDay(item.close);
					if (!allotmentMD && item.allotment_date)
						allotmentMD = parseMonthDay(item.allotment_date);
					if (!listingMD && item.listing_date)
						listingMD = parseMonthDay(item.listing_date);

					// 10. Listing Price & Gain
					let listingPrice: number | null = null;
					let listingPercentage: number | null = null;
					if ($) {
						$(".ip-stat").each((_, el) => {
							const label = $(el)
								.find(".ip-stat__label")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							if (/listing\s*gain/i.test(label)) {
								const valText = $(el)
									.find(".ip-stat__value")
									.text()
									.replace(/\s+/g, " ")
									.trim();
								const subText = $(el)
									.find(".ip-stat__sub")
									.text()
									.replace(/\s+/g, " ")
									.trim();
								const priceM = subText.match(/listed\s*at\s*₹?\s*([\d,.]+)/i);
								if (priceM && priceM[1]) {
									listingPrice = Number(priceM[1].replace(/,/g, ""));
								}
								const pctM = subText.match(/([+-]?\s*[\d,.]+)%/);
								if (pctM && pctM[1]) {
									listingPercentage = Number(pctM[1].replace(/\s+/g, ""));
								}
								if (listingPrice === null && maxPrice > 0) {
									const diffM = valText.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
									if (diffM && diffM[2]) {
										const sign = diffM[1] === "-" ? -1 : 1;
										listingPrice = Number(
											(
												maxPrice +
												sign * Number(diffM[2].replace(/,/g, ""))
											).toFixed(2),
										);
									}
								}
							}
						});
					}

					if (
						listingPrice === null &&
						item.listing_price &&
						Number(item.listing_price) > 0
					) {
						listingPrice = Number(item.listing_price);
					}
					if (
						listingPrice !== null &&
						listingPercentage === null &&
						maxPrice > 0
					) {
						listingPercentage = Number(
							(((listingPrice - maxPrice) / maxPrice) * 100).toFixed(2),
						);
					}

					// 11. Resolve Status
					let status: "UPCOMING" | "OPEN" | "CLOSED" | "ALLOTTED" | "LISTED" =
						"UPCOMING";
					const rawStatus = (item.current_status || "").toLowerCase();
					const heroStatusText = $
						? $(".ip-hero .ip-status").text().trim().toLowerCase()
						: "";
					const isOpenListed = (item.open || "")
						.toLowerCase()
						.includes("listed");

					if (
						listingPrice !== null ||
						isOpenListed ||
						parsedListedLabel !== null ||
						rawStatus === "listed" ||
						heroStatusText.includes("listed")
					) {
						status = "LISTED";
					} else if (
						rawStatus === "allotted" ||
						heroStatusText.includes("allot")
					) {
						status = "ALLOTTED";
					} else if (
						rawStatus === "closed" ||
						heroStatusText.includes("closed")
					) {
						status = "CLOSED";
					} else if (rawStatus === "open" || heroStatusText.includes("open")) {
						status = "OPEN";
					} else {
						status = "UPCOMING";
					}

					// 12. Resolve Dates with Year (handling year boundary crossing)
					let openDate: string;
					let closeDate: string;
					let allotmentDate: string | null = null;
					let listingDate: string | null = null;
					let identifiedYear: number | null = null;

					if (status === "LISTED" && parsedListedLabel) {
						// Historical / Listed IPO with anchor year from "Listed on ..." label
						const resolved = resolveIpoDatesWithYear(parsedListedLabel, {
							listingMD,
							allotmentMD,
							closeMD,
							openMD,
						});
						openDate = resolved.openDate;
						closeDate = resolved.closeDate;
						allotmentDate = resolved.allotmentDate;
						listingDate = resolved.listingDate;
						identifiedYear = resolved.listingYear;
					} else {
						// Upcoming / Open IPO or fallback forward resolution
						const resolved = resolveUpcomingIpoDates({
							openMD,
							closeMD,
							allotmentMD,
							listingMD,
						});
						openDate = resolved.openDate;
						closeDate = resolved.closeDate;
						allotmentDate = resolved.allotmentDate;
						listingDate = resolved.listingDate;
						identifiedYear = new Date(openDate).getFullYear();
					}

					// Secondary status check based on resolved dates
					if (status !== "LISTED") {
						if (listingDate && listingDate <= todayStr) {
							status = "LISTED";
						} else if (allotmentDate && allotmentDate <= todayStr) {
							status = "ALLOTTED";
						} else if (closeDate < todayStr) {
							status = "CLOSED";
						} else if (openDate <= todayStr && closeDate >= todayStr) {
							status = "OPEN";
						}
					}

					// 13. Lead Managers
					const leadManagersList: string[] = [];
					if ($) {
						$("#sec-lead-managers .ip-list li a, #sec-lead-managers a").each(
							(_, el) => {
								const lm = $(el).text().trim();
								if (lm && !leadManagersList.includes(lm))
									leadManagersList.push(lm);
							},
						);
					}
					if (
						leadManagersList.length === 0 &&
						Array.isArray(item.lead_managers)
					) {
						for (const lm of item.lead_managers) {
							if (lm?.name) leadManagersList.push(lm.name.trim());
						}
					}
					const leadManagers =
						leadManagersList.length > 0 ? leadManagersList.join(", ") : null;

					// 14. Registrar & Registrar URL
					let registrar: string | null = null;
					let registrarUrl: string | null = null;
					if ($) {
						const regEl = $(
							"#sec-registrar .ip-contact div:has(i.fa-building) a",
						);
						if (regEl.length > 0) {
							registrar = regEl.text().trim() || null;
						}
						const regUrlEl = $(
							"#sec-registrar .ip-contact div:has(i.fa-globe) a",
						);
						if (regUrlEl.length > 0) {
							registrarUrl = regUrlEl.attr("href") || null;
						}
					}
					if (!registrarUrl && item.allotment_link) {
						registrarUrl = item.allotment_link;
					}

					// 15. GMP Price & Percentage (supports both new "Unlisted Price" and legacy "GMP")
					let gmpPrice = 0;
					let gmpPercentage: number | null = null;
					let gmpCardPresent = false;
					let gmpValueExtracted = false;

					if ($) {
						$(".ip-stat").each((_, el) => {
							const label = $(el)
								.find(".ip-stat__label")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							const valText = $(el)
								.find(".ip-stat__value")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							const subText = $(el)
								.find(".ip-stat__sub")
								.text()
								.replace(/\s+/g, " ")
								.trim();

							if (/unlisted\s*price/i.test(label)) {
								gmpCardPresent = true;
								const valMatch = valText.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
								if (valMatch && valMatch[2]) {
									const sign = valMatch[1] === "-" ? -1 : 1;
									const unlistedPrice =
										sign * Number(valMatch[2].replace(/,/g, ""));

									if (maxPrice > 0) {
										gmpPrice = Number((unlistedPrice - maxPrice).toFixed(2));
										gmpValueExtracted = true;
									} else if (unlistedPrice === 0) {
										gmpPrice = 0;
										gmpValueExtracted = true;
									}

									const subMatch = subText.match(/([+-]?)\s*([\d,.]+)%/);
									if (subMatch && subMatch[2]) {
										const pSign = subMatch[1] === "-" ? -1 : 1;
										gmpPercentage =
											pSign * Number(subMatch[2].replace(/,/g, ""));
									} else if (gmpValueExtracted && maxPrice > 0) {
										gmpPercentage = Number(
											((gmpPrice / maxPrice) * 100).toFixed(2),
										);
									}
								} else {
									gmpPrice = 0;
									gmpPercentage = null;
								}
							} else if (/gmp/i.test(label)) {
								gmpCardPresent = true;
								gmpValueExtracted = true;
								const valMatch = valText.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
								if (valMatch && valMatch[2]) {
									const sign = valMatch[1] === "-" ? -1 : 1;
									gmpPrice = sign * Number(valMatch[2].replace(/,/g, ""));
								}

								const subMatch = subText.match(/([+-]?)\s*([\d,.]+)%/);
								if (subMatch && subMatch[2]) {
									const sign = subMatch[1] === "-" ? -1 : 1;
									gmpPercentage = sign * Number(subMatch[2].replace(/,/g, ""));
								} else if (maxPrice > 0) {
									gmpPercentage = Number(
										((gmpPrice / maxPrice) * 100).toFixed(2),
									);
								}
							}
						});
					}

					// Fallback from item.premium markup ONLY if detail stat card was absent
					if (!gmpCardPresent && item.premium) {
						const $p = cheerio.load(item.premium);
						const pVal = $p("span").text().trim();
						const pSub = $p("small").text().trim();
						const vm = pVal.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
						const sm = pSub.match(/([+-]?)\s*([\d,.]+)%/);

						if (vm && vm[2]) {
							const sign = vm[1] === "-" ? -1 : 1;
							const rawVal = sign * Number(vm[2].replace(/,/g, ""));
							if (releaseInfo.isUnlistedPriceMode) {
								if (maxPrice > 0) {
									gmpPrice = Number((rawVal - maxPrice).toFixed(2));
									gmpValueExtracted = true;
								}
							} else {
								gmpPrice = rawVal;
								gmpValueExtracted = true;
							}
						}

						if (sm && sm[2] && gmpValueExtracted) {
							const sign = sm[1] === "-" ? -1 : 1;
							gmpPercentage = sign * Number(sm[2].replace(/,/g, ""));
						} else if (gmpValueExtracted && maxPrice > 0) {
							gmpPercentage = Number(((gmpPrice / maxPrice) * 100).toFixed(2));
						}
					}

					// 16. Current Market Price (CMP) & Current Percentage
					let currentPrice: number | null = null;
					let currentPercentage: number | null = null;

					// A. From detail page stats
					if ($) {
						$(".ip-stat").each((_, el) => {
							const label = $(el)
								.find(".ip-stat__label")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							if (/cmp|current\s*price|live\s*rate/i.test(label)) {
								const valText = $(el)
									.find(".ip-stat__value")
									.text()
									.replace(/\s+/g, " ")
									.trim();
								const valMatch = valText.match(/₹?\s*([\d,.]+)/);
								if (valMatch && valMatch[1]) {
									currentPrice = Number(valMatch[1].replace(/,/g, ""));
								}
							}
						});

						// B. From quote box in HTML
						if (currentPrice === null) {
							const ltpText = $("#ltp, .ip-quote__ltp")
								.text()
								.replace(/\s+/g, " ")
								.trim();
							const ltpMatch = ltpText.match(/₹?\s*([\d,.]+)/);
							if (ltpMatch && ltpMatch[1]) {
								currentPrice = Number(ltpMatch[1].replace(/,/g, ""));
							}
						}
					}

					// C. From portal live rate endpoint for listed items (now after 1s delay)
					if (
						currentPrice === null &&
						item.id &&
						(status === "LISTED" || item.current_status === "listed")
					) {
						try {
							const detailsUrl = `${baseUrl}/view/ipo/getDetails?ipo_id=${item.id}`;
							const res = safeCurlGet(detailsUrl, cookieFile, detailUrl);
							if (res && res.startsWith("{")) {
								const parsedDetails = JSON.parse(res);
								if (parsedDetails?.ltp && Number(parsedDetails.ltp) > 0) {
									currentPrice = Number(parsedDetails.ltp);
								}
							}
						} catch {}
					}

					// D. From exchange live market quote if listed and symbol exists
					if (
						currentPrice === null &&
						symbol &&
						(status === "LISTED" || (listingDate && listingDate <= todayStr))
					) {
						currentPrice = fetchMarketQuote(symbol);
					}

					// Calculate current_percentage with respect to the offered max price
					if (currentPrice !== null && maxPrice > 0) {
						currentPercentage = Number(
							(((currentPrice - maxPrice) / maxPrice) * 100).toFixed(2),
						);
					}

					// 17. Subscription Details Breakup
					const subscriptionBreakups = detailHtml
						? extractSubscriptionFromHtml(detailHtml)
						: [];

					const ipoTypeId = ipoType === "SME" ? SME_ID : MAIN_BOARD_ID;
					const statusId = statusMap[status] || 5;

					// 18. Database Upsert into ipos table
					const existingWhere: Array<Record<string, unknown>> = [
						{ companyName: { [Op.iLike]: companyName } },
					];
					if (symbol) {
						existingWhere.push({ symbol });
					}

					const existingIpo = await Ipo.findOne({
						where: { [Op.or]: existingWhere },
					});

					const isDeclared = status === "ALLOTTED" || status === "LISTED";
					const declaredAt = isDeclared
						? new Date(allotmentDate || todayStr)
						: null;
					let targetIpoId: number;

					const resolvedGmpPercentage =
						gmpCardPresent || gmpValueExtracted || gmpPrice === 0
							? gmpPercentage
							: (existingIpo?.gmpPercentage ?? null);

					if (existingIpo) {
						await existingIpo.update({
							companyName,
							symbol: symbol || existingIpo.symbol,
							ipoTypeId,
							statusId,
							minPrice: minPrice || existingIpo.minPrice,
							maxPrice: maxPrice || existingIpo.maxPrice,
							lotSize: lotSize || existingIpo.lotSize,
							issueSize: issueSize !== null ? issueSize : existingIpo.issueSize,
							openDate,
							closeDate,
							allotmentDate: allotmentDate || existingIpo.allotmentDate,
							listingDate: listingDate || existingIpo.listingDate,
							leadManagers: leadManagers || existingIpo.leadManagers,
							registrar: registrar || existingIpo.registrar,
							registrarUrl: registrarUrl || existingIpo.registrarUrl,
							gmpPrice,
							gmpPercentage: resolvedGmpPercentage,
							listingPrice:
								listingPrice !== null ? listingPrice : existingIpo.listingPrice,
							listingPercentage:
								listingPercentage !== null
									? listingPercentage
									: existingIpo.listingPercentage,
							currentPrice:
								currentPrice !== null ? currentPrice : existingIpo.currentPrice,
							currentPercentage:
								currentPercentage !== null
									? currentPercentage
									: existingIpo.currentPercentage,
							currentPriceFetchedAt:
								currentPrice !== null
									? new Date()
									: existingIpo.currentPriceFetchedAt,
							isAllotmentDeclared:
								isDeclared || existingIpo.isAllotmentDeclared,
							allotmentDeclaredAt:
								declaredAt || existingIpo.allotmentDeclaredAt,
						});
						targetIpoId = existingIpo.id;
						pageUpdated++;
						grandTotalUpdated++;
						process.stdout.write(
							`✓ UPDATED [ID: ${targetIpoId}] (Status: ${status}, Price: ₹${minPrice}-${maxPrice}, GMP: ₹${gmpPrice}${gmpPercentage !== null ? ` (${gmpPercentage}%)` : ""}, Year: ${identifiedYear}${currentPrice ? `, CMP: ₹${currentPrice} (${currentPercentage}%)` : ""})`,
						);
					} else {
						const newIpo = await Ipo.create({
							companyName,
							symbol,
							ipoTypeId,
							statusId,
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
							gmpPrice,
							gmpPercentage,
							listingPrice,
							listingPercentage,
							currentPrice,
							currentPercentage,
							currentPriceFetchedAt: currentPrice !== null ? new Date() : null,
							isAllotmentDeclared: isDeclared,
							allotmentDeclaredAt: declaredAt,
						});
						targetIpoId = newIpo.id;
						pageInserted++;
						grandTotalInserted++;
						process.stdout.write(
							`✓ INSERTED [ID: ${targetIpoId}] (Status: ${status}, Price: ₹${minPrice}-${maxPrice}, GMP: ₹${gmpPrice}${gmpPercentage !== null ? ` (${gmpPercentage}%)` : ""}, Year: ${identifiedYear}${currentPrice ? `, CMP: ₹${currentPrice} (${currentPercentage}%)` : ""})`,
						);
					}

					// 19. Store subscription details in ipo_subscription_details table
					if (targetIpoId && subscriptionBreakups.length > 0) {
						let subCount = 0;
						for (const sub of subscriptionBreakups) {
							const typeId =
								sub.subscriptionType === "BY_APPLICATION"
									? BY_APPLICATION_ID
									: BY_SHARE_ID;
							const categoryId = subCatMap[sub.categoryCode];
							if (!categoryId) continue;

							const existingSub = await IpoSubscriptionDetail.findOne({
								where: {
									ipoId: targetIpoId,
									subscriptionTypeId: typeId,
									categoryId,
								},
							});

							if (existingSub) {
								await existingSub.update({
									offeredUnits: sub.offeredUnits,
									appliedUnits: sub.appliedUnits,
									subscriptionTimes: sub.subscriptionTimes,
								});
							} else {
								await IpoSubscriptionDetail.create({
									ipoId: targetIpoId,
									subscriptionTypeId: typeId,
									categoryId,
									offeredUnits: sub.offeredUnits,
									appliedUnits: sub.appliedUnits,
									subscriptionTimes: sub.subscriptionTimes,
								});
							}
							subCount++;
						}
						if (subCount > 0) {
							pageSubs += subCount;
							grandTotalSubsStored += subCount;
							process.stdout.write(` [Subs: ${subCount}]`);
						}
					}

					console.log("");
				} catch (err: any) {
					// Gracefully continue without breaking the pipeline
					console.log(
						`! Notice: Handled error for ${item.slug}: ${err.message}`,
					);
				}
			}

			console.log(
				`\n--- Completed Page ${currentPage}/${endPage}: Inserted ${pageInserted}, Updated ${pageUpdated}, Subs ${pageSubs} ---\n`,
			);
		}

		console.log(
			"\n================================================================================",
		);
		console.log("🎉 ALL PAGES PROCESSED SUCCESSFULLY IN ONE GO!");
		console.log(
			`  • Pages Processed:            ${endPage - startPage + 1} (Page ${startPage} to ${endPage})`,
		);
		console.log(`  • Total IPOs in portal feed:  ${totalRecords}`);
		console.log(`  • Total Processed this run:   ${grandTotalProcessed}`);
		console.log(`  • Newly Inserted into DB:     ${grandTotalInserted}`);
		console.log(`  • Updated in DB:              ${grandTotalUpdated}`);
		console.log(`  • Subscription Rows Upserted: ${grandTotalSubsStored}`);
		console.log(
			"================================================================================",
		);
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
	console.error("\nFatal script error:", err);
	process.exit(1);
});
