import { IpoApplication } from "../modules/applications/application.model.js";
import { configurationService } from "../modules/configurations/configuration.service.js";
import { Ipo } from "../modules/ipos/ipo.model.js";
import { LookupDetail } from "../modules/lookups/lookup-detail.model.js";
import { Lookup } from "../modules/lookups/lookup.model.js";
import { lookupService } from "../modules/lookups/lookup.service.js";
import { RegistrarFactory } from "../modules/registrars/registrar.factory.js";
import type { TaskContext } from "./types.js";

// ============================================================================
// Dispatcher: Check registrar declaration using RegistrarFactory providers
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
	let identifier = registrarText;
	try {
		const resolved = await configurationService.resolveRegistrarFromConfig(registrarText);
		if (resolved) {
			identifier =
				resolved.url && RegistrarFactory.identifyRegistrar(resolved.url) !== "OTHER"
					? resolved.url
					: resolved.name && RegistrarFactory.identifyRegistrar(resolved.name) !== "OTHER"
						? resolved.name
						: resolved.url || resolved.name || registrarText;
		}
	} catch {
		// Fallback to raw registrarText if configuration lookup fails
	}

	const type = RegistrarFactory.identifyRegistrar(identifier);
	if (type === "OTHER") {
		return {
			success: false,
			isDeclared: false,
			registrarType: "UNSUPPORTED",
			error: `Unsupported registrar: ${registrarText}`,
		};
	}

	try {
		const provider = RegistrarFactory.getProvider(identifier);
		let check = await provider.isAllotmentDeclared(companyName);
		if (!check.isDeclared && symbol) {
			const symbolCheck = await provider.isAllotmentDeclared(symbol);
			if (symbolCheck.isDeclared) check = symbolCheck;
		}
		return {
			success: true,
			isDeclared: check.isDeclared,
			registrarType: provider.registrarType,
			matchedName: check.matchedIpo?.name,
		};
	} catch (err) {
		return {
			success: false,
			isDeclared: false,
			registrarType: type,
			error: err instanceof Error ? err.message : String(err),
		};
	}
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
