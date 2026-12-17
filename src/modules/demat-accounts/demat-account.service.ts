import { AppError } from '../../common/errors/app-error.js';
import { sequelize } from '../../config/database.js';
import { AllotmentCheck } from '../allotment/allotment-check.model.js';
import { IpoApplication } from '../applications/application.model.js';
import { FundingSource } from '../funding-sources/funding-source.model.js';
import { formatDisplayLabel } from '../funding-sources/funding-source.service.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { lookupService } from '../lookups/lookup.service.js';
import { UserRepository } from '../users/user.repository.js';
import type { DematAccount } from './demat-account.model.js';
import { DematAccountRepository } from './demat-account.repository.js';
import type {
  CreateDematAccountDto,
  DematFilterOptions,
  UpdateDematAccountDto,
} from './demat-account.types.js';

function buildDeletionBlockInfo(totalLinked: number, fundingCount: number) {
  const isDeletionBlocked = totalLinked > 0 || fundingCount > 0;
  if (!isDeletionBlocked) {
    return { isDeletionBlocked: false, deletionBlockedReason: null };
  }

  const parts: string[] = [];
  if (totalLinked > 0) {
    parts.push(`${totalLinked} linked ${totalLinked === 1 ? 'application' : 'applications'}`);
  }
  if (fundingCount > 0) {
    parts.push(`${fundingCount} linked funding ${fundingCount === 1 ? 'source' : 'sources'}`);
  }

  return {
    isDeletionBlocked: true,
    deletionBlockedReason: `This holder has ${parts.join(' and ')}. Use force delete to permanently remove associated records.`,
  };
}

export class DematAccountService {
  private dematRepo: DematAccountRepository;
  private userRepo: UserRepository;

  constructor(dematRepo = new DematAccountRepository(), userRepo = new UserRepository()) {
    this.dematRepo = dematRepo;
    this.userRepo = userRepo;
  }

  async getDematAccounts(
    userId: number,
    options: DematFilterOptions = {},
  ): Promise<any[]> {
    // Ensure the registered user has their primary 'OWN' account created automatically
    try {
      const user = await this.userRepo.findById(userId);
      if (user && user.panNumber) {
        const existingOwn = await this.dematRepo.findOwnByUserId(userId);
        if (!existingOwn) {
          const ownHolderTypeId = await lookupService.getDetailId('ACCOUNT_HOLDER_TYPE', 'OWN');
          await this.dematRepo.create({
            userId,
            holderTypeId: ownHolderTypeId,
            holderName: user.name,
            panNumber: user.panNumber,
            mobileNumber: user.mobileNumber,
          });
        }
      }
    } catch {
      // Ignore if user profile lookup fails or already exists
    }

    const accounts = await this.dematRepo.findAllByUserId(userId, options);
    if (!accounts || accounts.length === 0) return [];

    const accountIds = accounts.map((a) => a.id);
    const statsMap = typeof (this.dematRepo as any).getStatsForAccounts === 'function'
      ? await (this.dematRepo as any).getStatsForAccounts(accountIds)
      : new Map();

    return accounts.map((account) => {
      const plain = typeof (account as any).get === 'function' ? (account as any).get({ plain: true }) : account;
      const stats = statsMap.get(account.id) || {
        totalLinked: 0,
        activeLinked: 0,
        hasFunding: false,
        fundingCount: 0,
      };
      const fundingCount = Number(stats.fundingCount ?? (stats.hasFunding ? 1 : 0));
      const { isDeletionBlocked, deletionBlockedReason } = buildDeletionBlockInfo(
        stats.totalLinked,
        fundingCount,
      );

      return {
        ...plain,
        linkedApplicationsCount: stats.totalLinked,
        activeApplicationsCount: stats.activeLinked,
        linkedFundingSourcesCount: fundingCount,
        isDeletionBlocked,
        deletionBlockedReason,
      };
    });
  }

  async getDematAccountById(id: number, userId: number): Promise<any> {
    const account = await this.dematRepo.findByIdAndUserId(id, userId);
    if (!account) {
      throw AppError.notFound(`Demat account with ID '${id}' not found`);
    }

    const plain = typeof (account as any).get === 'function' ? (account as any).get({ plain: true }) : account;

    const stats = typeof (this.dematRepo as any).getApplicationStats === 'function'
      ? await (this.dematRepo as any).getApplicationStats(id)
      : { totalLinked: 0, activeLinked: 0 };

    const fundingCount = typeof (this.dematRepo as any).getFundingSourcesCount === 'function'
      ? await (this.dematRepo as any).getFundingSourcesCount(id)
      : (await this.dematRepo.hasFundingSources(id)) ? 1 : 0;

    const linkedApplications = typeof (this.dematRepo as any).findLinkedApplications === 'function'
      ? await (this.dematRepo as any).findLinkedApplications(id)
      : [];

    const { isDeletionBlocked, deletionBlockedReason } = buildDeletionBlockInfo(
      stats.totalLinked,
      fundingCount,
    );

    return {
      ...plain,
      linkedApplicationsCount: stats.totalLinked,
      activeApplicationsCount: stats.activeLinked,
      linkedFundingSourcesCount: fundingCount,
      isDeletionBlocked,
      deletionBlockedReason,
      linkedApplications,
    };
  }

  async createDematAccount(userId: number, dto: CreateDematAccountDto): Promise<DematAccount> {
    const holderTypeId = await lookupService.getDetailId('ACCOUNT_HOLDER_TYPE', dto.holderTypeCode);

    let holderName = dto.holderName?.trim() || '';
    let panNumber: string | null = dto.panNumber ? dto.panNumber.toUpperCase().trim() : null;
    let mobileNumber = dto.mobileNumber?.trim() || '';

    // 1. OWN Account Rules (Sections 14)
    if (dto.holderTypeCode === 'OWN') {
      const user = await this.userRepo.findById(userId);
      if (!user) {
        throw AppError.notFound('Authenticated user profile not found');
      }

      // Auto-populate from authenticated user registration data
      holderName = holderName || user.name;
      panNumber = user.panNumber;
      mobileNumber = mobileNumber || user.mobileNumber;

      // Check if user already created an OWN account
      const existingOwn = await this.dematRepo.findByPanAndUserId(panNumber, userId);
      if (existingOwn) {
        throw AppError.conflict(
          'An OWN demat account for your PAN number already exists',
          'DUPLICATE_OWN_ACCOUNT',
        );
      }
    }

    // 2. FAMILY_FRIEND Account Rules (Section 15)
    if (dto.holderTypeCode === 'FAMILY_FRIEND') {
      if (!holderName)
        throw AppError.badRequest('Holder name is required for Family/Friend account');
      if (!panNumber) throw AppError.badRequest('PAN number is required for Family/Friend account');
      if (!mobileNumber)
        throw AppError.badRequest('Mobile number is required for Family/Friend account');

      const existingPan = await this.dematRepo.findByPanAndUserId(panNumber, userId);
      if (existingPan) {
        throw AppError.conflict(
          `A demat account with PAN '${panNumber}' already exists in your profile`,
          'DUPLICATE_PAN',
        );
      }
    }

    // 3. THIRD_PARTY Account Rules (Section 16)
    if (dto.holderTypeCode === 'THIRD_PARTY') {
      if (!holderName) throw AppError.badRequest('Holder name is required for Third-Party contact');
      if (!mobileNumber)
        throw AppError.badRequest('Mobile number is required for Third-Party contact');
      // DO NOT ask for or store PAN for third-party contacts
      panNumber = null;
    }

    const created = await this.dematRepo.create({
      userId,
      holderTypeId,
      holderName,
      panNumber,
      mobileNumber,
    });

    return this.getDematAccountById(created.id, userId);
  }

  async updateDematAccount(
    id: number,
    userId: number,
    dto: UpdateDematAccountDto,
  ): Promise<DematAccount> {
    const existing = await this.getDematAccountById(id, userId);

    const updatePayload: Partial<{
      holderTypeId: number;
      holderName: string;
      panNumber: string | null;
      mobileNumber: string;
    }> = {};

    const currentHolderTypeCode = existing.holderType?.code as string | undefined;
    let effectiveHolderTypeCode = currentHolderTypeCode || 'FAMILY_FRIEND';

    if (dto.holderTypeCode !== undefined && dto.holderTypeCode !== currentHolderTypeCode) {
      if (currentHolderTypeCode === 'OWN') {
        throw AppError.badRequest('Primary Self (OWN) holder type cannot be changed');
      }
      updatePayload.holderTypeId = await lookupService.getDetailId(
        'ACCOUNT_HOLDER_TYPE',
        dto.holderTypeCode,
      );
      effectiveHolderTypeCode = dto.holderTypeCode;
    }

    const nextHolderName =
      dto.holderName !== undefined ? dto.holderName.trim() : existing.holderName;
    if (dto.holderName !== undefined) {
      updatePayload.holderName = nextHolderName;
    }
    if (dto.mobileNumber !== undefined) {
      updatePayload.mobileNumber = dto.mobileNumber.trim();
    }

    let nextPanForApps: string | null | undefined = undefined;
    const normalizedInputPan =
      dto.panNumber === undefined || dto.panNumber === null
        ? dto.panNumber
        : dto.panNumber.toUpperCase().trim() || null;

    if (effectiveHolderTypeCode === 'THIRD_PARTY') {
      if (typeof normalizedInputPan === 'string' && normalizedInputPan.length > 0) {
        throw AppError.badRequest('Cannot assign PAN number to a Third-Party account');
      }
      if (currentHolderTypeCode !== 'THIRD_PARTY' && existing.panNumber !== null) {
        updatePayload.panNumber = null;
      }
    } else {
      if (normalizedInputPan === null || normalizedInputPan === '') {
        throw AppError.badRequest(
          'PAN number is required for Self and Family / Friend accounts',
        );
      }

      const candidatePan =
        typeof normalizedInputPan === 'string' ? normalizedInputPan : existing.panNumber;

      if (!candidatePan) {
        throw AppError.badRequest(
          'PAN number is required for Self and Family / Friend accounts',
        );
      }

      if (normalizedInputPan !== undefined) {
        if (normalizedInputPan !== existing.panNumber) {
          const duplicate = await this.dematRepo.findByPanAndUserId(normalizedInputPan, userId);
          if (duplicate && duplicate.id !== id) {
            throw AppError.conflict(
              `A demat account with PAN '${normalizedInputPan}' already exists in your profile`,
              'DUPLICATE_PAN',
            );
          }
        }
        updatePayload.panNumber = normalizedInputPan;
        if (existing.panNumber && normalizedInputPan !== existing.panNumber) {
          nextPanForApps = normalizedInputPan;
        }
      }
    }

    await sequelize.transaction(async (transaction) => {
      await this.dematRepo.update(id, userId, updatePayload, transaction);

      if (nextPanForApps && existing.panNumber) {
        await IpoApplication.update(
          { panNumber: nextPanForApps },
          {
            where: {
              dematAccountId: id,
              userId,
              panNumber: existing.panNumber,
            },
            transaction,
          },
        );
      }

      if (dto.holderName !== undefined && nextHolderName !== existing.holderName) {
        const linkedFunding = await FundingSource.findAll({
          where: { dematAccountId: id, userId },
          include: [
            { model: LookupDetail, as: 'bank', attributes: ['code'] },
            { model: LookupDetail, as: 'fundingMethod', attributes: ['code'] },
          ],
          transaction,
        });

        for (const fs of linkedFunding) {
          const displayLabel = formatDisplayLabel(
            nextHolderName,
            fs.bank?.code || 'BANK',
            fs.fundingMethod?.code || 'UPI',
            fs.upiId,
            fs.accountLastFour,
          );
          await fs.update(
            {
              investorName: nextHolderName,
              displayLabel,
            },
            { transaction },
          );
        }
      }
    });

    return this.getDematAccountById(id, userId);
  }

  async deleteDematAccount(id: number, userId: number, force = false): Promise<void> {
    // 1. Verify existence and ownership
    const existing = await this.getDematAccountById(id, userId);

    if (!force) {
      // 2. Safeguard Rule 14: Can a Demat Account be deleted if applications reference it? NO
      const hasApps = await this.dematRepo.hasApplications(id);
      if (hasApps) {
        throw AppError.badRequest(
          'Cannot delete demat account because IPO applications are currently linked to it',
          'CANNOT_DELETE_LINKED_ACCOUNT',
        );
      }

      // 3. Safeguard: Block deletion if referenced by funding sources
      const hasFunding = await this.dematRepo.hasFundingSources(id);
      if (hasFunding) {
        throw AppError.badRequest(
          'Cannot delete demat account because funding sources are linked to it',
          'CANNOT_DELETE_LINKED_ACCOUNT',
        );
      }

      await this.dematRepo.delete(id, userId);
      return;
    }

    // Force delete inside a transaction: remove linked allotment checks, applications,
    // unused funding sources (or detach funding sources still used by other accounts), and account
    await sequelize.transaction(async (transaction) => {
      const linkedApps = await IpoApplication.findAll({
        where: { dematAccountId: id, userId },
        attributes: ['id'],
        transaction,
      });

      const appIds = linkedApps.map((app) => app.id);
      if (appIds.length > 0) {
        await AllotmentCheck.destroy({
          where: { applicationId: appIds },
          transaction,
        });

        await IpoApplication.destroy({
          where: { id: appIds, userId },
          transaction,
        });
      }

      const linkedFunding = await FundingSource.findAll({
        where: { dematAccountId: id, userId },
        transaction,
      });

      let otherInvestorTypeId: number | null = null;
      for (const fs of linkedFunding) {
        const remainingApps = await IpoApplication.count({
          where: { fundingSourceId: fs.id },
          transaction,
        });

        if (remainingApps === 0) {
          await FundingSource.destroy({
            where: { id: fs.id, userId },
            transaction,
          });
        } else {
          if (otherInvestorTypeId === null) {
            otherInvestorTypeId = await lookupService.getDetailId(
              'FUNDING_SOURCE_TYPE',
              'OTHER_INVESTOR',
            );
          }
          await fs.update(
            {
              sourceTypeId: otherInvestorTypeId,
              dematAccountId: null,
              mobileNumber: fs.mobileNumber || existing.mobileNumber || null,
            },
            { transaction },
          );
        }
      }

      const deleted = await this.dematRepo.delete(id, userId, transaction);
      if (!deleted) {
        throw AppError.notFound(`Demat account with ID '${id}' not found`);
      }
    });
  }
}

export const dematAccountService = new DematAccountService();
