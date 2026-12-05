import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as cheerio from "cheerio";
import { Op } from "sequelize";
import {
	assertSupportedSiteVersion,
	curlGet,
	safeFetchHtmlWithRetry,
} from "../common/utils/portal-scraper.util.js";
import { Configuration } from "../modules/configurations/configuration.model.js";
import { ENABLE_IPO_PREMIUM_FEATURES } from "../config/features.js";
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";
import type { TaskContext } from "./types.js";

// ============================================================================
// 1. Unified Interface for Scraped IPO Data
// All detail provider functions must return this exact shape.
// ============================================================================
export interface ScrapedIpoData {
	companyName: string;
	symbol: string | null;
	ipoType: "MAIN_BOARD" | "SME";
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
	hasRealLotSize?: boolean;
	hasRealOpenDate?: boolean;
	hasRealCloseDate?: boolean;
}

// ============================================================================
// Helper Utilities for Date Parsing, Rollover & Sanitization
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

interface MonthDay {
	month: number;
	day: number;
	explicitYear?: number;
}

function parseMonthDay(raw?: string | null): MonthDay | null {
	if (!raw) return null;
	const cleaned = raw
		.replace(/<[^>]+>/g, "")
		.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1")
		.replace(/\s+/g, " ")
		.trim();

	const ymd = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (ymd && ymd[1] && ymd[2] && ymd[3]) {
		return {
			month: parseInt(ymd[2], 10),
			day: parseInt(ymd[3], 10),
			explicitYear: parseInt(ymd[1], 10),
		};
	}

	const m1 = cleaned.match(/([a-zA-Z]{3,9})\s+(\d{1,2})(?:[,\s]+(\d{4}))?/i);
	if (m1 && m1[1] && m1[2]) {
		const mon = MONTH_MAP[m1[1].toLowerCase()];
		if (mon) {
			return {
				month: mon,
				day: parseInt(m1[2], 10),
				explicitYear: m1[3] ? parseInt(m1[3], 10) : undefined,
			};
		}
	}

	const m2 = cleaned.match(/(\d{1,2})\s+([a-zA-Z]{3,9})(?:[,\s]+(\d{4}))?/i);
	if (m2 && m2[1] && m2[2]) {
		const mon = MONTH_MAP[m2[2].toLowerCase()];
		if (mon) {
			return {
				month: mon,
				day: parseInt(m2[1], 10),
				explicitYear: m2[3] ? parseInt(m2[3], 10) : undefined,
			};
		}
	}

	return null;
}

/**
 * Resolves upcoming IPO dates with year-boundary rollover support (e.g. Dec -> Jan).
 */
function resolveUpcomingIpoDates(
	rawDates: {
		openMD?: MonthDay | null;
		closeMD?: MonthDay | null;
		allotmentMD?: MonthDay | null;
		listingMD?: MonthDay | null;
	},
	now = new Date(),
): {
	openDate: string;
	closeDate: string;
	allotmentDate: string | null;
	listingDate: string | null;
	hasRealOpenDate: boolean;
	hasRealCloseDate: boolean;
} {
	const currentYear = now.getFullYear();
	const currentMonth = now.getMonth() + 1;

	const hasRealOpenDate = Boolean(rawDates.openMD);
	const openMD = rawDates.openMD || { month: currentMonth, day: now.getDate() };
	let openYear = openMD.explicitYear || currentYear;
	// If we're in Nov/Dec and an upcoming IPO opens in Jan/Feb without explicit year, roll to next year
	if (!openMD.explicitYear && currentMonth >= 11 && openMD.month <= 2) {
		openYear = currentYear + 1;
	}
	const openDate = `${openYear}-${String(openMD.month).padStart(2, "0")}-${String(openMD.day).padStart(2, "0")}`;

	const hasRealCloseDate = Boolean(rawDates.closeMD);
	let closeYear = openYear;
	let closeDate = openDate;
	if (rawDates.closeMD) {
		closeYear = rawDates.closeMD.explicitYear || openYear;
		if (
			!rawDates.closeMD.explicitYear &&
			rawDates.closeMD.month < openMD.month
		) {
			closeYear = openYear + 1;
		}
		closeDate = `${closeYear}-${String(rawDates.closeMD.month).padStart(2, "0")}-${String(rawDates.closeMD.day).padStart(2, "0")}`;
	}

	let allotmentDate: string | null = null;
	let allotYear = closeYear;
	if (rawDates.allotmentMD) {
		const refMonth = rawDates.closeMD?.month || openMD.month;
		allotYear = rawDates.allotmentMD.explicitYear || closeYear;
		if (
			!rawDates.allotmentMD.explicitYear &&
			rawDates.allotmentMD.month < refMonth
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
		listYear = rawDates.listingMD.explicitYear || listYear;
		if (
			!rawDates.listingMD.explicitYear &&
			rawDates.listingMD.month < refMonth
		) {
			listYear = (allotmentDate ? allotYear : closeYear) + 1;
		}
		listingDate = `${listYear}-${String(rawDates.listingMD.month).padStart(2, "0")}-${String(rawDates.listingMD.day).padStart(2, "0")}`;
	}

	return {
		openDate,
		closeDate,
		allotmentDate,
		listingDate,
		hasRealOpenDate,
		hasRealCloseDate,
	};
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
	// Filter out placeholder/TBD codes (like "BAKI_...", "AI_...", "TBD", "NA")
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

// ============================================================================
// 2. Provider Function: IPO Premium (https://www.ipopremium.in)
// ============================================================================
export async function fetchFromIpoPremium(
	siteUrl = "https://www.ipopremium.in",
	log: (msg: string) => void = console.log,
	options?: { forceVersion?: boolean },
): Promise<ScrapedIpoData[]> {
	const tempDir = os.tmpdir();
	const cookieFile = path.join(tempDir, `ip_cookie_${Date.now()}.txt`);

	try {
		const baseUrl = siteUrl.replace(/\/+$/, "");
		log(`[IpoPremium] Fetching home page from ${baseUrl}...`);

		const homeHtml = curlGet(baseUrl, cookieFile);
		assertSupportedSiteVersion(homeHtml, log, { force: options?.forceVersion });

		// Extract signed AJAX URL from home script
		const match = homeHtml.match(/url:\s*"([^"]+)"/);
		if (!match || !match[1]) {
			log(
				`[IpoPremium] Debug: homeHtml length = ${homeHtml.length}, title = ${homeHtml.match(/<title>(.*?)<\/title>/i)?.[1] || "none"}`,
			);
			throw new Error(
				"Could not discover signed AJAX data URL from IPO Premium home page.",
			);
		}

		const signedUrl = match[1].replace(/\\\//g, "/").replace(/\\u0026/g, "&");
		log(`[IpoPremium] Discovered signed data URL: ${signedUrl}`);

		// Request the AJAX data (first 100 items, sorted newest/upcoming first)
		const jsonText = curlGet(
			`${signedUrl}&start=0&length=100&all=true&all_ipos=true`,
			cookieFile,
			`${baseUrl}/`,
		);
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
			allotment_link?: string;
			lead_managers?: Array<{ name?: string }>;
		}> = parsed.data || [];

		// Filter only upcoming status IPOs
		const upcomingList = allItems.filter(
			(item) => (item.current_status || "").toLowerCase() === "upcoming",
		);

		log(
			`[IpoPremium] Found ${upcomingList.length} upcoming IPO(s) on the portal.`,
		);

		const scrapedResults: ScrapedIpoData[] = [];

		// Visit each upcoming IPO detail page
		for (const item of upcomingList) {
			const detailUrl = `${baseUrl}/view/ipo/${item.id}/${item.slug}`;
			log(`[IpoPremium] Visiting detail page for [${item.id}] ${item.slug}...`);

			try {
				const detailHtml = await safeFetchHtmlWithRetry(
					detailUrl,
					cookieFile,
					`${baseUrl}/`,
					log,
				);
				await new Promise((resolve) => setTimeout(resolve, 2100));
				const $ = cheerio.load(detailHtml || "");

				// 1. IPO Name: remove mainboard or SME in brackets
				let rawName =
					$(".ip-hero__name").text().trim() || $("h1").text().trim();
				if (!rawName) {
					rawName = item.name
						? cheerio.load(item.name).text().trim()
						: item.slug;
				}
				const companyName = cleanIpoName(rawName);

				// 2. IPO Type (Mainboard or SME from tags below the name)
				let ipoType: "MAIN_BOARD" | "SME" = "MAIN_BOARD";
				const metaText = $(".ip-hero__meta").text().toLowerCase();
				if (
					metaText.includes("sme") ||
					(item.type || "").toUpperCase() === "SME"
				) {
					ipoType = "SME";
				}

				// 3. Symbol (e.g. JPL, MCL; if not shown then skip/null)
				let symbol: string | null = null;
				$("tr").each((_, tr) => {
					const rowText = $(tr).text().replace(/\s+/g, " ").trim();
					const symMatch = rowText.match(
						/(?:Symbol|Script Code|NSE Code|BSE Code)\s*[:]?\s*([A-Za-z0-9]+)/i,
					);
					if (symMatch && symMatch[1] && !symbol) {
						symbol = symMatch[1].toUpperCase();
					}
				});
				if (!symbol) {
					symbol = item.script_code || null;
				}
				symbol = sanitizeSymbol(symbol);

				// 4. Min Price & Max Price (strictly from Price Band card, NEVER from Unlisted Price card)
				let minPrice = Number(item.min_price) || 0;
				let maxPrice = Number(item.max_price) || minPrice;
				let priceBandSubText = "";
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
						priceBandSubText = $(el)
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

				// 5. Lot Size (strictly from Lot Size card)
				const feedLot = Number(item.lot_size);
				let lotSize = Number.isFinite(feedLot) && feedLot > 0 ? feedLot : 1;
				let hasRealLotSize = Number.isFinite(feedLot) && feedLot > 0;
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
							const parsedLot = Number(lotMatch[1].replace(/,/g, ""));
							if (parsedLot > 0) {
								lotSize = parsedLot;
								hasRealLotSize = true;
							}
						}
					}
				});

				// 6. Issue Size (in crs) - prefer positive figure from Price Band sub or Total Issue Size table
				let issueSize: number | null = null;
				if (priceBandSubText) {
					const subIssueMatch = priceBandSubText.match(
						/₹?\s*([\d,.]+)\s*(?:cr|crore)/i,
					);
					if (subIssueMatch && subIssueMatch[1]) {
						const val = Number(subIssueMatch[1].replace(/,/g, ""));
						if (val > 0) issueSize = val;
					}
				}
				if (issueSize === null) {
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

				// 7. Dates (Open, Close, Allotment, Listing) with year-boundary rollover support
				let openMD: MonthDay | null = null;
				let closeMD: MonthDay | null = null;
				let allotmentMD: MonthDay | null = null;
				let listingMD: MonthDay | null = null;

				$(".ip-timeline__step").each((_, el) => {
					const label = $(el)
						.find(".ip-timeline__label")
						.text()
						.trim()
						.toLowerCase();
					const dateText = $(el).find(".ip-timeline__date").text().trim();
					if (label.includes("open")) openMD = parseMonthDay(dateText);
					else if (label.includes("close")) closeMD = parseMonthDay(dateText);
					else if (label.includes("allotment"))
						allotmentMD = parseMonthDay(dateText);
					else if (label.includes("listing"))
						listingMD = parseMonthDay(dateText);
				});

				// Fallbacks from list data if detail timeline is incomplete
				if (!openMD && item.open) openMD = parseMonthDay(item.open);
				if (!closeMD && item.close) closeMD = parseMonthDay(item.close);
				if (!allotmentMD && item.allotment_date)
					allotmentMD = parseMonthDay(item.allotment_date);
				if (!listingMD && item.listing_date)
					listingMD = parseMonthDay(item.listing_date);

				const resolvedDates = resolveUpcomingIpoDates({
					openMD,
					closeMD,
					allotmentMD,
					listingMD,
				});

				// 8. Lead Managers
				const leadManagersList: string[] = [];
				$("#sec-lead-managers .ip-list li a, #sec-lead-managers a").each(
					(_, el) => {
						const lm = $(el).text().trim();
						if (lm && !leadManagersList.includes(lm)) leadManagersList.push(lm);
					},
				);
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

				// 9. Registrar & Registrar URL
				let registrar: string | null = null;
				let registrarUrl: string | null = null;
				const regEl = $("#sec-registrar .ip-contact div:has(i.fa-building) a");
				if (regEl.length > 0) {
					registrar = regEl.text().trim() || null;
				}
				const regUrlEl = $("#sec-registrar .ip-contact div:has(i.fa-globe) a");
				if (regUrlEl.length > 0) {
					registrarUrl = regUrlEl.attr("href") || null;
				}
				if (!registrarUrl && item.allotment_link) {
					registrarUrl = item.allotment_link;
				}

				scrapedResults.push({
					companyName,
					symbol,
					ipoType,
					minPrice,
					maxPrice,
					lotSize,
					issueSize,
					openDate: resolvedDates.openDate,
					closeDate: resolvedDates.closeDate,
					allotmentDate: resolvedDates.allotmentDate,
					listingDate: resolvedDates.listingDate,
					leadManagers,
					registrar,
					registrarUrl,
					hasRealLotSize,
					hasRealOpenDate: resolvedDates.hasRealOpenDate,
					hasRealCloseDate: resolvedDates.hasRealCloseDate,
				});

				log(
					`[IpoPremium] ✓ Successfully parsed: "${companyName}" (Type: ${ipoType}, Price: ₹${minPrice}-${maxPrice}, Symbol: ${symbol || "None"})`,
				);
			} catch (err) {
				log(
					`[IpoPremium] Warning: Failed to parse detail page for ${item.slug}: ${err}`,
				);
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
// Compares all fields on existing records and updates any missing or mismatched values.
// ============================================================================
export async function saveUpcomingIposToDb(
	iposData: ScrapedIpoData[],
	log: (msg: string) => void = console.log,
): Promise<{
	inserted: number;
	updated: number;
	unchanged: number;
	total: number;
}> {
	// Resolve UPCOMING status from lookup_details
	const upcomingDetail = await LookupDetail.findOne({
		include: [{ model: Lookup, as: "lookup", where: { code: "IPO_STATUS" } }],
		where: { code: "UPCOMING" },
	});
	const upcomingStatusId = upcomingDetail ? upcomingDetail.id : 5;

	// Resolve IPO_TYPE lookup IDs
	const ipoTypeDetails = await LookupDetail.findAll({
		include: [{ model: Lookup, as: "lookup", where: { code: "IPO_TYPE" } }],
	});
	const typeMap: Record<string, number> = {};
	for (const t of ipoTypeDetails) {
		typeMap[t.code] = t.id;
	}
	const MAIN_BOARD_ID = typeMap.MAIN_BOARD || 3;
	const SME_ID = typeMap.SME || 4;

	let inserted = 0;
	let updated = 0;
	let unchanged = 0;

	for (const item of iposData) {
		const ipoTypeId = item.ipoType === "SME" ? SME_ID : MAIN_BOARD_ID;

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
			const updates: Partial<Ipo> = {};
			const changedFields: string[] = [];

			const normStr = (val?: string | null) => (val ? val.trim() : null);

			if (
				normStr(item.companyName) &&
				normStr(item.companyName) !== normStr(existingIpo.companyName)
			) {
				updates.companyName = item.companyName;
				changedFields.push(
					`companyName: "${existingIpo.companyName}" -> "${item.companyName}"`,
				);
			}

			if (item.symbol !== null && item.symbol !== normStr(existingIpo.symbol)) {
				updates.symbol = item.symbol;
				changedFields.push(
					`symbol: ${existingIpo.symbol || "null"} -> ${item.symbol}`,
				);
			}

			if (Number(existingIpo.ipoTypeId) !== ipoTypeId) {
				updates.ipoTypeId = ipoTypeId;
				changedFields.push(
					`ipoTypeId: ${existingIpo.ipoTypeId} -> ${ipoTypeId}`,
				);
			}

			if (
				item.minPrice > 0 &&
				Number(existingIpo.minPrice) !== Number(item.minPrice)
			) {
				updates.minPrice = item.minPrice;
				changedFields.push(
					`minPrice: ${existingIpo.minPrice} -> ${item.minPrice}`,
				);
			}

			if (
				item.maxPrice > 0 &&
				Number(existingIpo.maxPrice) !== Number(item.maxPrice)
			) {
				updates.maxPrice = item.maxPrice;
				changedFields.push(
					`maxPrice: ${existingIpo.maxPrice} -> ${item.maxPrice}`,
				);
			}

			if (
				item.hasRealLotSize !== false &&
				item.lotSize > 0 &&
				Number(existingIpo.lotSize) !== Number(item.lotSize)
			) {
				updates.lotSize = item.lotSize;
				changedFields.push(
					`lotSize: ${existingIpo.lotSize} -> ${item.lotSize}`,
				);
			}

			if (
				item.issueSize !== null &&
				item.issueSize > 0 &&
				Number(existingIpo.issueSize ?? 0) !== Number(item.issueSize)
			) {
				updates.issueSize = item.issueSize;
				changedFields.push(
					`issueSize: ${existingIpo.issueSize ?? "null"} -> ${item.issueSize}`,
				);
			}

			if (
				item.hasRealOpenDate !== false &&
				item.openDate &&
				existingIpo.openDate !== item.openDate
			) {
				updates.openDate = item.openDate;
				changedFields.push(
					`openDate: ${existingIpo.openDate} -> ${item.openDate}`,
				);
			}

			if (
				item.hasRealCloseDate !== false &&
				item.closeDate &&
				existingIpo.closeDate !== item.closeDate
			) {
				updates.closeDate = item.closeDate;
				changedFields.push(
					`closeDate: ${existingIpo.closeDate} -> ${item.closeDate}`,
				);
			}

			if (
				item.allotmentDate !== null &&
				existingIpo.allotmentDate !== item.allotmentDate
			) {
				updates.allotmentDate = item.allotmentDate;
				changedFields.push(
					`allotmentDate: ${existingIpo.allotmentDate ?? "null"} -> ${item.allotmentDate}`,
				);
			}

			if (
				item.listingDate !== null &&
				existingIpo.listingDate !== item.listingDate
			) {
				updates.listingDate = item.listingDate;
				changedFields.push(
					`listingDate: ${existingIpo.listingDate ?? "null"} -> ${item.listingDate}`,
				);
			}

			if (
				normStr(item.leadManagers) !== null &&
				normStr(existingIpo.leadManagers) !== normStr(item.leadManagers)
			) {
				updates.leadManagers = normStr(item.leadManagers);
				changedFields.push("leadManagers");
			}

			if (
				normStr(item.registrar) !== null &&
				normStr(existingIpo.registrar) !== normStr(item.registrar)
			) {
				updates.registrar = normStr(item.registrar);
				changedFields.push(
					`registrar: "${existingIpo.registrar ?? "null"}" -> "${item.registrar}"`,
				);
			}

			if (
				normStr(item.registrarUrl) !== null &&
				normStr(existingIpo.registrarUrl) !== normStr(item.registrarUrl)
			) {
				updates.registrarUrl = normStr(item.registrarUrl);
				changedFields.push("registrarUrl");
			}

			if (changedFields.length > 0) {
				await existingIpo.update(updates);
				log(
					`[DB] ✓ Updated existing IPO: "${item.companyName}" (ID: ${existingIpo.id}) | Changes: [${changedFields.join(", ")}]`,
				);
				updated++;
			} else {
				log(
					`[DB] - No changes for existing IPO: "${item.companyName}" (ID: ${existingIpo.id})`,
				);
				unchanged++;
			}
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
			log(
				`[DB] ✓ Inserted new UPCOMING IPO: "${item.companyName}" (ID: ${created.id})`,
			);
			inserted++;
		}
	}

	return { inserted, updated, unchanged, total: iposData.length };
}

// ============================================================================
// 4. Main Scheduler Handler: fetchUpcomingIpos
// ============================================================================
export async function fetchUpcomingIposHandler(context: TaskContext) {
	if (!ENABLE_IPO_PREMIUM_FEATURES && !context?.payload?.force) {
		context.log("Skipping fetchUpcomingIpos: ipopremium features are temporarily disabled.");
		return {
			success: true,
			skipped: true,
			reason: "IPO_PREMIUM_DISABLED",
		};
	}
	context.log("Starting fetchUpcomingIpos scheduler execution...");

	// 1. Fetch provider site URL from configurations table
	const config = await Configuration.findOne({
		where: {
			referenceCode: "IPO_DETAILS_PROVIDER",
			isActive: true,
		},
	});

	const providerUrl = config?.value || "https://www.ipopremium.in";
	context.log(
		`Using IPO details provider URL from configuration: "${providerUrl}"`,
	);

	// 2. Fetch upcoming IPOs using provider function (currently IPO Premium)
	const forceVersion = Boolean(context?.payload?.force);
	const scrapedIpos = await fetchFromIpoPremium(providerUrl, context.log, {
		forceVersion,
	});

	if (scrapedIpos.length === 0) {
		context.log("No upcoming IPOs found to store.");
		return {
			success: true,
			providerUrl,
			fetchedCount: 0,
			insertedCount: 0,
			updatedCount: 0,
			unchangedCount: 0,
		};
	}

	// 3. Persist fetched upcoming IPOs to PostgreSQL using common function
	const dbResult = await saveUpcomingIposToDb(scrapedIpos, context.log);

	context.log(
		`Completed fetchUpcomingIpos: ${dbResult.inserted} inserted, ${dbResult.updated} updated, ${dbResult.unchanged} unchanged (Total: ${dbResult.total})`,
	);

	return {
		success: true,
		providerUrl,
		fetchedCount: scrapedIpos.length,
		insertedCount: dbResult.inserted,
		updatedCount: dbResult.updated,
		unchangedCount: dbResult.unchanged,
		items: scrapedIpos.map((i) => ({
			companyName: i.companyName,
			symbol: i.symbol,
			ipoType: i.ipoType,
			dates: `${i.openDate} to ${i.closeDate}`,
		})),
	};
}
