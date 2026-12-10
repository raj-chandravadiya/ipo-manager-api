import { AppError } from '../../common/errors/app-error.js';
import { DematAccountRepository } from '../demat-accounts/demat-account.repository.js';
import { lookupService } from '../lookups/lookup.service.js';
import type { FundingSource } from './funding-source.model.js';
import { FundingSourceRepository } from './funding-source.repository.js';
import type {
  CreateFundingSourceDto,
  FundingMethodCode,
  FundingSourceFilterOptions,
  UpdateFundingSourceDto,
} from './funding-source.types.js';

export function getBankFirstWord(bankCodeOrName: string): string {
  if (!bankCodeOrName) return 'Bank';
  const clean = bankCodeOrName.trim();
  const upper = clean.toUpperCase();

  if (upper === 'SBI' || upper.startsWith('STATE BANK')) return 'SBI';
  if (upper === 'BOB' || upper.startsWith('BANK OF BARODA')) return 'BOB';
  if (upper === 'PNB' || upper.startsWith('PUNJAB NATIONAL')) return 'PNB';

  return clean.split(/\s+/)[0] || 'Bank';
}

export function formatDisplayLabel(
  investorName: string,
  bankCodeOrName: string,
  fundingMethodCode: string,
  upiId?: string | null,
  accountLastFour?: string | null,
): string {
  const cleanName = investorName.trim();
  const bankFirstWord = getBankFirstWord(bankCodeOrName);
  if (fundingMethodCode === 'UPI') {
    return `${cleanName} (${bankFirstWord} - ${upiId?.trim() || ''})`;
  }
  return `${cleanName} (${bankFirstWord} - ****${accountLastFour?.trim() || ''})`;
}

export class FundingSourceService {
  private fundingRepo: FundingSourceRepository;
  private dematRepo: DematAccountRepository;

  constructor(
    fundingRepo = new FundingSourceRepository(),
    dematRepo = new DematAccountRepository(),
  ) {
    this.fundingRepo = fundingRepo;
    this.dematRepo = dematRepo;
  }

  async getFundingSources(
    userId: number,
    options: FundingSourceFilterOptions = {},
  ): Promise<any[]> {
    const sources = await this.fundingRepo.findAllByUserId(userId, options);
    if (!sources || sources.length === 0) return [];

    const sourceIds = sources.map((s) => s.id);
    const countMap = typeof this.fundingRepo.getApplicationCounts === 'function'
      ? await this.fundingRepo.getApplicationCounts(sourceIds)
      : new Map();

    return sources.map((source) => {
      const plain = typeof (source as any).get === 'function' ? (source as any).get({ plain: true }) : source;
      const count = countMap.get(source.id) || 0;
      return {
        ...plain,
        linkedApplicationsCount: count,
        isDeletionBlocked: count > 0,
        deletionBlockedReason: count > 0
          ? `This funding source has ${count} linked ${count === 1 ? 'application' : 'applications'} and cannot be deleted.`
          : null,
      };
    });
  }

  async getFundingSourceById(id: number, userId: number): Promise<any> {
    const source = await this.fundingRepo.findByIdAndUserId(id, userId);
    if (!source) {
      throw AppError.notFound(`Funding source with ID '${id}' not found`);
    }

    const plain = typeof (source as any).get === 'function' ? (source as any).get({ plain: true }) : source;
    const stats = typeof (this.fundingRepo as any).getApplicationStats === 'function'
      ? await (this.fundingRepo as any).getApplicationStats(id)
      : {
          totalLinked: await this.fundingRepo.getApplicationCount(id),
          activeLinked: 0,
        };
    const linkedApplications = typeof (this.fundingRepo as any).findLinkedApplications === 'function'
      ? await (this.fundingRepo as any).findLinkedApplications(id)
      : [];
    const hasApps = stats.totalLinked > 0 || (await this.fundingRepo.hasApplications(id));

    return {
      ...plain,
      linkedApplicationsCount: stats.totalLinked,
      activeApplicationsCount: stats.activeLinked,
      linkedApplications,
      isDeletionBlocked: hasApps,
      deletionBlockedReason: hasApps
        ? `This funding source has ${stats.totalLinked} linked ${stats.totalLinked === 1 ? 'application' : 'applications'} and cannot be deleted.`
        : null,
    };
  }

  async createFundingSource(userId: number, dto: CreateFundingSourceDto): Promise<FundingSource> {
    const sourceTypeId = await lookupService.getDetailId('FUNDING_SOURCE_TYPE', dto.sourceTypeCode);
    const bankId = await lookupService.getDetailId('BANK', dto.bankCode);
    const fundingMethodId = await lookupService.getDetailId(
      'FUNDING_METHOD',
      dto.fundingMethodCode,
    );

    let investorName = '';
    let dematAccountId: number | null = null;
    let mobileNumber: string | null = null;

    if (dto.sourceTypeCode === 'EXISTING_INVESTOR') {
      if (!dto.dematAccountId) {
        throw AppError.badRequest(
          'Demat account ID is required for Existing Investor funding source',
        );
      }
      const demat = await this.dematRepo.findByIdAndUserId(dto.dematAccountId, userId);
      if (!demat) {
        throw AppError.notFound(
          `Demat account with ID '${dto.dematAccountId}' not found in your profile`,
        );
      }
      investorName = demat.holderName;
      dematAccountId = demat.id;
      mobileNumber = null;
    } else {
      if (!dto.investorName?.trim()) {
        throw AppError.badRequest('Investor name is required for Other Investor funding source');
      }
      investorName = dto.investorName.trim();
      dematAccountId = null;
      if (!dto.mobileNumber?.trim()) {
        throw AppError.badRequest('Mobile number is required for Other Investor funding source');
      }
      mobileNumber = dto.mobileNumber.trim();
    }

    let upiId: string | null = null;
    let accountLastFour: string | null = null;

    if (dto.fundingMethodCode === 'UPI') {
      if (!dto.upiId?.trim()) {
        throw AppError.badRequest('UPI ID is required for UPI funding method');
      }
      upiId = dto.upiId.trim();
    } else if (dto.fundingMethodCode === 'NETBANKING') {
      if (!dto.accountLastFour?.trim() || !/^\d{4}$/.test(dto.accountLastFour.trim())) {
        throw AppError.badRequest(
          'Account last 4 digits are required for Net Banking (must be 4 digits)',
        );
      }
      accountLastFour = dto.accountLastFour.trim();
    }

    const displayLabel = formatDisplayLabel(
      investorName,
      dto.bankCode,
      dto.fundingMethodCode,
      upiId,
      accountLastFour,
    );

    const created = await this.fundingRepo.create({
      userId,
      sourceTypeId,
      dematAccountId,
      investorName,
      mobileNumber,
      bankId,
      fundingMethodId,
      upiId,
      accountLastFour,
      displayLabel,
    });

    return this.getFundingSourceById(created.id, userId);
  }

  async updateFundingSource(
    id: number,
    userId: number,
    dto: UpdateFundingSourceDto,
  ): Promise<FundingSource> {
    const existing = await this.getFundingSourceById(id, userId);

    let bankId = existing.bankId;
    let bankCode = existing.bank?.code || 'HDFC';
    if (dto.bankCode) {
      bankId = await lookupService.getDetailId('BANK', dto.bankCode);
      bankCode = dto.bankCode;
    }

    let fundingMethodId = existing.fundingMethodId;
    let fundingMethodCode = (existing.fundingMethod?.code as FundingMethodCode) || 'UPI';
    if (dto.fundingMethodCode) {
      fundingMethodId = await lookupService.getDetailId('FUNDING_METHOD', dto.fundingMethodCode);
      fundingMethodCode = dto.fundingMethodCode;
    }

    let investorName = existing.investorName;
    let dematAccountId = existing.dematAccountId;
    let mobileNumber = existing.mobileNumber;

    if (dto.dematAccountId !== undefined && existing.sourceType?.code === 'EXISTING_INVESTOR') {
      if (!dto.dematAccountId) {
        throw AppError.badRequest('Demat account ID cannot be empty for Existing Investor');
      }
      const demat = await this.dematRepo.findByIdAndUserId(dto.dematAccountId, userId);
      if (!demat) {
        throw AppError.notFound(
          `Demat account with ID '${dto.dematAccountId}' not found in your profile`,
        );
      }
      dematAccountId = demat.id;
      investorName = demat.holderName;
      mobileNumber = null;
    } else if (dto.investorName !== undefined && existing.sourceType?.code === 'OTHER_INVESTOR') {
      if (!dto.investorName.trim()) {
        throw AppError.badRequest('Investor name cannot be empty');
      }
      investorName = dto.investorName.trim();
    }

    if (dto.mobileNumber !== undefined && existing.sourceType?.code === 'OTHER_INVESTOR') {
      mobileNumber = dto.mobileNumber ? dto.mobileNumber.trim() : null;
    }

    let upiId = existing.upiId;
    let accountLastFour = existing.accountLastFour;

    if (fundingMethodCode === 'UPI') {
      if (dto.upiId !== undefined) {
        if (!dto.upiId?.trim()) {
          throw AppError.badRequest('UPI ID cannot be empty');
        }
        upiId = dto.upiId.trim();
      }
      accountLastFour = null;
    } else if (fundingMethodCode === 'NETBANKING') {
      if (dto.accountLastFour !== undefined) {
        if (!dto.accountLastFour?.trim() || !/^\d{4}$/.test(dto.accountLastFour.trim())) {
          throw AppError.badRequest('Account last 4 digits must be exactly 4 digits');
        }
        accountLastFour = dto.accountLastFour.trim();
      }
      upiId = null;
    }

    const displayLabel = formatDisplayLabel(
      investorName,
      bankCode,
      fundingMethodCode,
      upiId,
      accountLastFour,
    );

    await this.fundingRepo.update(id, userId, {
      bankId,
      fundingMethodId,
      dematAccountId,
      investorName,
      mobileNumber,
      upiId,
      accountLastFour,
      displayLabel,
    });

    return this.getFundingSourceById(id, userId);
  }

  async deleteFundingSource(id: number, userId: number): Promise<void> {
    await this.getFundingSourceById(id, userId);

    // Rule 15: Can a Funding Source be deleted if applications reference it? NO
    const hasApps = await this.fundingRepo.hasApplications(id);
    if (hasApps) {
      throw AppError.badRequest(
        'Cannot delete funding source because IPO applications are currently linked to it',
        'CANNOT_DELETE_LINKED_SOURCE',
      );
    }

    await this.fundingRepo.delete(id, userId);
  }
}

export const fundingSourceService = new FundingSourceService();
