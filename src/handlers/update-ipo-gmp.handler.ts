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
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";
import type { TaskContext } from "./types.js";

// ============================================================================
// 1. Unified Interface for Scraped GMP Data
// All GMP detail providers must return this exact shape.
// ============================================================================
export interface ScrapedIpoGmpData {
	dbIpoId?: number;
	companyName: string;
	symbol: string | null;
	gmpPrice: number;
	gmpPercentage: number | null;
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
// Helper Utilities for Name Normalization, Search Keyword Derivation & curl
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

/**
 * Extracts a concise search query from the company name by removing
 * suffixes (Ltd, Private, etc.) and selecting the primary keywords.
 */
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

/**
 * Matches a DB target IPO against a list of site items using symbol, normalized name, or slug.
 */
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

		// 2. Match by normalized company name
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
 * Extracts GMP price and percentage from an IPO detail page HTML.
 * Supports both new "Unlisted Price" (computes expected profit = unlistedPrice - maxPrice)
 * and legacy "GMP" cards.
 */
function extractGmpFromHtml(
	html: string,
	fallbackMaxPrice = 0,
): {
	gmpPrice: number;
	gmpPercentage: number | null;
	found: boolean;
	cardPresent: boolean;
} {
	const $ = cheerio.load(html);

	let effectiveMaxPrice = fallbackMaxPrice;

	// Read Price Band card first so we always subtract the exact current maxPrice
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
			const priceMatch = valText.match(
				/₹?\s*([\d,]+(?:\.\d+)?)(?:\s*[–\-to]+\s*₹?\s*([\d,]+(?:\.\d+)?))?/i,
			);
			if (priceMatch && priceMatch[1]) {
				const parsedMax = priceMatch[2]
					? Number(priceMatch[2].replace(/,/g, ""))
					: Number(priceMatch[1].replace(/,/g, ""));
				if (parsedMax > 0) {
					effectiveMaxPrice = parsedMax;
				}
			}
		}
	});

	let gmpPrice = 0;
	let gmpPercentage: number | null = null;
	let found = false;
	let cardPresent = false;

	// 1. Inspect .ip-stat cards for "Unlisted Price" or legacy "GMP"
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
			cardPresent = true;
			const valMatch = valText.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
			if (valMatch && valMatch[2]) {
				const sign = valMatch[1] === "-" ? -1 : 1;
				const unlistedPrice = sign * Number(valMatch[2].replace(/,/g, ""));

				if (effectiveMaxPrice > 0) {
					gmpPrice = Number((unlistedPrice - effectiveMaxPrice).toFixed(2));
					found = true;
				} else if (unlistedPrice === 0) {
					gmpPrice = 0;
					found = true;
				}

				const subMatch = subText.match(/([+-]?)\s*([\d,.]+)%/);
				if (subMatch && subMatch[2] && found) {
					const pSign = subMatch[1] === "-" ? -1 : 1;
					gmpPercentage = pSign * Number(subMatch[2].replace(/,/g, ""));
				} else if (found && effectiveMaxPrice > 0) {
					gmpPercentage = Number(
						((gmpPrice / effectiveMaxPrice) * 100).toFixed(2),
					);
				}
			}
		} else if (/gmp/i.test(label)) {
			cardPresent = true;
			const valMatch = valText.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
			if (valMatch && valMatch[2]) {
				found = true;
				const sign = valMatch[1] === "-" ? -1 : 1;
				gmpPrice = sign * Number(valMatch[2].replace(/,/g, ""));
			}

			const subMatch = subText.match(/([+-]?)\s*([\d,.]+)%/);
			if (subMatch && subMatch[2]) {
				const sign = subMatch[1] === "-" ? -1 : 1;
				gmpPercentage = sign * Number(subMatch[2].replace(/,/g, ""));
			}
		}
	});

	// 2. Try <title> tag fallback if not found in .ip-stat
	if (!found && !cardPresent) {
		const title = $("title").text().trim();
		const titleMatch = title.match(
			/GMP\s*(?:today\s*)?([+-]?)\s*₹?\s*([\d,.]+)(?:\s*\(\s*([+-]?)\s*([\d,.]+)%\s*\))?/i,
		);
		if (titleMatch && titleMatch[2]) {
			found = true;
			const sign = titleMatch[1] === "-" ? -1 : 1;
			gmpPrice = sign * Number(titleMatch[2].replace(/,/g, ""));
			if (titleMatch[4]) {
				const pSign = titleMatch[3] === "-" ? -1 : 1;
				gmpPercentage = pSign * Number(titleMatch[4].replace(/,/g, ""));
			}
		}
	}

	// 3. Fallback: calculate percentage from price if maxPrice > 0 and percentage wasn't provided
	if (found && gmpPercentage === null && effectiveMaxPrice > 0) {
		gmpPercentage = Number(((gmpPrice / effectiveMaxPrice) * 100).toFixed(2));
	} else if (found && gmpPercentage === null && gmpPrice === 0) {
		gmpPercentage = 0;
	}

	return { gmpPrice, gmpPercentage, found, cardPresent };
}

/**
 * Extracts GMP from item's premium HTML snippet (e.g. `<span class="is-pos">₹206</span><small>+19.8%</small>`).
 * When `isUnlistedPriceMode` is true, subtracts `fallbackMaxPrice` to compute expected profit (GMP).
 */
function extractFromPremiumMarkup(
	premiumMarkup: string,
	fallbackMaxPrice = 0,
	isUnlistedPriceMode = true,
): { gmpPrice: number; gmpPercentage: number | null; found: boolean } {
	const $p = cheerio.load(premiumMarkup || "");
	const pVal = $p("span").text().trim();
	const pSub = $p("small").text().trim();
	let gmpPrice = 0;
	let gmpPercentage: number | null = null;
	let found = false;

	const valMatch = pVal.match(/([+-]?)\s*₹?\s*([\d,.]+)/);
	if (valMatch && valMatch[2]) {
		const sign = valMatch[1] === "-" ? -1 : 1;
		const rawVal = sign * Number(valMatch[2].replace(/,/g, ""));

		if (isUnlistedPriceMode) {
			if (fallbackMaxPrice > 0) {
				gmpPrice = Number((rawVal - fallbackMaxPrice).toFixed(2));
				found = true;
			} else if (rawVal === 0) {
				gmpPrice = 0;
				found = true;
			}
		} else {
			gmpPrice = rawVal;
			found = true;
		}
	}

	const subMatch = pSub.match(/([+-]?)\s*([\d,.]+)%/);
	if (found && subMatch && subMatch[2]) {
		const sign = subMatch[1] === "-" ? -1 : 1;
		gmpPercentage = sign * Number(subMatch[2].replace(/,/g, ""));
	} else if (found && fallbackMaxPrice > 0) {
		gmpPercentage = Number(((gmpPrice / fallbackMaxPrice) * 100).toFixed(2));
	} else if (found && gmpPrice === 0) {
		gmpPercentage = 0;
	}

	return { gmpPrice, gmpPercentage, found };
}

// ============================================================================
// 2. Provider Function: IPO Premium (https://www.ipopremium.in)
// Fetches GMP details for the specified target IPOs.
// Handles pagination by using the portal's search field for unpaged IPOs.
// ============================================================================
export async function fetchGmpFromIpoPremium(
	siteUrl = "https://www.ipopremium.in",
	targetIpos: TargetIpo[],
	log: (msg: string) => void = console.log,
	options?: { forceVersion?: boolean },
): Promise<ScrapedIpoGmpData[]> {
	const tempDir = os.tmpdir();
	const cookieFile = path.join(tempDir, `gmp_cookie_${Date.now()}.txt`);

	try {
		const baseUrl = siteUrl.replace(/\/+$/, "");
		log(`[IpoPremium GMP] Fetching home page from ${baseUrl}...`);

		const homeHtml = curlGet(baseUrl, cookieFile);
		const portalMode = assertSupportedSiteVersion(homeHtml, log, {
			force: options?.forceVersion,
		});

		// Extract signed AJAX URL from home script
		const match = homeHtml.match(/url:\s*"([^"]+)"/);
		if (!match || !match[1]) {
			throw new Error(
				"Could not discover signed AJAX data URL from IPO Premium home page.",
			);
		}

		const signedUrl = match[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
		log(`[IpoPremium GMP] Discovered signed data URL: ${signedUrl}`);

		// Request the first page of AJAX data (up to 100 items)
		const jsonText = curlGet(
			`${signedUrl}&start=0&length=100&all=true&all_ipos=true`,
			cookieFile,
			`${baseUrl}/`,
		);
		const parsed = JSON.parse(jsonText);
		const siteItems: SiteIpoItem[] = parsed.data || [];

		log(
			`[IpoPremium GMP] Loaded initial ${siteItems.length} items from portal (Total in DB: ${parsed.recordsTotal || "unknown"}).`,
		);

		const results: ScrapedIpoGmpData[] = [];

		// Process each target IPO from DB
		for (const target of targetIpos) {
			// 1. Check if already present in loaded siteItems
			let matched = findMatchInList(target, siteItems);

			// 2. If not found in the initial page, use the portal's search field!
			if (!matched) {
				const query = getSearchQuery(target.companyName);
				log(
					`[IpoPremium GMP] DB IPO [${target.id}] "${target.companyName}" not in first page. Searching portal with query "${query}"...`,
				);

				const searchResults = searchPortalForIpos<SiteIpoItem>(
					signedUrl,
					cookieFile,
					baseUrl,
					query,
				);
				matched = findMatchInList(target, searchResults);

				// Fallback: try single first word if 2-word query yielded no match
				if (!matched && query.includes(" ")) {
					const fallbackQuery = query.split(" ")[0] || "";
					if (fallbackQuery) {
						log(
							`[IpoPremium GMP] Retrying search with fallback keyword "${fallbackQuery}"...`,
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

				if (matched) {
					log(
						`[IpoPremium GMP] ✓ Portal search successfully located [${matched.id}] "${matched.slug}"`,
					);
				}
			}

			if (!matched) {
				log(
					`[IpoPremium GMP] ✗ No portal match found for DB IPO [${target.id}] "${target.companyName}"`,
				);
				results.push({
					dbIpoId: target.id,
					companyName: target.companyName,
					symbol: target.symbol,
					gmpPrice: 0,
					gmpPercentage: 0,
					found: false,
				});
				continue;
			}

			const detailUrl = `${baseUrl}/view/ipo/${matched.id}/${matched.slug}`;
			log(
				`[IpoPremium GMP] Visiting detail page for [${target.id}] "${target.companyName}" -> ${detailUrl}`,
			);

			let gmpPrice = 0;
			let gmpPercentage: number | null = null;
			let found = false;
			let cardPresent = false;

			try {
				const detailHtml = await safeFetchHtmlWithRetry(
					detailUrl,
					cookieFile,
					`${baseUrl}/`,
					log,
				);
				await new Promise((resolve) => setTimeout(resolve, 2100));

				if (detailHtml) {
					const parsedGmp = extractGmpFromHtml(
						detailHtml,
						target.maxPrice || matched.max_price || 0,
					);

					gmpPrice = parsedGmp.gmpPrice;
					gmpPercentage = parsedGmp.gmpPercentage;
					found = parsedGmp.found;
					cardPresent = parsedGmp.cardPresent;
				}
			} catch (err) {
				log(
					`[IpoPremium GMP] Detail page visit notice for ${matched.slug}: ${err}`,
				);
			}

			// Fallback: If detail page did not contain an Unlisted Price/GMP stat card
			// or detail visit was interrupted, extract from the item's premium HTML snippet
			if (!found && !cardPresent && matched.premium) {
				const fromMarkup = extractFromPremiumMarkup(
					matched.premium,
					target.maxPrice || matched.max_price || 0,
					portalMode.isUnlistedPriceMode,
				);
				if (fromMarkup.found) {
					gmpPrice = fromMarkup.gmpPrice;
					gmpPercentage = fromMarkup.gmpPercentage;
					found = true;
					log(
						`[IpoPremium GMP] Used listing premium data for "${target.companyName}": ₹${gmpPrice} (${gmpPercentage ?? 0}%)`,
					);
				}
			}

			results.push({
				dbIpoId: target.id,
				companyName: target.companyName,
				symbol: target.symbol,
				gmpPrice,
				gmpPercentage,
				sourceUrl: detailUrl,
				found,
			});

			if (found) {
				log(
					`[IpoPremium GMP] ✓ Extracted GMP for "${target.companyName}": Price = ₹${gmpPrice}, Percentage = ${gmpPercentage ?? 0}%`,
				);
			} else {
				log(
					`[IpoPremium GMP] Notice: No active GMP reported for "${target.companyName}"`,
				);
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
// 3. Common Function: Store / Update GMP Details into Database
// Used by all GMP provider functions to persist GMP prices and percentages.
// ============================================================================
export async function updateIpoGmpInDb(
	gmpData: ScrapedIpoGmpData[],
	log: (msg: string) => void = console.log,
): Promise<{ updated: number; skipped: number; total: number }> {
	let updated = 0;
	let skipped = 0;

	for (const item of gmpData) {
		if (!item.found) {
			skipped++;
			continue;
		}

		let ipo: Ipo | null = null;
		if (item.dbIpoId) {
			ipo = await Ipo.findByPk(item.dbIpoId);
		}

		if (!ipo) {
			const orConditions: Array<Record<string, unknown>> = [
				{ companyName: { [Op.iLike]: item.companyName } },
			];
			if (item.symbol) {
				orConditions.push({ symbol: item.symbol });
			}
			ipo = await Ipo.findOne({
				where: { [Op.or]: orConditions },
			});
		}

		if (ipo) {
			await ipo.update({
				gmpPrice: item.gmpPrice,
				gmpPercentage: item.gmpPercentage,
			});
			log(
				`[DB] ✓ Updated IPO GMP: "${ipo.companyName}" (ID: ${ipo.id}) -> ₹${item.gmpPrice} (${item.gmpPercentage ?? 0}%)`,
			);
			updated++;
		} else {
			log(
				`[DB] Warning: Could not locate IPO record for "${item.companyName}"`,
			);
			skipped++;
		}
	}

	return { updated, skipped, total: gmpData.length };
}

// ============================================================================
// 4. Main Scheduler Handler: updateIpoGmp
// Runs every hour to update GMP details for all non-LISTED IPOs.
// ============================================================================
export async function updateIpoGmpHandler(context: TaskContext) {
	if (!ENABLE_IPO_PREMIUM_FEATURES && !context?.payload?.force) {
		context.log("Skipping updateIpoGmp: ipopremium features are temporarily disabled.");
		return {
			success: true,
			skipped: true,
			reason: "IPO_PREMIUM_DISABLED",
		};
	}
	context.log("Starting updateIpoGmp scheduler execution...");

	// 1. Resolve GMP details provider from configurations table
	let config = await Configuration.findOne({
		where: { referenceCode: "GMP_DETAILS_PROVIDER", isActive: true },
	});
	if (!config) {
		config = await Configuration.findOne({
			where: { referenceCode: "IPO_DETAILS_PROVIDER", isActive: true },
		});
	}

	const providerUrl = config?.value || "https://www.ipopremium.in";
	context.log(
		`Using GMP details provider URL from configuration: "${providerUrl}"`,
	);

	// 2. Fetch IPOs from DB whose status is NOT LISTED (upcoming, open, closed, allotted)
	const listedStatus = await LookupDetail.findOne({
		include: [{ model: Lookup, as: "lookup", where: { code: "IPO_STATUS" } }],
		where: { code: "LISTED" },
	});
	const listedStatusId = listedStatus ? listedStatus.id : 9;

	const targetIpos = await Ipo.findAll({
		where: {
			statusId: { [Op.ne]: listedStatusId },
		},
		order: [["id", "ASC"]],
	});

	context.log(
		`Found ${targetIpos.length} non-LISTED IPO(s) in DB to update GMP.`,
	);
	if (targetIpos.length === 0) {
		return {
			success: true,
			providerUrl,
			updatedCount: 0,
			totalCount: 0,
			message: "No non-LISTED IPOs found in DB to update.",
		};
	}

	// 3. Fetch GMP details from provider function (with automatic search fallback for unpaged IPOs)
	const gmpResults = await fetchGmpFromIpoPremium(
		providerUrl,
		targetIpos.map((i) => ({
			id: i.id,
			companyName: i.companyName,
			symbol: i.symbol,
			maxPrice: i.maxPrice,
		})),
		context.log,
		{ forceVersion: Boolean(context?.payload?.force) },
	);

	// 4. Persist updated GMP values into DB
	const dbResult = await updateIpoGmpInDb(gmpResults, context.log);

	context.log(
		`Completed updateIpoGmp: ${dbResult.updated} updated, ${dbResult.skipped} skipped (Total: ${dbResult.total})`,
	);

	return {
		success: true,
		providerUrl,
		totalTargetIpos: targetIpos.length,
		updatedCount: dbResult.updated,
		skippedCount: dbResult.skipped,
		items: gmpResults
			.filter((r) => r.found)
			.map((r) => ({
				id: r.dbIpoId,
				companyName: r.companyName,
				gmpPrice: r.gmpPrice,
				gmpPercentage: r.gmpPercentage,
			})),
	};
}
