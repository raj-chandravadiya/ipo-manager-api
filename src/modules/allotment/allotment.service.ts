import { Op } from 'sequelize';
import { AppError } from '../../common/errors/app-error.js';
import { IpoApplication } from '../applications/application.model.js';
import { configurationService } from '../configurations/configuration.service.js';
import { DematAccount } from '../demat-accounts/demat-account.model.js';
import { Ipo } from '../ipos/ipo.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { lookupService } from '../lookups/lookup.service.js';
import { RegistrarFactory } from '../registrars/registrar.factory.js';
import { AllotmentCheck } from './allotment-check.model.js';
import type {
  AllotmentCheckResponse,
  AllotmentCheckResultStatus,
  IpoDeclarationResult,
} from './allotment.types.js';

export class AllotmentService {
  /**
   * Parses either numeric ID (e.g. 14 / "14") or reference code (e.g. "APP-0014").
   */
  private parseApplicationNumber(raw: string | number): number {
    if (typeof raw === 'number') {
      if (Number.isInteger(raw) && raw > 0) return raw;
      throw AppError.badRequest('Invalid application number', 'INVALID_APPLICATION_NUMBER');
    }

    const cleaned = raw.trim().toUpperCase().replace(/^APP-/, '');
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isInteger(parsed) || parsed <= 0 || String(parsed) !== cleaned.replace(/^0+/, '')) {
      throw AppError.badRequest(
        `Invalid application number '${raw}'. Expected ID or APP-XXXX format.`,
        'INVALID_APPLICATION_NUMBER',
      );
    }
    return parsed;
  }

  /**
   * Resolves the linked registrar name and URL for an IPO (combining DB fields and configurations table).
   */
  private async resolveRegistrarDetails(ipo: Ipo): Promise<{
    registrarName: string | null;
    registrarUrl: string | null;
    identifierForFactory: string | null;
  }> {
    let registrarName = ipo.registrar || null;
    let registrarUrl = ipo.registrarUrl || null;

    if (registrarName || registrarUrl) {
      const resolved = await configurationService.resolveRegistrarFromConfig(
        registrarName || registrarUrl,
      );
      if (resolved) {
        registrarName = resolved.name || registrarName;
        registrarUrl = resolved.url || registrarUrl;
      }
    }

    // Prefer registrarUrl when RegistrarFactory identifies a supported provider URL, otherwise registrarName
    const identifierForFactory =
      registrarUrl && RegistrarFactory.identifyRegistrar(registrarUrl) !== 'OTHER'
        ? registrarUrl
        : registrarName && RegistrarFactory.identifyRegistrar(registrarName) !== 'OTHER'
          ? registrarName
          : registrarUrl || registrarName;

    return { registrarName, registrarUrl, identifierForFactory };
  }

  /**
   * Checks whether the allotment for an IPO has been officially announced/declared by the registrar.
   * Updates IPO master record if declaration is confirmed.
   */
  async checkIpoAllotmentDeclaration(ipoId: number): Promise<IpoDeclarationResult> {
    const ipo = await Ipo.findByPk(ipoId);
    if (!ipo) {
      throw AppError.notFound(`IPO with ID '${ipoId}' not found`);
    }

    const { registrarName, identifierForFactory } = await this.resolveRegistrarDetails(ipo);
    if (!identifierForFactory) {
      throw AppError.badRequest(
        `IPO "${ipo.companyName}" does not have a registrar configured`,
        'MISSING_REGISTRAR',
      );
    }

    const provider = RegistrarFactory.getProvider(identifierForFactory);
    const { isDeclared, matchedIpo } = await provider.isAllotmentDeclared(ipo.companyName);

    const now = new Date();
    if (isDeclared && !ipo.isAllotmentDeclared) {
      const allottedStatusId = await lookupService.getDetailId('IPO_STATUS', 'ALLOTTED');
      await ipo.update({
        isAllotmentDeclared: true,
        allotmentDeclaredAt: now,
        statusId: allottedStatusId,
      });

      // Update all PENDING applications for this IPO to ALLOTMENT
      try {
        const appPendingStatusId = await lookupService.getDetailId(
          'APPLICATION_STATUS',
          'PENDING',
        );
        const appAllotmentStatusId = await lookupService.getDetailId(
          'APPLICATION_STATUS',
          'ALLOTMENT',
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
      registrar: registrarName,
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
   * 1. First fetch from database (`allotment_checks` table / resolved `ipo_applications`).
   * 2. If not found in DB (or `force: true`), query the IPO's linked registrar URL (KFintech, MUFG, Bigshare)
   *    and persist the result into `allotment_checks` and `ipo_applications`.
   */
  async checkPanAllotment(
    ipoId: number,
    rawPan: string,
    options: { force?: boolean; targetApplication?: IpoApplication } = {},
  ): Promise<AllotmentCheckResponse> {
    const pan = rawPan.trim().toUpperCase();
    const force = Boolean(options.force);

    const ipo = await Ipo.findByPk(ipoId, {
      include: [{ model: LookupDetail, as: 'status', attributes: ['id', 'code', 'displayName'] }],
    });
    if (!ipo) {
      throw AppError.notFound(`IPO with ID '${ipoId}' not found`);
    }

    const { registrarName, registrarUrl, identifierForFactory } =
      await this.resolveRegistrarDetails(ipo);

    const existingApp =
      options.targetApplication ||
      (await IpoApplication.findOne({
        where: {
          ipoId,
          [Op.or]: [{ panNumber: pan }, { '$dematAccount.pan_number$': pan }],
        },
        include: [
          { model: DematAccount, as: 'dematAccount' },
          { model: LookupDetail, as: 'status' },
        ],
      }));

    // =========================================================================
    // STEP 1: CHECK DATABASE FIRST BY application_id ONLY
    // =========================================================================
    if (!force && existingApp) {
      const cachedCheck = await AllotmentCheck.findOne({
        where: {
          applicationId: existingApp.id,
        },
      });

      if (
        cachedCheck &&
        (cachedCheck.status === 'ALLOTTED' ||
          cachedCheck.status === 'NOT_ALLOTTED' ||
          cachedCheck.status === 'NOT_AVAILABLE' ||
          cachedCheck.status === 'NOT_APPLIED' ||
          cachedCheck.status === 'NOT_FOUND')
      ) {
        const needsListedLifecycleSync =
          ipo.status?.code === 'LISTED' &&
          (cachedCheck.status === 'ALLOTTED' || cachedCheck.status === 'NOT_ALLOTTED') &&
          existingApp.status?.code !== 'LISTED' &&
          existingApp.status?.code !== 'CLOSED' &&
          existingApp.status?.code !== 'SETTLED';

        // Ensure linked application record mirrors cached allotted shares & LISTED IPO lifecycle
        if (
          (cachedCheck.status === 'ALLOTTED' || cachedCheck.status === 'NOT_ALLOTTED') &&
          (needsListedLifecycleSync ||
            existingApp.sharesAllotted !== cachedCheck.sharesAllotted ||
            (cachedCheck.status === 'NOT_ALLOTTED' && Number(existingApp.refundAmount || 0) === 0))
        ) {
          await this.updateApplicationWithAllotment(
            existingApp,
            ipo,
            cachedCheck.sharesAllotted,
            cachedCheck.sharesApplied,
          );
        }

        const cachedStatus = (
          cachedCheck.status === 'NOT_FOUND' ? 'NOT_APPLIED' : cachedCheck.status
        ) as AllotmentCheckResultStatus;

        return {
          applicationId: existingApp.id,
          ipoId: ipo.id,
          ipoName: ipo.companyName,
          pan,
          registrar: registrarName,
          registrarUrl,
          isAllotmentDeclared: ipo.isAllotmentDeclared,
          status: cachedStatus,
          sharesApplied: cachedCheck.sharesApplied ?? 0,
          sharesAllotted: cachedCheck.sharesAllotted ?? 0,
          applicantName: cachedCheck.applicantName ?? null,
          applicationNumber: cachedCheck.applicationNumber ?? null,
          source: 'DATABASE_CACHE',
          checkedAt: cachedCheck.updatedAt.toISOString(),
          message:
            cachedStatus === 'ALLOTTED'
              ? `Successfully allotted ${cachedCheck.sharesAllotted} shares (Retrieved from Database).`
              : cachedStatus === 'NOT_ALLOTTED'
                ? 'No shares allotted for this application (Retrieved from Database).'
                : cachedStatus === 'NOT_AVAILABLE'
                  ? `Allotment status for "${ipo.companyName}" is not available on the registrar portal (Retrieved from Database).`
                  : 'Not applied — no application record found for this PAN (Retrieved from Database).',
        };
      }
    }

    // =========================================================================
    // STEP 2: NOT FOUND IN DB -> FETCH LIVE FROM LINKED REGISTRAR URL
    // =========================================================================
    const ipoStatusCode = ipo.status?.code;
    const isAllotmentOutForIpo =
      Boolean(ipo.isAllotmentDeclared) ||
      ipoStatusCode === 'ALLOTTED' ||
      ipoStatusCode === 'LISTED';

    if (
      !identifierForFactory ||
      RegistrarFactory.identifyRegistrar(identifierForFactory) === 'OTHER'
    ) {
      const unsupportedSource = (registrarName || 'UNSUPPORTED').slice(0, 50);
      if (isAllotmentOutForIpo && existingApp) {
        await this.saveAllotmentCheck({
          applicationId: existingApp.id,
          panNumber: pan,
          applicantName: null,
          applicationNumber: null,
          sharesApplied: 0,
          sharesAllotted: 0,
          status: 'NOT_AVAILABLE',
          source: unsupportedSource,
        });
      }

      return {
        applicationId: existingApp?.id ?? null,
        ipoId: ipo.id,
        ipoName: ipo.companyName,
        pan,
        registrar: registrarName,
        registrarUrl,
        isAllotmentDeclared: isAllotmentOutForIpo,
        status: isAllotmentOutForIpo ? 'NOT_AVAILABLE' : 'NOT_DECLARED',
        sharesApplied: 0,
        sharesAllotted: 0,
        applicantName: null,
        applicationNumber: null,
        source: unsupportedSource,
        checkedAt: new Date().toISOString(),
        message: !identifierForFactory
          ? `Registrar link is not configured for "${ipo.companyName}".`
          : `Automated allotment checking is currently supported for KFintech, MUFG / Link Intime, Bigshare, Mas Services, Purva Sharegistry, and Integrated Registry only (linked registrar: "${registrarName || identifierForFactory}").`,
      };
    }

    const provider = RegistrarFactory.getProvider(identifierForFactory);
    const registrarSource = (registrarName || provider.registrarType).slice(0, 50);
    const registrarResult = await provider.checkAllotmentByPan(ipo.companyName, pan);

    if (registrarResult.status === 'ERROR') {
      throw new AppError(
        registrarResult.rawMessage || 'Failed to query registrar allotment portal',
        502,
        'REGISTRAR_UNREACHABLE',
      );
    }

    // 2A. IPO option not visible on the registrar portal
    if (registrarResult.status === 'NOT_DECLARED') {
      if (isAllotmentOutForIpo) {
        if (existingApp) {
          await this.saveAllotmentCheck({
            applicationId: existingApp.id,
            panNumber: pan,
            applicantName: null,
            applicationNumber: null,
            sharesApplied: 0,
            sharesAllotted: 0,
            status: 'NOT_AVAILABLE',
            source: registrarSource,
          });
        }

        return {
          applicationId: existingApp?.id ?? null,
          ipoId: ipo.id,
          ipoName: ipo.companyName,
          pan,
          registrar: registrarName,
          registrarUrl,
          isAllotmentDeclared: true,
          status: 'NOT_AVAILABLE',
          sharesApplied: 0,
          sharesAllotted: 0,
          applicantName: null,
          applicationNumber: null,
          source: registrarSource,
          checkedAt: new Date().toISOString(),
          message: `Allotment option for "${ipo.companyName}" is not available on ${provider.registrarType} portal.`,
        };
      }

      return {
        applicationId: existingApp?.id ?? null,
        ipoId: ipo.id,
        ipoName: ipo.companyName,
        pan,
        registrar: registrarName,
        registrarUrl,
        isAllotmentDeclared: false,
        status: 'NOT_DECLARED',
        sharesApplied: 0,
        sharesAllotted: 0,
        applicantName: null,
        applicationNumber: null,
        source: registrarSource,
        checkedAt: new Date().toISOString(),
        message: `Allotment for "${ipo.companyName}" has not been announced yet on ${provider.registrarType}.`,
      };
    }

    // Mark IPO as declared if it wasn't already flagged (never downgrade a LISTED IPO to ALLOTTED)
    if (!ipo.isAllotmentDeclared) {
      const updateIpoPayload: {
        isAllotmentDeclared: boolean;
        allotmentDeclaredAt: Date;
        statusId?: number;
      } = {
        isAllotmentDeclared: true,
        allotmentDeclaredAt: new Date(),
      };
      if (ipoStatusCode !== 'LISTED') {
        updateIpoPayload.statusId = await lookupService.getDetailId('IPO_STATUS', 'ALLOTTED');
      }
      await ipo.update(updateIpoPayload);
    }

    // 2B-1. Registrar requires interactive CAPTCHA verification (fallback cleanly to manual entry)
    if (registrarResult.status === 'CAPTCHA_REQUIRED') {
      if (existingApp) {
        await this.saveAllotmentCheck({
          applicationId: existingApp.id,
          panNumber: pan,
          applicantName: null,
          applicationNumber: null,
          sharesApplied: 0,
          sharesAllotted: 0,
          status: 'NOT_AVAILABLE',
          source: registrarSource,
        });
      }

      return {
        applicationId: existingApp?.id ?? null,
        ipoId: ipo.id,
        ipoName: registrarResult.ipoName || ipo.companyName,
        pan,
        registrar: registrarName,
        registrarUrl,
        isAllotmentDeclared: true,
        status: 'NOT_AVAILABLE',
        sharesApplied: 0,
        sharesAllotted: 0,
        applicantName: null,
        applicationNumber: null,
        dpidClientId: null,
        source: registrarSource,
        checkedAt: new Date().toISOString(),
        message:
          registrarResult.rawMessage ||
          `Registrar "${registrarName || provider.registrarType}" requires CAPTCHA verification. Please check manually on the portal.`,
      };
    }

    // 2B. Registrar did not return an allotment record for this PAN -> store as NOT_APPLIED
    if (registrarResult.status === 'NOT_FOUND') {
      if (existingApp) {
        await this.saveAllotmentCheck({
          applicationId: existingApp.id,
          panNumber: pan,
          applicantName: null,
          applicationNumber: null,
          sharesApplied: 0,
          sharesAllotted: 0,
          status: 'NOT_APPLIED',
          source: registrarSource,
        });
      }

      return {
        applicationId: existingApp?.id ?? null,
        ipoId: ipo.id,
        ipoName: registrarResult.ipoName || ipo.companyName,
        pan,
        registrar: registrarName,
        registrarUrl,
        isAllotmentDeclared: true,
        status: 'NOT_APPLIED',
        sharesApplied: 0,
        sharesAllotted: 0,
        applicantName: null,
        applicationNumber: null,
        dpidClientId: null,
        source: registrarSource,
        checkedAt: new Date().toISOString(),
        message:
          registrarResult.rawMessage ||
          'No application record found for the provided PAN with the registrar (Not Applied).',
      };
    }

    // 2C. ALLOTTED or NOT_ALLOTTED returned directly from registrar (record found)
    const sharesApplied = registrarResult.sharesApplied || 0;
    const sharesAllotted = registrarResult.sharesAllotted || 0;
    const finalStatus: 'ALLOTTED' | 'NOT_ALLOTTED' =
      sharesAllotted > 0 ? 'ALLOTTED' : 'NOT_ALLOTTED';

    const applicantName = registrarResult.applicantName?.trim() || null;

    const rawAppNo = registrarResult.applicationNumber?.trim();
    const applicationNumber =
      rawAppNo && rawAppNo !== '-' && rawAppNo !== '0' ? rawAppNo : null;

    if (existingApp) {
      await this.saveAllotmentCheck({
        applicationId: existingApp.id,
        panNumber: pan,
        applicantName,
        applicationNumber,
        sharesApplied,
        sharesAllotted,
        status: finalStatus,
        source: registrarSource,
      });

      await this.updateApplicationWithAllotment(
        existingApp,
        ipo,
        sharesAllotted,
        sharesApplied,
      );
    }

    return {
      applicationId: existingApp?.id ?? null,
      ipoId: ipo.id,
      ipoName: registrarResult.ipoName || ipo.companyName,
      pan,
      registrar: registrarName,
      registrarUrl,
      isAllotmentDeclared: true,
      status: finalStatus,
      sharesApplied,
      sharesAllotted,
      applicantName,
      applicationNumber,
      dpidClientId: registrarResult.dpidClientId || null,
      source: registrarSource,
      checkedAt: new Date().toISOString(),
      message:
        finalStatus === 'ALLOTTED'
          ? `Successfully allotted ${sharesAllotted} shares.`
          : 'No shares allotted for this application.',
    };
  }

  /**
   * Checks allotment for a specific user application by application number or numeric ID.
   */
  async checkAllotmentByApplicationNumber(
    applicationNumberInput: string | number,
    userId?: number,
    options: { force?: boolean } = {},
  ): Promise<AllotmentCheckResponse> {
    const applicationId = this.parseApplicationNumber(applicationNumberInput);
    return this.checkApplicationAllotment(applicationId, userId, options);
  }

  /**
   * Checks allotment for a specific user application by numeric ID.
   */
  async checkApplicationAllotment(
    applicationId: number,
    userId?: number,
    options: { force?: boolean } = {},
  ): Promise<AllotmentCheckResponse> {
    const app = await IpoApplication.findByPk(applicationId, {
      include: [
        { model: DematAccount, as: 'dematAccount' },
        {
          model: Ipo,
          as: 'ipo',
          include: [{ model: LookupDetail, as: 'status', attributes: ['id', 'code', 'displayName'] }],
        },
        { model: LookupDetail, as: 'status' },
      ],
    });

    if (!app) {
      throw AppError.notFound(`Application '${applicationId}' not found`);
    }

    if (userId && app.userId !== userId) {
      throw AppError.forbidden('You are not authorized to view this application');
    }

    const pan = (app.panNumber || app.dematAccount?.panNumber || '').trim().toUpperCase();
    if (!pan) {
      throw AppError.badRequest(
        'Could not determine PAN for this application. Ensure Demat Account or application has a valid PAN.',
        'MISSING_PAN',
      );
    }

    return this.checkPanAllotment(app.ipoId, pan, {
      force: options.force,
      targetApplication: app,
    });
  }

  /**
   * Persists an allotment lookup record idempotently by applicationId.
   */
  private async saveAllotmentCheck(payload: {
    applicationId: number;
    panNumber: string;
    applicantName: string | null;
    applicationNumber: string | null;
    sharesApplied: number;
    sharesAllotted: number;
    status: 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_AVAILABLE' | 'NOT_APPLIED' | 'NOT_FOUND';
    source: string;
  }): Promise<void> {
    const existing = await AllotmentCheck.findOne({
      where: {
        applicationId: payload.applicationId,
      },
    });

    if (existing) {
      await existing.update({
        ...payload,
        checkedAt: new Date(),
      });
      return;
    }

    await AllotmentCheck.create({
      ...payload,
      checkedAt: new Date(),
    });
  }

  /**
   * Helper to update application record post-allotment discovery.
   * When the IPO is already LISTED, ALLOTTED -> LISTED and NOT_ALLOTTED -> CLOSED.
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
      Number((Number(app.appliedAmount || 0) - allottedAmount).toFixed(2)),
    );

    const updatePayload: Partial<IpoApplication> = {
      sharesAllotted,
      allottedAmount,
      refundAmount,
    };

    const currentCode = app.status?.code;
    const isAllotted = sharesAllotted > 0;
    const isIpoListed = ipo.status?.code === 'LISTED';

    if (!isAllotted) {
      updatePayload.settlementStatusId = await lookupService.getDetailId(
        'SETTLEMENT_STATUS',
        'NOT_REQUIRED',
      );
    }

    if (isIpoListed && currentCode !== 'SETTLED') {
      if (isAllotted) {
        if (currentCode !== 'LISTED') {
          updatePayload.statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'LISTED');
        }
      } else {
        if (currentCode !== 'CLOSED') {
          updatePayload.statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'CLOSED');
        }
        updatePayload.closedAt = app.closedAt ?? new Date();
      }
    } else if (!currentCode || currentCode === 'PENDING') {
      updatePayload.statusId = await lookupService.getDetailId(
        'APPLICATION_STATUS',
        'ALLOTMENT',
      );
    }

    await app.update(updatePayload);
  }
}

export const allotmentService = new AllotmentService();
