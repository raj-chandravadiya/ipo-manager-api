import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as cheerio from "cheerio";
import { Op } from "sequelize";
import {
	assertSupportedSiteVersion,
	curlGet,
	safeFetchHtmlWithRetry,
	searchPortalForIpos,
} from "../common/utils/portal-scraper.util.js";
import { Configuration } from "../modules/configurations/configuration.model.js";
import { ENABLE_IPO_PREMIUM_FEATURES } from "../config/features.js";
import { IpoApplication } from "../modules/applications/application.model.js";
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";
import type { TaskContext } from "./types.js";

// ============================================================================
// 1. Unified Interface for Scraped Listing Gain Data
// All listing gain detail providers must return this shape.
// ============================================================================
export interface ScrapedListingGainData {
	dbIpoId?: number;
	companyName: string;
	symbol: string | null;
	listingPrice: number | null;
	listingPercentage: number | null;
	sourceUrl?: string;
	found?: boolean;
}

export interface TargetIpo {
	id: number;
	companyName: string;
	symbol: string | null;
	listingDate?: string | null;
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

// ============================================================================
// HTML Listing Gain Extraction
// ============================================================================
export function extractListingGainFromHtml(
	html: string,
	fallbackMaxPrice = 0,
): {
	listingPrice: number | null;
	listingPercentage: number | null;
	found: boolean;
} {
	const $ = cheerio.load(html);

	let listingPrice: number | null = null;
	let listingPercentage: number | null = null;
	let found = false;

	// 1. Check .ip-stat:contains("Listing Gain")
	$(".ip-stat").each((_, el) => {
		const label = $(el)
			.find(".ip-stat__label")
			.text()
			.replace(/\s+/g, " ")
			.trim();
		if (/listing\s*gain/i.test(label)) {
			found = true;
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

			// Check for "listed at ₹..." in subtext (e.g. "+13.85% · listed at ₹148.00")
			const priceMatch = subText.match(/listed\s*at\s*₹?\s*([\d,.]+)/i);
			if (priceMatch && priceMatch[1]) {
				listingPrice = Number(priceMatch[1].replace(/,/g, ""));
			}

			// Check for percentage e.g. "+13.85%" or "-20.00%"
			const percentMatch = subText.match(/([+-]?\s*[\d,.]+)%/);
			if (percentMatch && percentMatch[1]) {
				listingPercentage = Number(percentMatch[1].replace(/\s+/g, ""));
			}

			// If price wasn't in subtext, check value e.g. +₹18.00 diff relative to max price
			if (listingPrice === null && fallbackMaxPrice > 0) {
				const diffMatch = valText.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
				if (diffMatch && diffMatch[2]) {
					const sign = diffMatch[1] === "-" ? -1 : 1;
					const diff = sign * Number(diffMatch[2].replace(/,/g, ""));
					listingPrice = fallbackMaxPrice + diff;
				}
			}
		}
	});

	// 2. Check <title> tag fallback (e.g. "Maxwell Engineering IPO Listing Price ₹300.2 (+90%)")
	if (listingPrice === null) {
		const title = $("title").text().trim();
		const titleMatch = title.match(
			/Listing\s*Price\s*₹?\s*([\d,.]+)(?:\s*\(\s*([+-]?\s*[\d,.]+)%\s*\))?/i,
		);
		if (titleMatch && titleMatch[1]) {
			found = true;
			listingPrice = Number(titleMatch[1].replace(/,/g, ""));
			if (titleMatch[2]) {
				listingPercentage = Number(titleMatch[2].replace(/\s+/g, ""));
			}
		}
	}

	// 3. Fallback: calculate percentage if listingPrice is known and fallbackMaxPrice > 0
	if (
		listingPrice !== null &&
		listingPercentage === null &&
		fallbackMaxPrice > 0
	) {
		listingPercentage = Number(
			(((listingPrice - fallbackMaxPrice) / fallbackMaxPrice) * 100).toFixed(2),
		);
	}

	return { listingPrice, listingPercentage, found };
}

// ============================================================================
// 2. Provider Function: IPO Premium (https://www.ipopremium.in)
// ============================================================================
export async function fetchListingGainFromIpoPremium(
	siteUrl = "https://www.ipopremium.in",
	targetIpos: TargetIpo[],
	log: (msg: string) => void = console.log,
	options?: { forceVersion?: boolean },
): Promise<ScrapedListingGainData[]> {
	const tempDir = os.tmpdir();
	const cookieFile = path.join(
		tempDir,
		`listing_gain_cookie_${Date.now()}.txt`,
	);

	try {
		const baseUrl = siteUrl.replace(/\/+$/, "");
		log(`[IpoPremium Listing Gain] Fetching home page from ${baseUrl}...`);

		const homeHtml = curlGet(`${baseUrl}/`, cookieFile);
		assertSupportedSiteVersion(homeHtml, log, { force: options?.forceVersion });

		const match = homeHtml.match(/url:\s*"([^"]+)"/);
		if (!match || !match[1]) {
			throw new Error(
				"Could not discover signed AJAX data URL from IPO Premium home page.",
			);
		}

		const signedUrl = match[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
		log(`[IpoPremium Listing Gain] Discovered signed data URL: ${signedUrl}`);

		// Request the first page of AJAX data (up to 100 items)
		const jsonText = curlGet(
			`${signedUrl}&start=0&length=100&all=true&all_ipos=true`,
			cookieFile,
			`${baseUrl}/`,
		);
		const parsed = JSON.parse(jsonText);
		const siteItems: SiteIpoItem[] = parsed.data || [];

		const results: ScrapedListingGainData[] = [];

		for (const target of targetIpos) {
			let matched = findMatchInList(target, siteItems);

			// Search portal if not found in first page
			if (!matched) {
				const query = getSearchQuery(target.companyName);
				log(
					`[IpoPremium Listing Gain] DB IPO [${target.id}] "${target.companyName}" not in first page. Searching with query "${query}"...`,
				);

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
						log(
							`[IpoPremium Listing Gain] Retrying search with fallback keyword "${fallbackQuery}"...`,
						);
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

			if (!matched) {
				log(
					`[IpoPremium Listing Gain] ✗ No portal match found for DB IPO [${target.id}] "${target.companyName}"`,
				);
				results.push({
					dbIpoId: target.id,
					companyName: target.companyName,
					symbol: target.symbol,
					listingPrice: null,
					listingPercentage: null,
					found: false,
				});
				continue;
			}

			const detailUrl = `${baseUrl}/view/ipo/${matched.id}/${matched.slug}`;
			log(
				`[IpoPremium Listing Gain] Visiting detail page for [${target.id}] "${target.companyName}" -> ${detailUrl}`,
			);

			let listingPrice: number | null = null;
			let listingPercentage: number | null = null;
			let found = false;

			try {
				const detailHtml = await safeFetchHtmlWithRetry(
					detailUrl,
					cookieFile,
					`${baseUrl}/`,
					log,
				);
				await new Promise((resolve) => setTimeout(resolve, 2100));

				if (detailHtml) {
					const extracted = extractListingGainFromHtml(
						detailHtml,
						target.maxPrice || matched.max_price || 0,
					);

					listingPrice = extracted.listingPrice;
					listingPercentage = extracted.listingPercentage;
					found = extracted.found;
				}
			} catch (err) {
				log(
					`[IpoPremium Listing Gain] Detail visit notice for ${matched.slug}: ${err}`,
				);
			}

			// Fallback: If detail page didn't have stat yet, check if item has listing_price
			if (
				(listingPrice === null || !found) &&
				matched.listing_price &&
				Number(matched.listing_price) > 0
			) {
				listingPrice = Number(matched.listing_price);
				found = true;
				const refMax = target.maxPrice || matched.max_price || 0;
				if (refMax > 0 && listingPercentage === null) {
					listingPercentage = Number(
						(((listingPrice - refMax) / refMax) * 100).toFixed(2),
					);
				}
			}

			if (found && listingPrice !== null) {
				log(
					`[IpoPremium Listing Gain] ✓ Extracted Listing Gain for [${target.id}] "${target.companyName}": Price = ₹${listingPrice}, Percentage = ${listingPercentage !== null ? `${listingPercentage}%` : "N/A"}`,
				);
			} else {
				log(
					`[IpoPremium Listing Gain] - Listing Gain not declared yet for [${target.id}] "${target.companyName}"`,
				);
			}

			results.push({
				dbIpoId: target.id,
				companyName: target.companyName,
				symbol: target.symbol,
				listingPrice,
				listingPercentage,
				sourceUrl: detailUrl,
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
export async function saveListingGainToDb(
	gainData: ScrapedListingGainData[],
	log: (msg: string) => void = console.log,
): Promise<{
	updatedCount: number;
	skippedCount: number;
	iposUpdated: number;
	applicationsUpdated: number;
}> {
	let updatedCount = 0;
	let skippedCount = 0;
	let applicationsUpdated = 0;

	// Resolve IPO LISTED status ID and Application ALLOTMENT -> LISTED status IDs from lookup_details
	const listedStatus = await LookupDetail.findOne({
		include: [{ model: Lookup, as: "lookup", where: { code: "IPO_STATUS" } }],
		where: { code: "LISTED" },
	});
	const listedStatusId = listedStatus ? Number(listedStatus.id) : 9;

	const appAllotmentStatus = await LookupDetail.findOne({
		include: [
			{ model: Lookup, as: "lookup", where: { code: "APPLICATION_STATUS" } },
		],
		where: { code: "ALLOTMENT" },
	});
	const appListedStatus = await LookupDetail.findOne({
		include: [
			{ model: Lookup, as: "lookup", where: { code: "APPLICATION_STATUS" } },
		],
		where: { code: "LISTED" },
	});
	const appAllotmentStatusId = appAllotmentStatus
		? Number(appAllotmentStatus.id)
		: 51;
	const appListedStatusId = appListedStatus ? Number(appListedStatus.id) : 52;

	for (const item of gainData) {
		if (!item.found || item.listingPrice === null || item.listingPrice <= 0) {
			skippedCount++;
			continue;
		}

		let ipo: Ipo | null = null;
		if (item.dbIpoId) {
			ipo = await Ipo.findByPk(item.dbIpoId);
		}
		if (!ipo && item.symbol) {
			ipo = await Ipo.findOne({ where: { symbol: item.symbol } });
		}
		if (!ipo) {
			ipo = await Ipo.findOne({ where: { companyName: item.companyName } });
		}

		if (!ipo) {
			log(`[SaveListingGain] IPO not found in DB for "${item.companyName}"`);
			skippedCount++;
			continue;
		}

		const updates: Partial<Ipo> = {
			listingPrice: item.listingPrice,
			listingPercentage:
				item.listingPercentage !== null ? item.listingPercentage : 0,
		};

		// Transition IPO status from ALLOTTED (or any non-LISTED status) to LISTED when listing gain is confirmed
		if (Number(ipo.statusId) !== listedStatusId) {
			updates.statusId = listedStatusId;
		}

		await ipo.update(updates);
		updatedCount++;
		log(
			`[SaveListingGain] ✓ Updated DB IPO [${ipo.id}] "${ipo.companyName}": listing_price = ₹${item.listingPrice}, listing_percentage = ${item.listingPercentage}%, status = LISTED (${listedStatusId})`,
		);

		// Transition all users' applications for this IPO from ALLOTMENT (Alloted/Not Alloted) to LISTED
		const [affectedAppsCount] = await IpoApplication.update(
			{ statusId: appListedStatusId },
			{
				where: {
					ipoId: ipo.id,
					statusId: appAllotmentStatusId,
				},
			},
		);

		if (affectedAppsCount > 0) {
			applicationsUpdated += affectedAppsCount;
			log(
				`[SaveListingGain] ✓ Transitioned ${affectedAppsCount} application(s) for IPO [${ipo.id}] "${ipo.companyName}" from ALLOTMENT (${appAllotmentStatusId}) to LISTED (${appListedStatusId}).`,
			);
		} else {
			log(
				`[SaveListingGain] - No ALLOTMENT applications pending LISTED transition for IPO [${ipo.id}] "${ipo.companyName}".`,
			);
		}
	}

	return {
		updatedCount,
		skippedCount,
		iposUpdated: updatedCount,
		applicationsUpdated,
	};
}

// ============================================================================
// 4. Main Scheduler Handler: fetchListingGain
// Mon-to-Fri 9:20 AM to 10:00 AM every 5 mins (cron: 20-59/5 9 * * 1-5)
// ============================================================================
export async function fetchListingGainHandler(context: TaskContext) {
	if (!ENABLE_IPO_PREMIUM_FEATURES && !context?.payload?.force) {
		context.log("Skipping fetchListingGain: ipopremium features are temporarily disabled.");
		return {
			success: true,
			skipped: true,
			reason: "IPO_PREMIUM_DISABLED",
		};
	}
	context.log("Starting fetchListingGain scheduler execution...");

	// 1. Resolve Listing Gain provider from configurations table
	let config = await Configuration.findOne({
		where: { referenceCode: "LISTING_GAIN_DETAILS_PROVIDER", isActive: true },
	});
	if (!config) {
		config = await Configuration.findOne({
			where: { referenceCode: "LISTING_DETAILS_PROVIDER", isActive: true },
		});
	}
	if (!config) {
		config = await Configuration.findOne({
			where: { referenceCode: "IPO_DETAILS_PROVIDER", isActive: true },
		});
	}

	const providerUrl = config?.value || "https://www.ipopremium.in";
	context.log(`Using Listing Gain details provider URL: "${providerUrl}"`);

	// 2. Determine target listing date in Asia/Kolkata timezone
	const todayStr = new Intl.DateTimeFormat("en-CA", {
		timeZone: "Asia/Kolkata",
	}).format(new Date());
	const targetDate = (context?.payload?.targetDate as string) || todayStr;
	const isForceAll = Boolean(context?.payload?.forceAll);
	const filterIpoId = context?.payload?.ipoId
		? Number(context.payload.ipoId)
		: null;

	context.log(
		`Filtering IPOs with listing_date = "${targetDate}" (forceAll: ${isForceAll}, ipoId: ${filterIpoId || "any"})...`,
	);

	// 3. Query target IPOs from DB whose listing_date is today and listing_price is null
	const whereCondition: Record<string, unknown> = {};
	if (filterIpoId) {
		whereCondition.id = filterIpoId;
	} else {
		whereCondition.listingDate = targetDate;
		if (!isForceAll) {
			whereCondition[Op.or as unknown as string] = [
				{ listingPrice: { [Op.is]: null } },
				{ listingPercentage: { [Op.is]: null } },
			];
		}
	}

	const targetIpos = await Ipo.findAll({
		where: whereCondition as any,
		order: [["id", "ASC"]],
	});

	context.log(
		`Found ${targetIpos.length} candidate IPO(s) matching criteria in DB.`,
	);

	if (targetIpos.length === 0) {
		return {
			success: true,
			providerUrl,
			targetDate,
			totalTargets: 0,
			updatedCount: 0,
			skippedCount: 0,
			message: `No IPOs found with listing_date = ${targetDate} and pending listing gain.`,
		};
	}

	// 4. Fetch listing gain details from provider
	const gainData = await fetchListingGainFromIpoPremium(
		providerUrl,
		targetIpos.map((i) => ({
			id: i.id,
			companyName: i.companyName,
			symbol: i.symbol,
			listingDate: i.listingDate,
			maxPrice: i.maxPrice,
		})),
		context.log,
		{ forceVersion: Boolean(context?.payload?.force) },
	);

	// 5. Persist into DB
	const dbResult = await saveListingGainToDb(gainData, context.log);

	context.log(
		`Completed fetchListingGain: ${dbResult.updatedCount} IPO(s) updated to LISTED, ${dbResult.applicationsUpdated} application(s) updated to LISTED, ${dbResult.skippedCount} skipped.`,
	);

	return {
		success: true,
		providerUrl,
		targetDate,
		totalTargets: targetIpos.length,
		updatedCount: dbResult.updatedCount,
		applicationsUpdated: dbResult.applicationsUpdated,
		skippedCount: dbResult.skippedCount,
		summary: gainData
			.filter((g) => g.found)
			.map((g) => ({
				id: g.dbIpoId,
				companyName: g.companyName,
				listingPrice: g.listingPrice,
				listingPercentage: g.listingPercentage,
			})),
	};
}
