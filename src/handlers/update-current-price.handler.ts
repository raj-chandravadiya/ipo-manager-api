import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as cheerio from "cheerio";
import { Op } from "sequelize";
import {
	assertSupportedSiteVersion,
	curlExecSimple,
	curlGet,
	PortalVersionMismatchError,
	searchPortalForIpos,
} from "../common/utils/portal-scraper.util.js";
import { Configuration } from "../modules/configurations/configuration.model.js";
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";
import type { TaskContext } from "./types.js";

// ============================================================================
// 1. Unified Interface for Scraped Current Market Price (CMP) Data
// ============================================================================
export interface ScrapedCurrentPriceData {
	dbIpoId: number;
	companyName: string;
	symbol: string | null;
	currentPrice: number | null;
	currentPercentage: number | null;
	source?: string;
	found: boolean;
}

export interface TargetIpo {
	id: number;
	companyName: string;
	symbol: string | null;
	listingPrice?: number | null;
	maxPrice?: number;
}

interface SiteIpoItem {
	id: number;
	name: string;
	slug: string;
	script_code?: string;
	current_status?: string;
	listing_price?: number | null;
	price?: string;
	max_price?: number;
}

// ============================================================================
// Helper Utilities for Matching, Searching & curl
// ============================================================================
function normalizeForMatch(str: string): string {
	return str
		.toLowerCase()
		.replace(/\s*\((sme|mainboard|nse sme|bse sme|nse|bse)\)/gi, "")
		.replace(/\s*ipo$/i, "")
		.replace(/[^a-z0-9]/g, " ")
		.replace(/\s+(ltd|limited|pvt|private|india)\b/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function getSearchQuery(name: string): string {
	const cleaned = name
		.replace(/\s*\((sme|mainboard|nse sme|bse sme|nse|bse)\)/gi, "")
		.replace(/\s*ipo$/i, "")
		.replace(/\s+(ltd|limited|pvt|private|india)\b/gi, "")
		.replace(/[^a-zA-Z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();

	const words = cleaned.split(" ").filter(Boolean);
	if (words.length <= 2) return cleaned;
	return `${words[0]} ${words[1]}`;
}

function findMatchInList(
	target: TargetIpo,
	items: SiteIpoItem[],
): SiteIpoItem | undefined {
	const normDbName = normalizeForMatch(target.companyName);
	const dbSymbol = (target.symbol || "").toUpperCase().trim();

	return items.find((item) => {
		// 1. Match by symbol
		if (
			dbSymbol &&
			!dbSymbol.startsWith("BAKI_") &&
			!dbSymbol.startsWith("AI_")
		) {
			const itemSymbol = (item.script_code || "").toUpperCase().trim();
			if (itemSymbol && itemSymbol === dbSymbol) return true;
		}

		// 2. Match by normalized name
		const rawItemName = item.name ? cheerio.load(item.name).text() : item.slug;
		const normItemName = normalizeForMatch(rawItemName);

		if (normDbName === normItemName) return true;
		if (normDbName.length >= 5 && normItemName.includes(normDbName))
			return true;
		if (normItemName.length >= 5 && normDbName.includes(normItemName))
			return true;

		// 3. Match by slug
		const slugClean = normalizeForMatch(item.slug);
		if (slugClean.includes(normDbName) || normDbName.includes(slugClean))
			return true;

		return false;
	});
}

/**
 * Fetches the live market quote for a stock symbol from NSE or BSE via market quote feed.
 */
function fetchMarketQuote(
	symbol: string,
): { price: number; changePercentage: number | null } | null {
	const parts = symbol.replace(/^(?:BAKI_|AI_)/i, "").split("_");
	const firstPart = parts[0] || "";
	const cleanSymbol = firstPart.trim().toUpperCase();
	if (!cleanSymbol) return null;

	for (const suffix of [".NS", ".BO"]) {
		try {
			const url = `https://query1.finance.yahoo.com/v8/finance/chart/${cleanSymbol}${suffix}?interval=1d`;
			const res = curlExecSimple(url, [], 7000);
			const data = JSON.parse(res);
			const meta = data.chart?.result?.[0]?.meta;
			if (meta?.regularMarketPrice && Number(meta.regularMarketPrice) > 0) {
				const price = Number(meta.regularMarketPrice);
				const prev = meta.chartPreviousClose || meta.previousClose;
				let changePercentage: number | null = null;
				if (prev && Number(prev) > 0) {
					changePercentage = Number(
						(((price - Number(prev)) / Number(prev)) * 100).toFixed(2),
					);
				}
				return { price, changePercentage };
			}
		} catch {
			// try next suffix
		}
	}

	return null;
}

// ============================================================================
// 2. Provider Function: Current Market Price from IPO Details Site
// ============================================================================
export async function fetchCurrentPriceFromIpoPremium(
	siteUrl = "https://www.ipopremium.in",
	targetIpos: TargetIpo[],
	sessionCookie?: string,
	log: (msg: string) => void = console.log,
	options?: { forceVersion?: boolean },
): Promise<ScrapedCurrentPriceData[]> {
	const tempDir = os.tmpdir();
	const cookieFile = path.join(tempDir, `cmp_cookie_${Date.now()}.txt`);

	try {
		const baseUrl = siteUrl.replace(/\/+$/, "");
		log(`[CurrentPrice Provider] Connecting to provider portal ${baseUrl}...`);

		let signedUrl = "";
		let siteItems: SiteIpoItem[] = [];

		try {
			const homeHtml = curlGet(`${baseUrl}/`, cookieFile);
			assertSupportedSiteVersion(homeHtml, log, {
				force: options?.forceVersion,
			});
			const match = homeHtml.match(/url:\s*"([^"]+)"/);
			if (match && match[1]) {
				signedUrl = match[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
				const jsonText = curlGet(
					`${signedUrl}&start=0&length=100&all=true&all_ipos=true`,
					cookieFile,
					`${baseUrl}/`,
				);
				const parsed = JSON.parse(jsonText);
				siteItems = parsed.data || [];
				log(
					`[CurrentPrice Provider] Loaded ${siteItems.length} items from portal feed.`,
				);
			}
		} catch (e) {
			if (e instanceof PortalVersionMismatchError) {
				throw e;
			}
			log(`[CurrentPrice Provider] Portal feed discovery notice: ${e}`);
		}

		const results: ScrapedCurrentPriceData[] = [];

		for (const target of targetIpos) {
			let matched = findMatchInList(target, siteItems);

			// Search portal if not found in first page and signedUrl available
			if (!matched && signedUrl) {
				const query = getSearchQuery(target.companyName);
				const searchResults = searchPortalForIpos<SiteIpoItem>(
					signedUrl,
					cookieFile,
					baseUrl,
					query,
				);
				matched = findMatchInList(target, searchResults);

				if (!matched && query.includes(" ")) {
					const fallbackQuery = query.split(" ")[0] || "";
					if (fallbackQuery) {
						const fallbackResults = searchPortalForIpos<SiteIpoItem>(
							signedUrl,
							cookieFile,
							baseUrl,
							fallbackQuery,
						);
						matched = findMatchInList(target, fallbackResults);
					}
				}
			}

			let currentPrice: number | null = null;
			let currentPercentage: number | null = null;
			let found = false;
			let source = "NONE";

			// 1. Try portal internal live rate if session cookie is available
			if (matched?.id && sessionCookie) {
				try {
					const detailsUrl = `${baseUrl}/view/ipo/getDetails?ipo_id=${matched.id}`;
					const res = curlExecSimple(
						detailsUrl,
						["-b", sessionCookie, "-H", "X-Requested-With: XMLHttpRequest"],
						7000,
					);
					const parsed = JSON.parse(res);
					if (parsed?.ltp && Number(parsed.ltp) > 0) {
						currentPrice = Number(parsed.ltp);
						if (parsed.p_change !== undefined && parsed.p_change !== null) {
							currentPercentage = Number(
								String(parsed.p_change).replace(/[+%\s]/g, ""),
							);
						}
						found = true;
						source = "IPO_PREMIUM_LIVE_RATE";
					}
				} catch {
					// ignore
				}
			}

			// 2. Fetch live market quote using matched.script_code or target.symbol
			if (!found) {
				const candidateSymbols: string[] = [];
				if (matched?.script_code) candidateSymbols.push(matched.script_code);
				if (target.symbol) candidateSymbols.push(target.symbol);

				for (const sym of candidateSymbols) {
					const quote = fetchMarketQuote(sym);
					if (quote) {
						currentPrice = quote.price;
						currentPercentage = quote.changePercentage;
						found = true;
						source = "MARKET_EXCHANGE_FEED";
						break;
					}
				}
			}

			if (found && currentPrice !== null) {
				log(
					`[CurrentPrice Provider] ✓ [${target.id}] "${target.companyName}": CMP = ₹${currentPrice}, Change = ${currentPercentage !== null ? `${currentPercentage}%` : "0%"} (${source})`,
				);
			} else {
				log(
					`[CurrentPrice Provider] - [${target.id}] "${target.companyName}": CMP not available at this hour.`,
				);
			}

			results.push({
				dbIpoId: target.id,
				companyName: target.companyName,
				symbol: target.symbol,
				currentPrice,
				currentPercentage,
				source,
				found,
			});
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
// 3. Database Persistence Function
// ============================================================================
export async function saveCurrentPriceToDb(
	priceData: ScrapedCurrentPriceData[],
	log: (msg: string) => void = console.log,
): Promise<{
	updatedCount: number;
	skippedCount: number;
	iposUpdated: number;
}> {
	let updatedCount = 0;
	let skippedCount = 0;

	for (const item of priceData) {
		if (!item.found || item.currentPrice === null || item.currentPrice <= 0) {
			skippedCount++;
			continue;
		}

		const ipo = await Ipo.findByPk(item.dbIpoId);
		if (!ipo) {
			skippedCount++;
			continue;
		}

		await ipo.update({
			currentPrice: item.currentPrice,
			currentPercentage:
				item.currentPercentage !== null
					? item.currentPercentage
					: ipo.currentPercentage,
		});

		updatedCount++;
		log(
			`[SaveCurrentPrice] ✓ Updated DB IPO [${ipo.id}] "${ipo.companyName}": current_price = ₹${item.currentPrice}, current_percentage = ${item.currentPercentage}%`,
		);
	}

	return { updatedCount, skippedCount, iposUpdated: updatedCount };
}

// ============================================================================
// 4. Main Scheduler Handler: updateCurrentPrice
// Runs every day every 2 hours (cron: 0 */2 * * *)
// ============================================================================
export async function updateCurrentPriceHandler(context: TaskContext) {
	context.log("Starting updateCurrentPrice scheduler execution...");

	// 1. Resolve Current Price provider URL & optional session cookie from configurations
	let config = await Configuration.findOne({
		where: { referenceCode: "CURRENT_PRICE_DETAILS_PROVIDER", isActive: true },
	});
	if (!config) {
		config = await Configuration.findOne({
			where: { referenceCode: "IPO_DETAILS_PROVIDER", isActive: true },
		});
	}

	const sessionConfig = await Configuration.findOne({
		where: {
			referenceCode: {
				[Op.in]: ["CURRENT_PRICE_SESSION_COOKIE", "IPO_PREMIUM_SESSION_COOKIE"],
			},
			isActive: true,
		},
	});

	const providerUrl = config?.value || "https://www.ipopremium.in";
	const sessionCookie = sessionConfig?.value || undefined;

	context.log(`Using Current Price provider URL: "${providerUrl}"`);

	// 2. Fetch IPOs whose status is LISTED, ordered by id DESC with LIMIT 50
	const listedStatus = await LookupDetail.findOne({
		include: [{ model: Lookup, as: "lookup", where: { code: "IPO_STATUS" } }],
		where: { code: "LISTED" },
	});
	const listedStatusId = listedStatus ? listedStatus.id : 9;

	const targetIpos = await Ipo.findAll({
		where: { statusId: listedStatusId },
		order: [["id", "DESC"]],
		limit: 50,
	});

	context.log(
		`Found ${targetIpos.length} LISTED IPO(s) in DB to update current market price.`,
	);

	if (targetIpos.length === 0) {
		return {
			success: true,
			providerUrl,
			totalTargets: 0,
			updatedCount: 0,
			skippedCount: 0,
			message: "No LISTED IPOs found in DB.",
		};
	}

	// 3. Fetch current market price from provider / market feeds
	const priceData = await fetchCurrentPriceFromIpoPremium(
		providerUrl,
		targetIpos.map((i) => ({
			id: i.id,
			companyName: i.companyName,
			symbol: i.symbol,
			listingPrice: i.listingPrice,
			maxPrice: i.maxPrice,
		})),
		sessionCookie,
		context.log,
		{ forceVersion: Boolean(context?.payload?.force) },
	);

	// 4. Persist updated prices into DB
	const dbResult = await saveCurrentPriceToDb(priceData, context.log);

	context.log(
		`Completed updateCurrentPrice: ${dbResult.updatedCount} updated, ${dbResult.skippedCount} skipped (Total: ${targetIpos.length}).`,
	);

	return {
		success: true,
		providerUrl,
		totalTargets: targetIpos.length,
		updatedCount: dbResult.updatedCount,
		skippedCount: dbResult.skippedCount,
		summary: priceData
			.filter((p) => p.found)
			.slice(0, 10)
			.map((p) => ({
				id: p.dbIpoId,
				companyName: p.companyName,
				currentPrice: p.currentPrice,
				currentPercentage: p.currentPercentage,
			})),
	};
}
