import * as cheerio from "cheerio";
import { IpoApplication } from "../modules/applications/application.model.js";
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";
import { lookupService } from "../modules/lookups/lookup.service.js";
import type { TaskContext } from "./types.js";

// ============================================================================
// Helper: Clean company name for fuzzy matching dropdown values
// ============================================================================
function cleanName(name: string): string {
	return (name || "")
		.toLowerCase()
		.replace(/-?\s*ipo/gi, "")
		.replace(/\b(limited|ltd|pvt|private|corporation|corp|india)\b/gi, "")
		.replace(/[^a-z0-9]/g, "")
		.trim();
}

// ============================================================================
// Registrar 1: Link Intime (MUFG) Portal Scraper
// ============================================================================
async function checkLinkIntime(
	searchName: string,
): Promise<{
	success: boolean;
	isDeclared: boolean;
	matchedName?: string;
	error?: string;
}> {
	try {
		const res = await fetch(
			"https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/GetDetails",
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json; charset=utf-8",
					"User-Agent":
						"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
					Origin: "https://in.mpms.mufg.com",
					Referer: "https://in.mpms.mufg.com/Initial_Offer/public-issues.html",
				},
				body: "{}",
			},
		);

		if (!res.ok) {
			return { success: false, isDeclared: false, error: `HTTP ${res.status}` };
		}

		const data = (await res.json()) as { d?: string };
		if (!data.d) {
			return { success: true, isDeclared: false };
		}

		const $ = cheerio.load(data.d, { xmlMode: true });
		const target = cleanName(searchName);
		let matchedName: string | undefined;

		$("Table").each((_, el) => {
			const name = $(el).find("companyname").text().trim();
			if (name) {
				const cleaned = cleanName(name);
				if (target && (cleaned.includes(target) || target.includes(cleaned))) {
					matchedName = name;
				}
			}
		});

		return {
			success: true,
			isDeclared: Boolean(matchedName),
			matchedName,
		};
	} catch (err) {
		return {
			success: false,
			isDeclared: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

// ============================================================================
// Registrar 2: KFintech Portal Scraper
// ============================================================================
async function checkKfintech(
	searchName: string,
): Promise<{
	success: boolean;
	isDeclared: boolean;
	matchedName?: string;
	error?: string;
}> {
	try {
		const homeRes = await fetch("https://ipostatus.kfintech.com/", {
			headers: {
				"User-Agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
			},
		});

		if (!homeRes.ok) {
			return {
				success: false,
				isDeclared: false,
				error: `HTTP ${homeRes.status}`,
			};
		}

		const html = await homeRes.text();
		const scriptMatch =
			html.match(/src="(\.\/static\/js\/main\.[a-f0-9]+\.js)"/i) ||
			html.match(/src="([^"]+main\.[a-f0-9]+\.js)"/i);

		if (!scriptMatch || !scriptMatch[1]) {
			return {
				success: false,
				isDeclared: false,
				error: "KFintech main script not found",
			};
		}

		const jsUrl = new URL(
			scriptMatch[1],
			"https://ipostatus.kfintech.com/",
		).toString();
		const jsRes = await fetch(jsUrl, {
			headers: {
				"User-Agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
			},
		});

		const js = await jsRes.text();
		const match = js.match(/JSON\.parse\('(\[\{.*?\}\])'\)/);
		if (!match || !match[1]) {
			return {
				success: false,
				isDeclared: false,
				error: "No active IPO list in KFintech bundle",
			};
		}

		const rawList = JSON.parse(match[1]) as Array<{
			clientId: string;
			name: string;
		}>;
		const target = cleanName(searchName);
		let matchedName: string | undefined;

		for (const item of rawList) {
			const cleaned = cleanName(item.name);
			if (target && (cleaned.includes(target) || target.includes(cleaned))) {
				matchedName = item.name;
				break;
			}
		}

		return {
			success: true,
			isDeclared: Boolean(matchedName),
			matchedName,
		};
	} catch (err) {
		return {
			success: false,
			isDeclared: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

// ============================================================================
// Registrar 3: Bigshare Online Portal Scraper
// ============================================================================
async function checkBigshare(
	searchName: string,
): Promise<{
	success: boolean;
	isDeclared: boolean;
	matchedName?: string;
	error?: string;
}> {
	try {
		const res = await fetch("https://ipo.bigshareonline.com/IPO_Status.html", {
			headers: {
				"User-Agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
			},
		});

		if (!res.ok) {
			return { success: false, isDeclared: false, error: `HTTP ${res.status}` };
		}

		const html = await res.text();
		const $ = cheerio.load(html);
		const target = cleanName(searchName);
		let matchedName: string | undefined;

		$("#ddlCompany option").each((_, el) => {
			const text = $(el).text().trim();
			const val = $(el).val()?.toString().trim();
			if (val && val !== "0" && val !== "-1" && !text.includes("--Select")) {
				const cleaned = cleanName(text);
				if (target && (cleaned.includes(target) || target.includes(cleaned))) {
					matchedName = text;
				}
			}
		});

		return {
			success: true,
			isDeclared: Boolean(matchedName),
			matchedName,
		};
	} catch (err) {
		return {
			success: false,
			isDeclared: false,
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

// ============================================================================
// Dispatcher: Check registrar dropdown based on registrar name/URL
// ============================================================================
async function checkRegistrarDropdown(
	registrarText: string,
	companyName: string,
	symbol?: string | null,
): Promise<{
	success: boolean;
	isDeclared: boolean;
	registrarType: string;
	matchedName?: string;
	error?: string;
}> {
	const text = (registrarText || "").toLowerCase();

	if (
		text.includes("link intime") ||
		text.includes("linkintime") ||
		text.includes("mufg") ||
		text.includes("mpms.mufg")
	) {
		// Try matching by companyName first, fallback to symbol
		let res = await checkLinkIntime(companyName);
		if (!res.isDeclared && symbol) {
			const symbolRes = await checkLinkIntime(symbol);
			if (symbolRes.isDeclared) res = symbolRes;
		}
		return { ...res, registrarType: "Link Intime (MUFG)" };
	}

	if (
		text.includes("kfin") ||
		text.includes("kfintech") ||
		text.includes("karvy") ||
		text.includes("ipostatus.kfintech")
	) {
		let res = await checkKfintech(companyName);
		if (!res.isDeclared && symbol) {
			const symbolRes = await checkKfintech(symbol);
			if (symbolRes.isDeclared) res = symbolRes;
		}
		return { ...res, registrarType: "KFintech" };
	}

	if (text.includes("bigshare") || text.includes("bigshareonline")) {
		let res = await checkBigshare(companyName);
		if (!res.isDeclared && symbol) {
			const symbolRes = await checkBigshare(symbol);
			if (symbolRes.isDeclared) res = symbolRes;
		}
		return { ...res, registrarType: "Bigshare" };
	}

	return {
		success: false,
		isDeclared: false,
		registrarType: "UNSUPPORTED",
		error: `Unsupported registrar: ${registrarText}`,
	};
}

// ============================================================================
// Main Scheduler Handler: checkAllotmentOutStatus
// ============================================================================
export async function checkAllotmentOutStatusHandler(context: TaskContext) {
	context.log("Running checkAllotmentOutStatus scheduler...");

	// Resolve CLOSED and ALLOTTED status IDs from lookup_details for IPO_STATUS
	let closedStatusId = 7;
	let allottedStatusId = 8;

	try {
		closedStatusId = await lookupService.getDetailId("IPO_STATUS", "CLOSED");
	} catch {
		const closedDetail = await LookupDetail.findOne({
			include: [{ model: Lookup, as: "lookup", where: { code: "IPO_STATUS" } }],
			where: { code: "CLOSED" },
		});
		if (closedDetail) closedStatusId = Number(closedDetail.id);
	}

	try {
		allottedStatusId = await lookupService.getDetailId(
			"IPO_STATUS",
			"ALLOTTED",
		);
	} catch {
		const allottedDetail = await LookupDetail.findOne({
			include: [{ model: Lookup, as: "lookup", where: { code: "IPO_STATUS" } }],
			where: { code: "ALLOTTED" },
		});
		if (allottedDetail) allottedStatusId = Number(allottedDetail.id);
	}

	// Resolve PENDING and ALLOTMENT status IDs from lookup_details for APPLICATION_STATUS
	let appPendingStatusId = 1;
	let appAllotmentStatusId = 2;

	try {
		appPendingStatusId = await lookupService.getDetailId(
			"APPLICATION_STATUS",
			"PENDING",
		);
	} catch {
		const appPendingDetail = await LookupDetail.findOne({
			include: [
				{ model: Lookup, as: "lookup", where: { code: "APPLICATION_STATUS" } },
			],
			where: { code: "PENDING" },
		});
		if (appPendingDetail) appPendingStatusId = appPendingDetail.id;
	}

	try {
		appAllotmentStatusId = await lookupService.getDetailId(
			"APPLICATION_STATUS",
			"ALLOTMENT",
		);
	} catch {
		const appAllotmentDetail = await LookupDetail.findOne({
			include: [
				{ model: Lookup, as: "lookup", where: { code: "APPLICATION_STATUS" } },
			],
			where: { code: "ALLOTMENT" },
		});
		if (appAllotmentDetail) appAllotmentStatusId = appAllotmentDetail.id;
	}

	// Step 1: Fetch all CLOSED IPOs regardless of allotmentDate so late-night/delayed declarations are still caught
	const currentDate = new Date().toLocaleDateString("en-CA", {
		timeZone: "Asia/Kolkata",
	}); // YYYY-MM-DD
	context.log("Fetching all CLOSED IPOs to check allotment declaration status...");

	const ipos = await Ipo.findAll({
		where: {
			statusId: closedStatusId,
		},
		include: [{ model: LookupDetail, as: "status" }],
		order: [
			["closeDate", "ASC"],
			["id", "ASC"],
		],
	});

	if (ipos.length === 0) {
		context.log("No CLOSED IPOs found. Nothing to process.");
		return {
			success: true,
			currentDate,
			totalIpos: 0,
			totalApplicationsUpdated: 0,
			message: "No CLOSED IPOs found to check for allotment declaration.",
		};
	}

	context.log(
		`Found ${ipos.length} CLOSED IPO(s) to check for allotment declaration.`,
	);

	let totalApplicationsUpdated = 0;
	const results: Array<{
		ipoId: number;
		companyName: string;
		action:
			| "EXITED_ALLOTTED"
			| "ALLOTMENT_DECLARED"
			| "AWAITING"
			| "SKIPPED_NO_REGISTRAR"
			| "ERROR";
		details?: string;
		updatedApplications?: number;
	}> = [];

	// Step 2: with all returned IPOs do loop for all
	for (const ipo of ipos) {
		// Step 3: in loop check weather this IPO status is alloted or not if alloted then exit from loop
		const isAllotted =
			ipo.statusId === allottedStatusId ||
			ipo.status?.code === "ALLOTTED" ||
			ipo.isAllotmentDeclared === true;

		if (isAllotted) {
			// Check if there are any remaining PENDING applications for this already-allotted IPO
			const pendingApps = await IpoApplication.findAll({
				where: {
					ipoId: ipo.id,
					statusId: appPendingStatusId,
				},
			});

			let updatedApps = 0;
			if (pendingApps.length > 0) {
				const [affected] = await IpoApplication.update(
					{ statusId: appAllotmentStatusId },
					{
						where: {
							ipoId: ipo.id,
							statusId: appPendingStatusId,
						},
					},
				);
				updatedApps = affected;
				totalApplicationsUpdated += updatedApps;
				context.log(
					`IPO "${ipo.companyName}" was already ALLOTTED. Updated ${updatedApps} pending application(s) to ALLOTMENT.`,
				);
			}

			context.log(
				`IPO "${ipo.companyName}" (ID: ${ipo.id}) status is already ALLOTTED. Exiting loop for this IPO.`,
			);
			results.push({
				ipoId: ipo.id,
				companyName: ipo.companyName,
				action: "EXITED_ALLOTTED",
				details: `IPO is already marked as ALLOTTED.${updatedApps > 0 ? ` Updated ${updatedApps} pending application(s) to ALLOTMENT.` : ""} Exited loop for this IPO.`,
				updatedApplications: updatedApps,
			});
			continue;
		}

		// Step 4: if status is not ALLOTED then for that IPO check its registrar for IPO is in drop down or not
		const registrarInfo = ipo.registrar || ipo.registrarUrl;
		if (!registrarInfo) {
			context.log(`IPO "${ipo.companyName}" has no registrar info. Skipping.`);
			results.push({
				ipoId: ipo.id,
				companyName: ipo.companyName,
				action: "SKIPPED_NO_REGISTRAR",
				details: "No registrar or registrar URL on IPO record.",
			});
			continue;
		}

		context.log(
			`Checking registrar dropdown for "${ipo.companyName}" via registrar "${registrarInfo}"...`,
		);
		const checkResult = await checkRegistrarDropdown(
			registrarInfo,
			ipo.companyName,
			ipo.symbol,
		);

		if (!checkResult.success && checkResult.registrarType === "UNSUPPORTED") {
			context.log(
				`Registrar "${registrarInfo}" is not supported for automated dropdown scraping.`,
			);
			results.push({
				ipoId: ipo.id,
				companyName: ipo.companyName,
				action: "SKIPPED_NO_REGISTRAR",
				details: checkResult.error,
			});
			continue;
		}

		if (!checkResult.success && checkResult.error) {
			context.log(
				`Error checking registrar for "${ipo.companyName}": ${checkResult.error}`,
			);
			results.push({
				ipoId: ipo.id,
				companyName: ipo.companyName,
				action: "ERROR",
				details: checkResult.error,
			});
			continue;
		}

		// If dropdown has IPO name then make IPO status ALLOTED and change "is_allotment_declared", "allotment_declared_at"
		if (checkResult.isDeclared) {
			context.log(
				`✓ IPO "${ipo.companyName}" found in ${checkResult.registrarType} dropdown ("${checkResult.matchedName}"). Making status ALLOTTED!`,
			);

			// 1. First update IPO status
			ipo.statusId = allottedStatusId;
			ipo.isAllotmentDeclared = true;
			ipo.allotmentDeclaredAt = new Date();
			await ipo.save();

			// 2. Fetch all applications which belong to this ipo_id and whose status is PENDING
			const pendingApplications = await IpoApplication.findAll({
				where: {
					ipoId: ipo.id,
					statusId: appPendingStatusId,
				},
			});

			context.log(
				`Found ${pendingApplications.length} PENDING application(s) for IPO "${ipo.companyName}" (ID: ${ipo.id}). Updating status to ALLOTMENT...`,
			);

			// 3. Update the status to ALLOTMENT for all these ipo_applications
			let updatedApplicationsCount = 0;
			if (pendingApplications.length > 0) {
				const [affectedCount] = await IpoApplication.update(
					{ statusId: appAllotmentStatusId },
					{
						where: {
							ipoId: ipo.id,
							statusId: appPendingStatusId,
						},
					},
				);
				updatedApplicationsCount = affectedCount;
				totalApplicationsUpdated += updatedApplicationsCount;
				context.log(
					`✓ Successfully updated ${updatedApplicationsCount} application(s) from PENDING to ALLOTMENT for IPO "${ipo.companyName}".`,
				);
			}

			results.push({
				ipoId: ipo.id,
				companyName: ipo.companyName,
				action: "ALLOTMENT_DECLARED",
				details: `Allotment declared on ${checkResult.registrarType}. Dropdown entry: "${checkResult.matchedName}". Status changed to ALLOTTED. Updated ${updatedApplicationsCount} application(s) from PENDING to ALLOTMENT.`,
				updatedApplications: updatedApplicationsCount,
			});
		} else {
			context.log(
				`IPO "${ipo.companyName}" not in ${checkResult.registrarType} dropdown yet. Allotment still awaiting.`,
			);
			results.push({
				ipoId: ipo.id,
				companyName: ipo.companyName,
				action: "AWAITING",
				details: `Not found in ${checkResult.registrarType} dropdown. Allotment is still awaiting.`,
			});
		}
	}

	return {
		success: true,
		currentDate,
		totalIposChecked: ipos.length,
		totalApplicationsUpdated,
		results,
	};
}
