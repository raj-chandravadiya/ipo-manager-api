import { Op } from "sequelize";
import { AppError } from "../../common/errors/app-error.js";
import { IpoApplication } from "../applications/application.model.js";
import { DematAccount } from "../demat-accounts/demat-account.model.js";
import { Ipo } from "../ipos/ipo.model.js";
import { LookupDetail } from "../lookups/lookup-detail.model.js";
import { lookupService } from "../lookups/lookup.service.js";
import { RegistrarFactory } from "../registrars/registrar.factory.js";
import { AllotmentCheck } from "./allotment-check.model.js";
import type {
	AllotmentCheckResponse,
	IpoDeclarationResult,
} from "./allotment.types.js";

export class AllotmentService {
	/**
	 * Checks whether the allotment for an IPO has been officially announced/declared by the registrar.
	 * Updates IPO master record if declaration is confirmed.
	 */
	async checkIpoAllotmentDeclaration(
		ipoId: number,
	): Promise<IpoDeclarationResult> {
		const ipo = await Ipo.findByPk(ipoId);
		if (!ipo) {
			throw AppError.notFound(`IPO with ID '${ipoId}' not found`);
		}

		const registrarIdentifier = ipo.registrar || ipo.registrarUrl;
		if (!registrarIdentifier) {
			throw AppError.badRequest(
				`IPO "${ipo.companyName}" does not have a registrar configured`,
				"MISSING_REGISTRAR",
			);
		}

		const provider = RegistrarFactory.getProvider(registrarIdentifier);
		const { isDeclared, matchedIpo } = await provider.isAllotmentDeclared(
			ipo.companyName,
		);

		const now = new Date();
		if (isDeclared && !ipo.isAllotmentDeclared) {
			const allottedStatusId = await lookupService.getDetailId(
				"IPO_STATUS",
				"ALLOTTED",
			);
			await ipo.update({
				isAllotmentDeclared: true,
				allotmentDeclaredAt: now,
				statusId: allottedStatusId,
			});

			// Update all PENDING applications for this IPO to ALLOTMENT
			try {
				const appPendingStatusId = await lookupService.getDetailId(
					"APPLICATION_STATUS",
					"PENDING",
				);
				const appAllotmentStatusId = await lookupService.getDetailId(
					"APPLICATION_STATUS",
					"ALLOTMENT",
				);
				await IpoApplication.update(
					{ statusId: appAllotmentStatusId },
					{
						where: {
							ipoId: ipo.id,
							statusId: appPendingStatusId,
						},
					},
				);
			} catch {
				// Continue gracefully if lookup resolution or update fails
			}
		}

		return {
			ipoId: ipo.id,
			companyName: ipo.companyName,
			registrar: ipo.registrar,
			isAllotmentDeclared: isDeclared || ipo.isAllotmentDeclared,
			allotmentDeclaredAt: ipo.allotmentDeclaredAt
				? ipo.allotmentDeclaredAt.toISOString()
				: isDeclared
					? now.toISOString()
					: null,
			checkedAt: now.toISOString(),
			message: isDeclared
				? `Allotment is officially declared for "${ipo.companyName}" on ${provider.registrarType} (matched: "${matchedIpo?.name || ipo.companyName}").`
				: `Allotment for "${ipo.companyName}" has not been announced yet on ${provider.registrarType}.`,
		};
	}

	/**
	 * Checks allotment status for a given PAN and IPO.
	 * Priority:
	 * 1. Check in database first (both allotment cache and existing resolved applications).
	 * 2. If not previously checked/resolved in DB, query registrar portal live and update DB cache & applications.
	 */
	async checkPanAllotment(
		ipoId: number,
		rawPan: string,
	): Promise<AllotmentCheckResponse> {
		const pan = rawPan.trim().toUpperCase();

		const ipo = await Ipo.findByPk(ipoId);
		if (!ipo) {
			throw AppError.notFound(`IPO with ID '${ipoId}' not found`);
		}

		// =========================================================================
		// STEP 1: CHECK DATABASE FIRST (Smart Cache & Application Lookup)
		// =========================================================================
		// 1A. Check dedicated allotment_checks cache table
		const cachedCheck = await AllotmentCheck.findOne({
			where: {
				ipoId,
				panNumber: pan,
			},
		});

		if (
			cachedCheck &&
			(cachedCheck.status === "ALLOTTED" ||
				cachedCheck.status === "NOT_ALLOTTED" ||
				cachedCheck.status === "NOT_FOUND")
		) {
			return {
				ipoId: ipo.id,
				ipoName: ipo.companyName,
				pan,
				registrar: ipo.registrar,
				isAllotmentDeclared: ipo.isAllotmentDeclared,
				status: cachedCheck.status as "ALLOTTED" | "NOT_ALLOTTED" | "NOT_FOUND",
				sharesApplied: cachedCheck.sharesApplied,
				sharesAllotted: cachedCheck.sharesAllotted,
				applicantName: cachedCheck.applicantName,
				applicationNumber: cachedCheck.applicationNumber,
				source: "DATABASE_CACHE",
				checkedAt: cachedCheck.updatedAt.toISOString(),
				message:
					cachedCheck.status === "ALLOTTED"
						? `Successfully allotted ${cachedCheck.sharesAllotted} shares (Retrieved from Database).`
						: cachedCheck.status === "NOT_ALLOTTED"
							? "No shares allotted for this application (Retrieved from Database)."
							: "Record not found for this PAN (Retrieved from Database).",
			};
		}

		// 1B. Check user applications in ipo_applications table
		const existingApp = await IpoApplication.findOne({
			where: {
				ipoId,
				[Op.or]: [
					{ panNumber: pan },
					{ "$dematAccount.pan_number$": pan },
				],
			},
			include: [
				{ model: DematAccount, as: "dematAccount" },
				{ model: LookupDetail, as: "status" },
			],
		});

		if (
			existingApp?.status?.code &&
			(existingApp.status.code === "ALLOTTED" ||
				existingApp.status.code === "NOT_ALLOTTED" ||
				existingApp.status.code === "PARTIALLY_ALLOTTED" ||
				(existingApp.sharesAllotted || 0) > 0)
		) {
			const status =
				(existingApp.sharesAllotted || 0) > 0 ? "ALLOTTED" : "NOT_ALLOTTED";

			return {
				ipoId: ipo.id,
				ipoName: ipo.companyName,
				pan,
				registrar: ipo.registrar,
				isAllotmentDeclared: ipo.isAllotmentDeclared,
				status,
				sharesApplied: existingApp.sharesApplied,
				sharesAllotted: existingApp.sharesAllotted || 0,
				applicantName: existingApp.dematAccount?.holderName,
				source: "DATABASE_APPLICATION",
				checkedAt: existingApp.updatedAt.toISOString(),
				message:
					status === "ALLOTTED"
						? `Successfully allotted ${existingApp.sharesAllotted} shares (Retrieved from Application DB).`
						: "No shares allotted for this application (Retrieved from Application DB).",
			};
		}

		// =========================================================================
		// STEP 2: NOT RESOLVED IN DB -> FETCH LIVE FROM REGISTRAR'S SITE
		// =========================================================================
		const registrarIdentifier = ipo.registrar || ipo.registrarUrl;
		if (!registrarIdentifier) {
			throw AppError.badRequest(
				`IPO "${ipo.companyName}" does not have a registrar configured`,
				"MISSING_REGISTRAR",
			);
		}

		const provider = RegistrarFactory.getProvider(registrarIdentifier);

		// 2A. Check whether registrar has declared allotment for this IPO
		const declaration = await provider.isAllotmentDeclared(ipo.companyName);
		if (!declaration.isDeclared) {
			return {
				ipoId: ipo.id,
				ipoName: ipo.companyName,
				pan,
				registrar: ipo.registrar,
				isAllotmentDeclared: false,
				status: "NOT_DECLARED",
				sharesApplied: existingApp?.sharesApplied || 0,
				sharesAllotted: 0,
				source: "REGISTRAR",
				checkedAt: new Date().toISOString(),
				message: `Allotment for "${ipo.companyName}" has not been announced yet on ${provider.registrarType}.`,
			};
		}

		// Mark IPO as declared if not already marked
		if (!ipo.isAllotmentDeclared) {
			const allottedStatusId = await lookupService.getDetailId(
				"IPO_STATUS",
				"ALLOTTED",
			);
			await ipo.update({
				isAllotmentDeclared: true,
				allotmentDeclaredAt: new Date(),
				statusId: allottedStatusId,
			});
		}

		// 2B. Query registrar portal by PAN
		const registrarResult = await provider.checkAllotmentByPan(
			ipo.companyName,
			pan,
		);

		if (registrarResult.status === "ERROR") {
			throw AppError.internal(
				registrarResult.rawMessage ||
					"Failed to query registrar allotment portal",
			);
		}

		if (registrarResult.status === "NOT_FOUND") {
			const applicantName =
				registrarResult.applicantName?.trim() ||
				existingApp?.dematAccount?.holderName?.trim() ||
				null;

			await AllotmentCheck.upsert({
				ipoId: ipo.id,
				panNumber: pan,
				applicantName,
				applicationNumber: null,
				sharesApplied: existingApp?.sharesApplied || 0,
				sharesAllotted: 0,
				status: "NOT_FOUND",
				source: "REGISTRAR",
				checkedAt: new Date(),
			});

			return {
				ipoId: ipo.id,
				ipoName: ipo.companyName,
				pan,
				registrar: ipo.registrar,
				isAllotmentDeclared: true,
				status: "NOT_FOUND",
				sharesApplied: existingApp?.sharesApplied || 0,
				sharesAllotted: 0,
				applicantName,
				applicationNumber: null,
				dpidClientId: null,
				source: "REGISTRAR",
				checkedAt: new Date().toISOString(),
				message:
					registrarResult.rawMessage ||
					"No application record found for the provided PAN with the registrar.",
			};
		}

		const sharesApplied =
			registrarResult.sharesApplied || existingApp?.sharesApplied || 0;
		const sharesAllotted = registrarResult.sharesAllotted || 0;
		const finalStatus: "ALLOTTED" | "NOT_ALLOTTED" =
			sharesAllotted > 0 ? "ALLOTTED" : "NOT_ALLOTTED";

		const applicantName =
			registrarResult.applicantName?.trim() ||
			existingApp?.dematAccount?.holderName?.trim() ||
			null;

		let applicationNumber: string | null = null;
		if (
			registrarResult.applicationNumber &&
			registrarResult.applicationNumber.trim() !== "" &&
			registrarResult.applicationNumber.trim() !== "-" &&
			registrarResult.applicationNumber.trim() !== "0"
		) {
			applicationNumber = registrarResult.applicationNumber.trim();
		}

		// 2C. Update or Insert into allotment_checks table for future instant DB cache (ONLY for ALLOTTED / NOT_ALLOTTED)
		await AllotmentCheck.upsert({
			ipoId: ipo.id,
			panNumber: pan,
			applicantName,
			applicationNumber,
			sharesApplied,
			sharesAllotted,
			status: finalStatus,
			source: "REGISTRAR",
			checkedAt: new Date(),
		});

		// 2D. If an application exists in DB, update its allotment status, amounts, and refund details
		if (existingApp) {
			await this.updateApplicationWithAllotment(
				existingApp,
				ipo,
				sharesAllotted,
				sharesApplied,
			);
		}

		return {
			ipoId: ipo.id,
			ipoName: ipo.companyName,
			pan,
			registrar: ipo.registrar,
			isAllotmentDeclared: true,
			status: finalStatus,
			sharesApplied,
			sharesAllotted,
			applicantName,
			applicationNumber,
			dpidClientId: registrarResult.dpidClientId || null,
			source: "REGISTRAR",
			checkedAt: new Date().toISOString(),
			message:
				finalStatus === "ALLOTTED"
					? `Successfully allotted ${sharesAllotted} shares.`
					: "No shares allotted for this application.",
		};
	}

	/**
	 * Checks allotment for a specific user application by ID.
	 */
	async checkApplicationAllotment(
		applicationId: number,
		userId?: number,
	): Promise<AllotmentCheckResponse> {
		const app = await IpoApplication.findByPk(applicationId, {
			include: [
				{ model: DematAccount, as: "dematAccount" },
				{ model: Ipo, as: "ipo" },
				{ model: LookupDetail, as: "status" },
			],
		});

		if (!app) {
			throw AppError.notFound(
				`Application with ID '${applicationId}' not found`,
			);
		}

		if (userId && app.userId !== userId) {
			throw AppError.forbidden(
				"You are not authorized to view this application",
			);
		}

		const pan = (app.panNumber || app.dematAccount?.panNumber || "").trim().toUpperCase();
		if (!pan) {
			throw AppError.badRequest(
				"Could not determine PAN for this application. Ensure Demat Account has a valid PAN.",
				"MISSING_PAN",
			);
		}

		return this.checkPanAllotment(app.ipoId, pan);
	}

	/**
	 * Helper to update application record post-allotment discovery.
	 */
	private async updateApplicationWithAllotment(
		app: IpoApplication,
		ipo: Ipo,
		sharesAllotted: number,
		_sharesApplied?: number,
	): Promise<void> {
		const allottedAmount = Number((sharesAllotted * ipo.maxPrice).toFixed(2));
		const refundAmount = Math.max(
			0,
			Number((app.appliedAmount - allottedAmount).toFixed(2)),
		);

		const updatePayload: Partial<IpoApplication> = {
			sharesAllotted,
			allottedAmount,
			refundAmount,
		};

		const currentCode = app.status?.code;
		if (!currentCode || currentCode === "PENDING") {
			updatePayload.statusId = await lookupService.getDetailId(
				"APPLICATION_STATUS",
				"ALLOTMENT",
			);
		}

		await app.update(updatePayload);
	}
}

export const allotmentService = new AllotmentService();
