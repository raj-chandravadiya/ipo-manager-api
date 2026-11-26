import { AppError } from '../../common/errors/app-error.js';
import { lookupService } from '../lookups/lookup.service.js';
import { UserRepository } from '../users/user.repository.js';
import type { DematAccount } from './demat-account.model.js';
import { DematAccountRepository } from './demat-account.repository.js';
import type {
  CreateDematAccountDto,
  DematFilterOptions,
  UpdateDematAccountDto,
} from './demat-account.types.js';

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
        const existingOwn = await this.dematRepo.findByPanAndUserId(user.panNumber, userId);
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
      const stats = statsMap.get(account.id) || { totalLinked: 0, activeLinked: 0, hasFunding: false };
      const isDeletionBlocked = stats.activeLinked > 0 || stats.hasFunding || stats.totalLinked > 0;
      const deletionBlockedReason = isDeletionBlocked
        ? `This holder has ${stats.activeLinked} linked active ${stats.activeLinked === 1 ? 'application' : 'applications'}. Linked holders cannot be deleted.`
        : null;

      return {
        ...plain,
        linkedApplicationsCount: stats.totalLinked,
        activeApplicationsCount: stats.activeLinked,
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

    const hasFunding = typeof (this.dematRepo as any).hasFundingSources === 'function'
      ? await (this.dematRepo as any).hasFundingSources(id)
      : false;

    const linkedApplications = typeof (this.dematRepo as any).findLinkedApplications === 'function'
      ? await (this.dematRepo as any).findLinkedApplications(id)
      : [];

    const isDeletionBlocked = stats.activeLinked > 0 || hasFunding || stats.totalLinked > 0;
    const deletionBlockedReason = isDeletionBlocked
      ? `This holder has ${stats.activeLinked} linked active ${stats.activeLinked === 1 ? 'application' : 'applications'}. Linked holders cannot be deleted.`
      : null;

    return {
      ...plain,
      linkedApplicationsCount: stats.totalLinked,
      activeApplicationsCount: stats.activeLinked,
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

    const updatePayload: Record<string, unknown> = {};

    if (dto.holderName !== undefined) {
      updatePayload.holderName = dto.holderName.trim();
    }
    if (dto.mobileNumber !== undefined) {
      updatePayload.mobileNumber = dto.mobileNumber.trim();
    }

    // If updating PAN, ensure it is not a THIRD_PARTY account and not duplicate
    if (dto.panNumber !== undefined) {
      const isThirdParty = existing.holderType?.code === 'THIRD_PARTY';
      if (isThirdParty) {
        throw AppError.badRequest('Cannot assign PAN number to a Third-Party account');
      }

      const normalizedPan = dto.panNumber.toUpperCase().trim();
      if (normalizedPan !== existing.panNumber) {
        const duplicate = await this.dematRepo.findByPanAndUserId(normalizedPan, userId);
        if (duplicate) {
          throw AppError.conflict(
            `A demat account with PAN '${normalizedPan}' already exists in your profile`,
            'DUPLICATE_PAN',
          );
        }
      }
      updatePayload.panNumber = normalizedPan;
    }

    await this.dematRepo.update(id, userId, updatePayload);
    return this.getDematAccountById(id, userId);
  }

  async deleteDematAccount(id: number, userId: number): Promise<void> {
    // 1. Verify existence and ownership
    await this.getDematAccountById(id, userId);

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
  }
}

export const dematAccountService = new DematAccountService();
