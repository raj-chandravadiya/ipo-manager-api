import { Op, type Transaction } from 'sequelize';
import { AppError } from '../../common/errors/app-error.js';
import { sequelize } from '../../config/database.js';
import { ENABLE_IPO_PREMIUM_FEATURES } from '../../config/features.js';
import { AllotmentCheck } from '../allotment/allotment-check.model.js';
import { allotmentService } from '../allotment/allotment.service.js';
import { DematAccountRepository } from '../demat-accounts/demat-account.repository.js';
import { FundingSourceRepository } from '../funding-sources/funding-source.repository.js';
import { IpoRepository } from '../ipos/ipo.repository.js';
import { lookupService } from '../lookups/lookup.service.js';
import type { IpoApplication } from './application.model.js';
import { ApplicationRepository } from './application.repository.js';
import type {
  ApplicationCategoryCode,
  ApplicationFilterOptions,
  ApplicationFinancials,
  BatchAllotmentDto,
  BulkCreateApplicationDto,
  CreateApplicationDto,
  FormInitData,
  RecordAllotmentDto,
  RecordRefundDto,
  RecordSaleDto,
  UpdateApplicationDto,
  UpdateSettlementDto,
} from './application.types.js';

export function validateCategoryLimits(categoryCode: string, appliedAmount: number): void {
  if (categoryCode === 'RETAIL' && appliedAmount > 200000) {
    throw AppError.badRequest(
      `Retail quota cannot exceed ₹2,00,000 (current amount: ₹${appliedAmount.toLocaleString('en-IN')}). Please select SHNI or BHNI.`,
      'RETAIL_LIMIT_EXCEEDED',
    );
  }
  if (categoryCode === 'SHNI') {
    if (appliedAmount <= 200000) {
      throw AppError.badRequest(
        `SHNI category requires application amount greater than ₹2,00,000 (current amount: ₹${appliedAmount.toLocaleString('en-IN')}). Please select RETAIL.`,
        'SHNI_MIN_LIMIT',
      );
    }
    if (appliedAmount > 1000000) {
      throw AppError.badRequest(
        `SHNI category cannot exceed ₹10,00,000 (current amount: ₹${appliedAmount.toLocaleString('en-IN')}). Please select BHNI.`,
        'SHNI_MAX_LIMIT',
      );
    }
  }
  if (categoryCode === 'BHNI' && appliedAmount <= 1000000) {
    throw AppError.badRequest(
      `BHNI category requires application amount greater than ₹10,00,000 (current amount: ₹${appliedAmount.toLocaleString('en-IN')}). Please select SHNI or RETAIL.`,
      'BHNI_MIN_LIMIT',
    );
  }
}

export function calculateFinancials(app: IpoApplication): ApplicationFinancials {
  const minPrice = Number(app.ipo?.minPrice || 0);
  const maxPrice = Number(app.ipo?.maxPrice || 0);
  const sharesApplied = app.sharesApplied;
  const sharesAllotted = app.sharesAllotted || 0;
  const appliedAmount = Number(app.appliedAmount || 0);
  const allottedAmount = Number(app.allottedAmount || 0);
  const refundAmount = Number(app.refundAmount || 0);
  const settlementStatus = app.settlementStatus?.code || 'NOT_REQUIRED';
  const commissionRate = Number(app.commissionRate || 0);
  const salePrice = app.salePrice !== null ? Number(app.salePrice) : null;
  const saleDate = app.saleDate || null;

  let grossRevenue = 0;
  let grossProfit = 0;
  let commissionAmount = 0;
  let netProfit = 0;
  let roiPercentage = 0;

  if (salePrice !== null && sharesAllotted > 0) {
    grossRevenue = Number((sharesAllotted * salePrice).toFixed(2));
    grossProfit = Number((grossRevenue - allottedAmount).toFixed(2));
    if (grossProfit > 0 && commissionRate > 0) {
      commissionAmount = Number(((grossProfit * commissionRate) / 100).toFixed(2));
    }
    netProfit = Number((grossProfit - commissionAmount).toFixed(2));
    if (allottedAmount > 0) {
      roiPercentage = Number(((netProfit / allottedAmount) * 100).toFixed(2));
    }
  }

  return {
    sharesApplied,
    sharesAllotted,
    minPrice,
    maxPrice,
    salePrice,
    saleDate,
    appliedAmount,
    allottedAmount,
    refundAmount,
    grossRevenue,
    grossProfit,
    commissionRate,
    commissionAmount,
    netProfit,
    roiPercentage,
    settlementStatus,
  };
}

export class ApplicationService {
  private applicationRepo: ApplicationRepository;
  private ipoRepo: IpoRepository;
  private dematRepo: DematAccountRepository;
  private fundingRepo: FundingSourceRepository;

  constructor(
    applicationRepo = new ApplicationRepository(),
    ipoRepo = new IpoRepository(),
    dematRepo = new DematAccountRepository(),
    fundingRepo = new FundingSourceRepository(),
  ) {
    this.applicationRepo = applicationRepo;
    this.ipoRepo = ipoRepo;
    this.dematRepo = dematRepo;
    this.fundingRepo = fundingRepo;
  }

  async getFormInitData(userId: number): Promise<FormInitData> {
    const [dematAccounts, fundingSources, categories, selectableIpos] = await Promise.all([
      this.dematRepo.findAllByUserId(userId),
      this.fundingRepo.findAllByUserId(userId),
      lookupService.getLookupDetailsByCategory('APPLICATION_CATEGORY'),
      this.ipoRepo.findAllExcludingStatus(['UPCOMING']),
    ]);

    return {
      dematAccounts: dematAccounts.map((d) => ({
        id: d.id,
        holderName: d.holderName,
        panNumber: d.panNumber || null,
        holderType: d.holderType
          ? {
              id: d.holderType.id,
              code: d.holderType.code,
              displayName: d.holderType.displayName,
            }
          : undefined,
      })),
      fundingSources: fundingSources.map((f) => ({
        id: f.id,
        displayLabel: f.displayLabel || `${f.investorName} · ${f.bank?.displayName || ''}`,
        investorName: f.investorName,
        dematAccountId: f.dematAccountId ?? null,
        bank: f.bank
          ? {
              code: f.bank.code,
              displayName: f.bank.displayName,
            }
          : undefined,
        fundingMethod: f.fundingMethod
          ? {
              code: f.fundingMethod.code,
              displayName: f.fundingMethod.displayName,
            }
          : undefined,
      })),
      categories: categories.map((c) => ({
        id: c.id,
        code: c.code,
        displayName: c.displayName,
      })),
      ipos: (selectableIpos || []).map((i: any) => {
        const iJson: any = typeof i.toJSON === 'function' ? i.toJSON() : i;
        return {
          id: iJson.id,
          companyName: iJson.companyName,
          symbol: iJson.symbol,
          minPrice: Number(iJson.minPrice || 0),
          maxPrice: Number(iJson.maxPrice || 0),
          lotSize: Number(iJson.lotSize || 0),
          minInvestment:
            iJson.minInvestment ||
            (iJson.lotSize && iJson.maxPrice ? Number(iJson.lotSize * iJson.maxPrice) : 0),
          openDate: iJson.openDate ?? null,
          closeDate: iJson.closeDate ?? null,
          status: iJson.status,
        };
      }),
    };
  }

  private async validateApplicationRules(
    dematAccountId: number,
    ipoId: number,
    categoryCode: string,
    demat: any,
    panNumber?: string | null,
    transaction?: Transaction,
  ): Promise<void> {
    const isThirdParty = demat.holderType?.code === 'THIRD_PARTY';
    const panToSave = (panNumber || demat.panNumber || '').trim().toUpperCase();

    let existingApps = this.applicationRepo.findAllByDematAndIpo
      ? await this.applicationRepo.findAllByDematAndIpo(dematAccountId, ipoId, transaction)
      : [];
    if (existingApps.length === 0 && this.applicationRepo.findByDematAndIpo) {
      const single = await this.applicationRepo.findByDematAndIpo(
        dematAccountId,
        ipoId,
        transaction,
      );
      if (single) existingApps = [single];
    }

    const MAIN_CATEGORIES = ['RETAIL', 'SHNI', 'BHNI'];
    const SHAREHOLDER_CATEGORIES = ['SHAREHOLDER'];

    if (!isThirdParty) {
      if (MAIN_CATEGORIES.includes(categoryCode)) {
        const existingMain = existingApps.find((app) =>
          !app.category?.code || MAIN_CATEGORIES.includes(app.category?.code || ''),
        );
        if (existingMain) {
          throw AppError.conflict(
            `Demat account '${demat.holderName}' already has an application under ${
              existingMain.category?.displayName || existingMain.category?.code || 'Retail'
            } for this IPO. Only one application among Retail, sHNI, or bHNI is allowed per Demat account.`,
            'DUPLICATE_APPLICATION',
          );
        }
      } else if (SHAREHOLDER_CATEGORIES.includes(categoryCode)) {
        const existingShareholder = existingApps.find((app) =>
          app.category?.code === 'SHAREHOLDER',
        );
        if (existingShareholder) {
          throw AppError.conflict(
            `Demat account '${demat.holderName}' already has an application under Shareholder category for this IPO.`,
            'DUPLICATE_APPLICATION',
          );
        }
      } else {
        const existingExact = existingApps.find((app) => !app.category?.code || app.category?.code === categoryCode);
        if (existingExact) {
          throw AppError.conflict(
            `Demat account '${demat.holderName}' already has an application under this category for this IPO.`,
            'DUPLICATE_APPLICATION',
          );
        }
      }
    } else {
      // Third Party Demat Account: Can have multiple applications with different PAN numbers
      if (panToSave) {
        const samePanApps = existingApps.filter(
          (app) => (app.panNumber || '').trim().toUpperCase() === panToSave,
        );
        if (MAIN_CATEGORIES.includes(categoryCode)) {
          const existingMain = samePanApps.find((app) =>
            MAIN_CATEGORIES.includes(app.category?.code || ''),
          );
          if (existingMain) {
            throw AppError.conflict(
              `PAN '${panToSave}' already has an application under ${
                existingMain.category?.displayName || existingMain.category?.code
              } for this IPO.`,
              'DUPLICATE_APPLICATION',
            );
          }
        } else if (SHAREHOLDER_CATEGORIES.includes(categoryCode)) {
          const existingShareholder = samePanApps.find((app) =>
            SHAREHOLDER_CATEGORIES.includes(app.category?.code || ''),
          );
          if (existingShareholder) {
            throw AppError.conflict(
              `PAN '${panToSave}' already has a Shareholder application for this IPO.`,
              'DUPLICATE_APPLICATION',
            );
          }
        } else {
          const existingExact = samePanApps.find((app) => app.category?.code === categoryCode);
          if (existingExact) {
            throw AppError.conflict(
              `PAN '${panToSave}' already has an application under this category for this IPO.`,
              'DUPLICATE_APPLICATION',
            );
          }
        }
      }
    }
  }

  private async attachAllotmentChecks(apps: any[]): Promise<any[]> {
    if (apps.length === 0) return apps;

    const appIds = [...new Set(apps.map((app) => Number(app.id)).filter(Boolean))];
    if (appIds.length === 0) {
      return apps.map((app) => ({ ...app, allotmentCheck: null }));
    }

    const checks = await AllotmentCheck.findAll({
      where: { applicationId: { [Op.in]: appIds } },
    });

    const checkMap = new Map<number, AllotmentCheck>();
    for (const check of checks) {
      checkMap.set(Number(check.applicationId), check);
    }

    return apps.map((app) => {
      const matched = checkMap.get(Number(app.id));
      return {
        ...app,
        allotmentCheck: matched
          ? {
              id: Number(matched.id),
              applicationId: Number(matched.applicationId),
              panNumber: matched.panNumber,
              applicantName: matched.applicantName ?? null,
              applicationNumber: matched.applicationNumber ?? null,
              sharesApplied: Number(matched.sharesApplied ?? 0),
              sharesAllotted: Number(matched.sharesAllotted ?? 0),
              status: matched.status,
              source: matched.source,
              checkedAt: matched.checkedAt ? new Date(matched.checkedAt).toISOString() : null,
            }
          : null,
      };
    });
  }

  async getApplications(
    userId: number,
    options: ApplicationFilterOptions = {},
  ): Promise<{ applications: any[]; total: number; page: number; totalPages: number }> {
    const { rows, count } = await this.applicationRepo.findAllByUserId(userId, options);
    const page = Math.max(1, options.page || 1);
    const limit = Math.min(100, Math.max(1, options.limit || 50));
    const enriched = rows.map((app) => {
      const appJson: any = typeof app.toJSON === 'function' ? app.toJSON() : app;
      const financials = calculateFinancials(app);
      if (appJson.ipo) {
        if (!appJson.ipo.minInvestment) {
          appJson.ipo.minInvestment =
            appJson.ipo.lotSize && appJson.ipo.maxPrice
              ? Number(appJson.ipo.lotSize * appJson.ipo.maxPrice)
              : 0;
        }
        if (!ENABLE_IPO_PREMIUM_FEATURES) {
          appJson.ipo = {
            ...appJson.ipo,
            listingPrice: null,
            listingPercentage: null,
            currentPrice: null,
            currentPercentage: null,
            currentPriceFetchedAt: null,
          };
        }
      }
      return {
        ...appJson,
        referenceNumber: `APP-${String(app.id).padStart(4, '0')}`,
        ...financials,
      };
    });
    return {
      applications: await this.attachAllotmentChecks(enriched),
      total: count,
      page,
      totalPages: Math.ceil(count / limit),
    };
  }

  async getApplicationById(id: number, userId: number): Promise<any> {
    const app = await this.applicationRepo.findByIdAndUserId(id, userId);
    if (!app) {
      throw AppError.notFound(`IPO application with ID '${id}' not found`);
    }
    const appJson: any = typeof app.toJSON === 'function' ? app.toJSON() : app;
    const financials = calculateFinancials(app);
    if (appJson.ipo) {
      if (!appJson.ipo.minInvestment) {
        appJson.ipo.minInvestment =
          appJson.ipo.lotSize && appJson.ipo.maxPrice
            ? Number(appJson.ipo.lotSize * appJson.ipo.maxPrice)
            : 0;
      }
      if (!ENABLE_IPO_PREMIUM_FEATURES) {
        appJson.ipo = {
          ...appJson.ipo,
          listingPrice: null,
          listingPercentage: null,
          currentPrice: null,
          currentPercentage: null,
          currentPriceFetchedAt: null,
        };
      }
    }
    const enriched = {
      ...appJson,
      referenceNumber: `APP-${String(app.id).padStart(4, '0')}`,
      ...financials,
    };
    const [withCheck] = await this.attachAllotmentChecks([enriched]);
    return withCheck;
  }

  async createApplication(userId: number, dto: CreateApplicationDto): Promise<IpoApplication> {
    // 1. Verify IPO exists
    const ipo = await this.ipoRepo.findById(dto.ipoId);
    if (!ipo) {
      throw AppError.notFound(`IPO with ID '${dto.ipoId}' not found`);
    }

    // 2. Verify Demat account belongs to user
    const demat = await this.dematRepo.findByIdAndUserId(dto.dematAccountId, userId);
    if (!demat) {
      throw AppError.notFound(
        `Demat account with ID '${dto.dematAccountId}' not found in your profile`,
      );
    }

    // 3. Verify Funding source belongs to user
    const funding = await this.fundingRepo.findByIdAndUserId(dto.fundingSourceId, userId);
    if (!funding) {
      throw AppError.notFound(
        `Funding source with ID '${dto.fundingSourceId}' not found in your profile`,
      );
    }

    // 4. Duplicate application & eligibility checks
    await this.validateApplicationRules(
      dto.dematAccountId,
      dto.ipoId,
      dto.categoryCode,
      demat,
      dto.panNumber,
    );

    // 5. Calculations
    const lotsApplied = Math.max(1, Number(dto.lotsApplied) || 1);
    const sharesApplied = lotsApplied * ipo.lotSize;
    const appliedAmount = sharesApplied * Number(ipo.maxPrice);

    // 6. Validate Category quota limits
    validateCategoryLimits(dto.categoryCode, appliedAmount);

    // 7. Resolve Lookups
    const applicationTypeId = await lookupService.getDetailId(
      'APPLICATION_TYPE',
      dto.applicationTypeCode,
    );
    const categoryId = await lookupService.getDetailId('APPLICATION_CATEGORY', dto.categoryCode);
    const statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'PENDING');
    const settlementStatusId = await lookupService.getDetailId(
      'SETTLEMENT_STATUS',
      dto.applicationTypeCode === 'THIRD_PARTY' ? 'PENDING' : 'NOT_REQUIRED',
    );

    const commissionRate = dto.commissionRate !== undefined ? Math.max(0, dto.commissionRate) : 0.0;
    const panNumberToSave = (dto.panNumber || demat.panNumber || '').trim().toUpperCase() || null;

    const created = await this.applicationRepo.create({
      userId,
      ipoId: dto.ipoId,
      dematAccountId: dto.dematAccountId,
      fundingSourceId: dto.fundingSourceId,
      applicationTypeId,
      categoryId,
      lotsApplied,
      sharesApplied,
      appliedAmount,
      commissionRate,
      panNumber: panNumberToSave,
      statusId,
      settlementStatusId,
    });

    await this.syncPostCreateStatus(
      created.id,
      userId,
      ipo.status?.code,
      panNumberToSave,
      sharesApplied,
    );

    return this.getApplicationById(created.id, userId);
  }

  private async upsertAllotmentCheckRecord(
    payload: {
      applicationId: number;
      panNumber: string;
      sharesApplied: number;
      sharesAllotted: number;
      status: 'ALLOTTED' | 'NOT_ALLOTTED' | 'NOT_AVAILABLE' | 'NOT_FOUND';
      source: string;
    },
    transaction?: Transaction,
  ): Promise<void> {
    const existing = await AllotmentCheck.findOne({
      where: { applicationId: payload.applicationId },
      transaction,
    });

    if (existing) {
      await existing.update(
        {
          ...payload,
          checkedAt: new Date(),
        },
        { transaction },
      );
      return;
    }

    await AllotmentCheck.create(
      {
        ...payload,
        applicantName: null,
        applicationNumber: null,
        checkedAt: new Date(),
      },
      { transaction },
    );
  }

  /**
   * Aligns newly created application status with the IPO's current lifecycle stage:
   * - UPCOMING / OPEN / CLOSED: remains PENDING
   * - ALLOTTED: checks registrar allotment -> stays ALLOTMENT (with check stored, or NOT_AVAILABLE for manual input)
   * - LISTED: checks registrar allotment -> ALLOTTED becomes LISTED, NOT_ALLOTTED becomes CLOSED,
   *   and missing/unavailable registrar entries are placed in ALLOTMENT for manual entry
   */
  private async syncPostCreateStatus(
    applicationId: number,
    userId: number,
    ipoStatusCode: string | undefined,
    panNumber: string | null,
    sharesApplied: number,
  ): Promise<void> {
    if (ipoStatusCode !== 'ALLOTTED' && ipoStatusCode !== 'LISTED') {
      return;
    }

    let checkStatus: string = 'NOT_AVAILABLE';
    let checkSource = 'REGISTRAR';

    try {
      const checkRes = await allotmentService.checkApplicationAllotment(applicationId, userId, {
        force: true,
      });
      checkStatus = checkRes.status;
      checkSource = checkRes.source || 'REGISTRAR';
    } catch (err) {
      console.warn(
        `[ApplicationService] Post-create allotment check failed for app #${applicationId}:`,
        err instanceof Error ? err.message : String(err),
      );
      checkStatus = 'NOT_AVAILABLE';
      checkSource = 'REGISTRAR_UNAVAILABLE';
    }

    if (checkStatus === 'ALLOTTED') {
      if (ipoStatusCode === 'LISTED') {
        const listedStatusId = await lookupService.getDetailId('APPLICATION_STATUS', 'LISTED');
        await this.applicationRepo.update(applicationId, userId, { statusId: listedStatusId });
      }
      return;
    }

    if (checkStatus === 'NOT_ALLOTTED') {
      const notRequiredSettlementId = await lookupService.getDetailId(
        'SETTLEMENT_STATUS',
        'NOT_REQUIRED',
      );
      if (ipoStatusCode === 'LISTED') {
        const closedStatusId = await lookupService.getDetailId('APPLICATION_STATUS', 'CLOSED');
        await this.applicationRepo.update(applicationId, userId, {
          statusId: closedStatusId,
          settlementStatusId: notRequiredSettlementId,
          closedAt: new Date(),
        });
      } else {
        await this.applicationRepo.update(applicationId, userId, {
          settlementStatusId: notRequiredSettlementId,
        });
      }
      return;
    }

    // Registrar did not have the IPO / PAN record available -> store check & keep in ALLOTMENT for manual entry
    await this.upsertAllotmentCheckRecord({
      applicationId,
      panNumber: panNumber || 'PENDING',
      sharesApplied,
      sharesAllotted: 0,
      status: checkStatus === 'NOT_FOUND' ? 'NOT_FOUND' : 'NOT_AVAILABLE',
      source: checkSource.slice(0, 50),
    });

    const allotmentStatusId = await lookupService.getDetailId('APPLICATION_STATUS', 'ALLOTMENT');
    await this.applicationRepo.update(applicationId, userId, { statusId: allotmentStatusId });
  }

  async bulkCreateApplications(
    userId: number,
    dto: BulkCreateApplicationDto,
  ): Promise<{ totalCreated: number; applications: IpoApplication[] }> {
    if (!dto.applications || dto.applications.length === 0) {
      throw AppError.badRequest('At least one application must be provided for bulk creation');
    }

    // 1. Verify IPO exists
    const ipo = await this.ipoRepo.findById(dto.ipoId);
    if (!ipo) {
      throw AppError.notFound(`IPO with ID '${dto.ipoId}' not found`);
    }

    // 2. Verify funding source belongs to user
    const funding = await this.fundingRepo.findByIdAndUserId(dto.fundingSourceId, userId);
    if (!funding) {
      throw AppError.notFound(
        `Funding source with ID '${dto.fundingSourceId}' not found in your profile`,
      );
    }

    // 3. Resolve Lookups beforehand
    const appTypeCode = dto.applicationTypeCode || 'THIRD_PARTY';
    const applicationTypeId = await lookupService.getDetailId('APPLICATION_TYPE', appTypeCode);
    const statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'PENDING');
    const settlementStatusId = await lookupService.getDetailId(
      'SETTLEMENT_STATUS',
      appTypeCode === 'THIRD_PARTY' ? 'PENDING' : 'NOT_REQUIRED',
    );

    // 4. Duplicate checks inside the batch itself
    const seenDematKeys = new Set<string>();
    for (const item of dto.applications) {
      const demat = await this.dematRepo.findByIdAndUserId(item.dematAccountId, userId);
      const isThirdParty = demat?.holderType?.code === 'THIRD_PARTY';
      const cat = item.categoryCode || dto.defaultCategoryCode || 'RETAIL';
      const pan = (item.panNumber || demat?.panNumber || '').trim().toUpperCase();

      const key = isThirdParty && pan
        ? `${item.dematAccountId}_${cat}_${pan}`
        : isThirdParty
          ? null
          : `${item.dematAccountId}_${cat}`;

      if (key && seenDematKeys.has(key)) {
        throw AppError.conflict(
          `Duplicate Demat account '${item.dematAccountId}' detected within the same batch submission`,
          'DUPLICATE_IN_BATCH',
        );
      }
      if (key) seenDematKeys.add(key);
    }

    // 5. Execute atomically within a database transaction
    const createdRecords = await sequelize.transaction(async (t) => {
      const recordsToInsert = [];

      for (const item of dto.applications) {
        // Verify Demat account belongs to user
        const demat = await this.dematRepo.findByIdAndUserId(item.dematAccountId, userId);
        if (!demat) {
          throw AppError.notFound(
            `Demat account with ID '${item.dematAccountId}' not found in your profile`,
          );
        }

        const categoryCode = (item.categoryCode ||
          dto.defaultCategoryCode ||
          'RETAIL') as ApplicationCategoryCode;

        await this.validateApplicationRules(
          item.dematAccountId,
          dto.ipoId,
          categoryCode,
          demat,
          item.panNumber,
          t,
        );

        const lotsApplied = Math.max(1, item.lotsApplied || dto.defaultLotsApplied || 1);
        const sharesApplied = lotsApplied * ipo.lotSize;
        const appliedAmount = sharesApplied * Number(ipo.maxPrice);
        const commissionRate = item.commissionRate ?? dto.defaultCommissionRate ?? 0.0;
        const panNumberToSave = (item.panNumber || demat.panNumber || '').trim().toUpperCase() || null;

        validateCategoryLimits(categoryCode, appliedAmount);

        const categoryId = await lookupService.getDetailId('APPLICATION_CATEGORY', categoryCode);

        recordsToInsert.push({
          userId,
          ipoId: dto.ipoId,
          dematAccountId: item.dematAccountId,
          fundingSourceId: item.fundingSourceId || dto.fundingSourceId,
          applicationTypeId,
          categoryId,
          lotsApplied,
          sharesApplied,
          appliedAmount,
          commissionRate,
          panNumber: panNumberToSave,
          statusId,
          settlementStatusId,
        });
      }

      return this.applicationRepo.bulkCreate(recordsToInsert, t);
    });

    // Sync post-creation allotment/listing statuses after commit and return hydrated applications
    const loadedApps: IpoApplication[] = [];
    for (const created of createdRecords) {
      await this.syncPostCreateStatus(
        created.id,
        userId,
        ipo.status?.code,
        created.panNumber ?? null,
        created.sharesApplied,
      );
      const full = await this.getApplicationById(created.id, userId);
      if (full) loadedApps.push(full);
    }

    return {
      totalCreated: loadedApps.length,
      applications: loadedApps,
    };
  }

  async updateApplication(
    id: number,
    userId: number,
    dto: UpdateApplicationDto,
  ): Promise<IpoApplication> {
    const existing = await this.getApplicationById(id, userId);

    if (existing.status?.code !== 'PENDING') {
      throw AppError.badRequest(
        `Cannot modify an application that is already '${existing.status?.code}'`,
        'APPLICATION_NOT_PENDING',
      );
    }

    const updatePayload: Record<string, unknown> = {};

    let currentLots = existing.lotsApplied;
    let currentCategoryCode = existing.category?.code || 'RETAIL';

    if (dto.categoryCode) {
      currentCategoryCode = dto.categoryCode;
      updatePayload.categoryId = await lookupService.getDetailId(
        'APPLICATION_CATEGORY',
        dto.categoryCode,
      );
    }

    if (dto.lotsApplied !== undefined) {
      currentLots = Math.max(1, dto.lotsApplied);
      const sharesApplied = currentLots * (existing.ipo?.lotSize || 1);
      const appliedAmount = sharesApplied * Number(existing.ipo?.maxPrice || 0);

      validateCategoryLimits(currentCategoryCode, appliedAmount);

      updatePayload.lotsApplied = currentLots;
      updatePayload.sharesApplied = sharesApplied;
      updatePayload.appliedAmount = appliedAmount;
    }

    if (dto.commissionRate !== undefined) {
      updatePayload.commissionRate = Math.max(0, dto.commissionRate);
    }

    if (dto.fundingSourceId) {
      const funding = await this.fundingRepo.findByIdAndUserId(dto.fundingSourceId, userId);
      if (!funding) {
        throw AppError.notFound(`Funding source with ID '${dto.fundingSourceId}' not found`);
      }
      updatePayload.fundingSourceId = dto.fundingSourceId;
    }

    await this.applicationRepo.update(id, userId, updatePayload);
    return this.getApplicationById(id, userId);
  }

  async deleteApplication(id: number, userId: number): Promise<void> {
    await this.getApplicationById(id, userId);

    await sequelize.transaction(async (transaction) => {
      await AllotmentCheck.destroy({
        where: { applicationId: id },
        transaction,
      });

      const deleted = await this.applicationRepo.delete(id, userId, transaction);
      if (!deleted) {
        throw AppError.notFound('IPO application not found');
      }
    });
  }

  async recordAllotment(
    id: number,
    userId: number,
    dto: RecordAllotmentDto,
    transaction?: Transaction,
  ): Promise<IpoApplication> {
    const app = await this.getApplicationById(id, userId);

    if (app.salePrice !== null) {
      throw AppError.badRequest(
        'Cannot modify allotment after shares have already been sold',
        'SHARES_ALREADY_SOLD',
      );
    }

    const maxPrice = Number(app.ipo?.maxPrice || 0);
    let sharesAllotted = 0;

    if (dto.statusCode === 'NOT_ALLOTTED') {
      sharesAllotted = 0;
    } else {
      sharesAllotted = dto.sharesAllotted !== undefined ? dto.sharesAllotted : app.sharesApplied;
      if (sharesAllotted < 0) {
        throw AppError.badRequest(
          'Allotted shares cannot be negative',
          'INVALID_ALLOTMENT_SHARES',
        );
      }
      if (sharesAllotted > app.sharesApplied) {
        throw AppError.badRequest(
          `Allotted shares (${sharesAllotted}) cannot exceed applied shares (${app.sharesApplied})`,
          'INVALID_ALLOTMENT_SHARES',
        );
      }
    }

    const isAllotted = sharesAllotted > 0;
    const allottedAmount = isAllotted ? Number((sharesAllotted * maxPrice).toFixed(2)) : 0;
    const refundAmount = isAllotted
      ? Math.max(0, Number((app.appliedAmount - allottedAmount).toFixed(2)))
      : app.appliedAmount;

    let settlementStatusId = app.settlementStatusId;
    if (!isAllotted) {
      settlementStatusId = await lookupService.getDetailId('SETTLEMENT_STATUS', 'NOT_REQUIRED');
    } else if (app.applicationType?.code === 'THIRD_PARTY' && app.settlementStatus?.code !== 'SETTLED') {
      settlementStatusId = await lookupService.getDetailId('SETTLEMENT_STATUS', 'PENDING');
    }

    // If IPO is already LISTED, move directly to LISTED (allotted) or CLOSED (not allotted)
    const ipoStatusCode = app.ipo?.status?.code;
    let statusId: number;
    let closedAt: Date | null = app.closedAt ?? null;
    if (ipoStatusCode === 'LISTED') {
      if (isAllotted) {
        statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'LISTED');
        closedAt = null;
      } else {
        statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'CLOSED');
        closedAt = app.closedAt ?? new Date();
      }
    } else {
      statusId = await lookupService.getDetailId('APPLICATION_STATUS', 'ALLOTMENT');
    }

    await this.applicationRepo.update(
      id,
      userId,
      {
        statusId,
        sharesAllotted,
        allottedAmount,
        refundAmount,
        settlementStatusId,
        closedAt,
      },
      transaction,
    );

    const panNumber =
      (app.panNumber || app.dematAccount?.panNumber || '').trim().toUpperCase() || 'MANUAL';

    await this.upsertAllotmentCheckRecord(
      {
        applicationId: id,
        panNumber,
        sharesApplied: app.sharesApplied,
        sharesAllotted,
        status: isAllotted ? 'ALLOTTED' : 'NOT_ALLOTTED',
        source: 'MANUAL',
      },
      transaction,
    );

    return this.getApplicationById(id, userId);
  }

  async batchRecordAllotment(
    userId: number,
    dto: BatchAllotmentDto,
  ): Promise<{ totalUpdated: number; applications: IpoApplication[] }> {
    if (!dto.items || dto.items.length === 0) {
      throw AppError.badRequest('At least one allotment item must be provided');
    }

    return await sequelize.transaction(async (t) => {
      const updatedList: IpoApplication[] = [];
      for (const item of dto.items) {
        const updated = await this.recordAllotment(
          item.applicationId,
          userId,
          {
            statusCode: item.statusCode,
            sharesAllotted: item.sharesAllotted,
          },
          t,
        );
        updatedList.push(updated);
      }
      return {
        totalUpdated: updatedList.length,
        applications: updatedList,
      };
    });
  }

  async recordRefund(id: number, userId: number, dto?: RecordRefundDto): Promise<IpoApplication> {
    const app = await this.getApplicationById(id, userId);

    if (app.refundAmount <= 0) {
      throw AppError.badRequest('No refund is due for this application', 'NO_REFUND_DUE');
    }

    const refundStatusId = await lookupService.getDetailId('REFUND_STATUS', 'RECEIVED');
    const updatePayload: Record<string, unknown> = { refundStatusId };

    if (dto?.refundAmount !== undefined) {
      if (dto.refundAmount <= 0) {
        throw AppError.badRequest('Refund amount must be greater than 0', 'INVALID_REFUND_AMOUNT');
      }
      updatePayload.refundAmount = dto.refundAmount;
    }

    await this.applicationRepo.update(id, userId, updatePayload);
    return this.getApplicationById(id, userId);
  }

  async recordSale(
    id: number,
    userId: number,
    dto: RecordSaleDto,
  ): Promise<{ application: IpoApplication; financials: ApplicationFinancials }> {
    const app = await this.getApplicationById(id, userId);

    if (app.sharesAllotted <= 0) {
      throw AppError.badRequest(
        'Cannot record share sale for application with zero allotted shares',
        'NO_ALLOTTED_SHARES',
      );
    }

    if (dto.salePrice <= 0) {
      throw AppError.badRequest('Sale price must be a positive number', 'INVALID_SALE_PRICE');
    }

    const saleDateObj = new Date(dto.saleDate);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (Number.isNaN(saleDateObj.getTime()) || saleDateObj > today) {
      throw AppError.badRequest('Sale date cannot be in the future', 'INVALID_SALE_DATE');
    }

    const settledStatusId = await lookupService.getDetailId('APPLICATION_STATUS', 'SETTLED');
    const settledSettlementStatusId = await lookupService.getDetailId('SETTLEMENT_STATUS', 'SETTLED');

    await this.applicationRepo.update(id, userId, {
      salePrice: dto.salePrice,
      saleDate: dto.saleDate,
      statusId: settledStatusId,
      settlementStatusId: settledSettlementStatusId,
      closedAt: new Date(),
    });

    const updated = await this.getApplicationById(id, userId);
    const financials = calculateFinancials(updated);

    return {
      application: updated,
      financials,
    };
  }

  async updateSettlement(
    id: number,
    userId: number,
    dto: UpdateSettlementDto,
  ): Promise<IpoApplication> {
    await this.getApplicationById(id, userId);

    const settlementStatusId = await lookupService.getDetailId(
      'SETTLEMENT_STATUS',
      dto.settlementStatusCode,
    );

    await this.applicationRepo.update(id, userId, { settlementStatusId });
    return this.getApplicationById(id, userId);
  }

  async closeApplication(id: number, userId: number): Promise<any> {
    const app = await this.getApplicationById(id, userId);
    if (!app) {
      throw AppError.notFound(`IPO application with ID '${id}' not found`);
    }

    const closedStatusId = await lookupService.getDetailId('APPLICATION_STATUS', 'CLOSED');

    await this.applicationRepo.update(id, userId, {
      statusId: closedStatusId,
      closedAt: new Date(),
    });

    return this.getApplicationById(id, userId);
  }

  async getApplicationFinancialsById(id: number, userId: number): Promise<ApplicationFinancials> {
    const app = await this.getApplicationById(id, userId);
    return calculateFinancials(app);
  }
}

export const applicationService = new ApplicationService();
