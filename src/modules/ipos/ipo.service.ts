import { AppError } from '../../common/errors/app-error.js';
import { refreshIpoCurrentPricesIfStale } from '../../common/utils/current-price.util.js';
import { configurationService } from '../configurations/configuration.service.js';
import { lookupService } from '../lookups/lookup.service.js';
import type { Ipo } from './ipo.model.js';
import { IpoRepository } from './ipo.repository.js';
import type { CreateIpoDto, IpoFilterOptions, UpdateIpoDto } from './ipo.types.js';

export class IpoService {
  private ipoRepo: IpoRepository;

  constructor(ipoRepo = new IpoRepository()) {
    this.ipoRepo = ipoRepo;
  }

  async getIpos(options: IpoFilterOptions = {}) {
    const result = await this.ipoRepo.findAll(options);
    await refreshIpoCurrentPricesIfStale(result.ipos);
    return result;
  }

  async getIpoById(id: number): Promise<any> {
    const ipo = await this.ipoRepo.findById(id);
    if (!ipo) {
      throw AppError.notFound(`IPO with ID '${id}' not found`);
    }

    await refreshIpoCurrentPricesIfStale([ipo]);

    const plain =
      typeof (ipo as any).get === 'function'
        ? (ipo as any).get({ plain: true })
        : (ipo as any);

    const maxPrice = Number(plain.maxPrice || 0);
    const minPrice = Number(plain.minPrice || 0);
    const lotSize = Number(plain.lotSize || 1);
    const gmpPrice =
      plain.gmpPrice !== null && plain.gmpPrice !== undefined
        ? Number(plain.gmpPrice)
        : null;
    const listingPrice =
      plain.listingPrice !== null && plain.listingPrice !== undefined
        ? Number(plain.listingPrice)
        : null;
    const currentPrice =
      plain.currentPrice !== null && plain.currentPrice !== undefined
        ? Number(plain.currentPrice)
        : null;

    // Strict Backend Financial Calculations
    const minInvestment = Number((maxPrice * lotSize).toFixed(2));
    const estimatedListingPrice =
      gmpPrice !== null ? Number(((maxPrice || 0) + gmpPrice).toFixed(2)) : null;

    // Resolve registrar portal name and link strictly from configurations table
    let resolvedRegistrar = plain.registrar || null;
    let resolvedRegistrarUrl = plain.registrarUrl || null;

    if (plain.registrar || plain.registrarUrl) {
      const regConfig = await configurationService.resolveRegistrarFromConfig(
        plain.registrar || plain.registrarUrl,
      );
      if (regConfig) {
        resolvedRegistrar = regConfig.name;
        resolvedRegistrarUrl = regConfig.url;
      }
    }

    const listingGainPrice =
      listingPrice !== null ? Number((listingPrice - maxPrice).toFixed(2)) : null;

    const listingGainPercentage =
      listingPrice !== null && maxPrice > 0
        ? Number((((listingPrice - maxPrice) / maxPrice) * 100).toFixed(2))
        : plain.listingPercentage !== null && plain.listingPercentage !== undefined
        ? Number(plain.listingPercentage)
        : null;

    const currentGainFromIssuePrice =
      currentPrice !== null ? Number((currentPrice - maxPrice).toFixed(2)) : null;

    const currentGainFromIssuePercentage =
      currentPrice !== null && maxPrice > 0
        ? Number((((currentPrice - maxPrice) / maxPrice) * 100).toFixed(2))
        : null;

    const netReturnPerLot =
      currentPrice !== null
        ? Number(((currentPrice - maxPrice) * lotSize).toFixed(2))
        : listingGainPrice !== null
        ? Number((listingGainPrice * lotSize).toFixed(2))
        : null;

    const isProfit =
      currentPrice !== null
        ? currentPrice >= maxPrice
        : listingPrice !== null
        ? listingPrice >= maxPrice
        : true;

    // Standardized Category Display Names per user requirement
    const formatCategoryName = (code?: string, originalName?: string): string => {
      switch (code) {
        case 'QIB':
          return 'QIBs';
        case 'HNI':
          return 'HNIs';
        case 'HNI_10_PLUS':
          return 'bHNIs';
        case 'HNI_2_TO_10':
          return 'sHNIs';
        case 'RETAIL':
          return 'Retail';
        case 'EMPLOYEE':
          return 'Employees';
        case 'SHAREHOLDER':
          return 'Shareholders';
        default:
          if (originalName === 'Qualified Institutional Buyers') return 'QIBs';
          if (originalName === 'HNIs (Overall)') return 'HNIs';
          if (originalName === 'HNIs (10L+)') return 'bHNIs';
          if (originalName === 'HNIs (2-10L)') return 'sHNIs';
          if (originalName === 'Retail Individual Investors') return 'Retail';
          return originalName || code || 'Investor';
      }
    };

    const formattedSubscriptions = (plain.subscriptionDetails || []).map((s: any) => ({
      ...s,
      category: s.category
        ? {
            ...s.category,
            displayName: formatCategoryName(s.category.code, s.category.displayName),
          }
        : s.category,
    }));

    return {
      ...plain,
      registrar: resolvedRegistrar,
      registrarUrl: resolvedRegistrarUrl,
      minPrice,
      maxPrice,
      lotSize,
      minInvestment,
      estimatedListingPrice,
      listingGainPrice,
      listingGainPercentage,
      currentGainFromIssuePrice,
      currentGainFromIssuePercentage,
      netReturnPerLot,
      isProfit,
      subscriptionDetails: formattedSubscriptions,
      subscriptions: formattedSubscriptions,
    };
  }

  async createIpo(dto: CreateIpoDto): Promise<Ipo> {
    // 1. Check for duplicates
    const existing = await this.ipoRepo.findByNameOrSymbol(dto.companyName, dto.symbol);
    if (existing) {
      throw AppError.conflict(
        `An IPO with company name '${dto.companyName}' or symbol '${dto.symbol || ''}' already exists`,
        'DUPLICATE_IPO',
      );
    }

    // 2. Resolve lookup IDs
    const ipoTypeId = await lookupService.getDetailId('IPO_TYPE', dto.ipoTypeCode);
    const statusId = await lookupService.getDetailId('IPO_STATUS', dto.statusCode);

    // GMP percentage calculation relative to maxPrice
    let gmpPercentage = dto.gmpPercentage ?? null;
    const gmpPrice = dto.gmpPrice ?? 0;
    if (gmpPercentage === null && dto.maxPrice > 0) {
      gmpPercentage = Number(((gmpPrice / dto.maxPrice) * 100).toFixed(2));
    }

    // Calculate listing percentage and current percentage against maxPrice
    let listingPercentage = dto.listingPercentage ?? null;
    if (
      listingPercentage === null &&
      dto.listingPrice !== undefined &&
      dto.listingPrice !== null &&
      dto.maxPrice > 0
    ) {
      listingPercentage = Number(
        (((dto.listingPrice - dto.maxPrice) / dto.maxPrice) * 100).toFixed(2),
      );
    }

    let currentPercentage = dto.currentPercentage ?? null;
    if (
      currentPercentage === null &&
      dto.currentPrice !== undefined &&
      dto.currentPrice !== null &&
      dto.maxPrice > 0
    ) {
      currentPercentage = Number(
        (((dto.currentPrice - dto.maxPrice) / dto.maxPrice) * 100).toFixed(2),
      );
    }

    // 3. Create record
    return this.ipoRepo.create({
      companyName: dto.companyName,
      symbol: dto.symbol,
      ipoTypeId,
      statusId,
      minPrice: dto.minPrice,
      maxPrice: dto.maxPrice,
      lotSize: dto.lotSize,
      issueSize: dto.issueSize,
      gmpPrice,
      gmpPercentage,
      listingPrice: dto.listingPrice ?? null,
      listingPercentage,
      currentPrice: dto.currentPrice ?? null,
      currentPercentage,
      currentPriceFetchedAt:
        dto.currentPriceFetchedAt !== undefined
          ? dto.currentPriceFetchedAt
          : dto.currentPrice !== undefined && dto.currentPrice !== null
            ? new Date()
            : null,
      openDate: dto.openDate,
      closeDate: dto.closeDate,
      allotmentDate: dto.allotmentDate,
      listingDate: dto.listingDate,
      leadManagers: dto.leadManagers,
      registrar: dto.registrar || null,
      registrarUrl: dto.registrarUrl || null,
      isAllotmentDeclared: dto.isAllotmentDeclared ?? false,
      allotmentDeclaredAt: dto.allotmentDeclaredAt ? new Date(dto.allotmentDeclaredAt) : null,
      isManualCreation: dto.isManualCreation ?? true,
    });
  }

  async updateIpo(id: number, dto: UpdateIpoDto): Promise<Ipo> {
    const existing = await this.getIpoById(id);

    const updatePayload: Record<string, unknown> = {
      isManualCreation: true, // Manual admin edits are protected
    };

    if (dto.companyName !== undefined) updatePayload.companyName = dto.companyName.trim();
    if (dto.symbol !== undefined) updatePayload.symbol = dto.symbol ? dto.symbol.trim() : null;
    if (dto.minPrice !== undefined) updatePayload.minPrice = dto.minPrice;
    if (dto.maxPrice !== undefined) updatePayload.maxPrice = dto.maxPrice;
    if (dto.lotSize !== undefined) updatePayload.lotSize = dto.lotSize;
    if (dto.issueSize !== undefined) updatePayload.issueSize = dto.issueSize;

    const effectiveMaxPrice = dto.maxPrice !== undefined ? dto.maxPrice : existing.maxPrice;

    if (dto.gmpPrice !== undefined) {
      updatePayload.gmpPrice = dto.gmpPrice;
      if (dto.gmpPercentage === undefined && effectiveMaxPrice > 0) {
        updatePayload.gmpPercentage = Number(((dto.gmpPrice / effectiveMaxPrice) * 100).toFixed(2));
      }
    }
    if (dto.gmpPercentage !== undefined) {
      updatePayload.gmpPercentage = dto.gmpPercentage;
    }

    if (dto.listingPrice !== undefined) {
      updatePayload.listingPrice = dto.listingPrice;
      if (dto.listingPrice !== null && effectiveMaxPrice > 0) {
        updatePayload.listingPercentage = Number(
          (((dto.listingPrice - effectiveMaxPrice) / effectiveMaxPrice) * 100).toFixed(2),
        );
      } else {
        updatePayload.listingPercentage = null;
      }
    } else if (dto.listingPercentage !== undefined) {
      updatePayload.listingPercentage = dto.listingPercentage;
    }

    if (dto.currentPrice !== undefined) {
      updatePayload.currentPrice = dto.currentPrice;
      updatePayload.currentPriceFetchedAt = dto.currentPrice !== null ? new Date() : null;
      if (dto.currentPrice !== null && effectiveMaxPrice > 0) {
        updatePayload.currentPercentage = Number(
          (((dto.currentPrice - effectiveMaxPrice) / effectiveMaxPrice) * 100).toFixed(2),
        );
      } else {
        updatePayload.currentPercentage = null;
      }
    } else if (dto.currentPercentage !== undefined) {
      updatePayload.currentPercentage = dto.currentPercentage;
    }

    if (dto.openDate !== undefined) updatePayload.openDate = dto.openDate;
    if (dto.closeDate !== undefined) updatePayload.closeDate = dto.closeDate;
    if (dto.allotmentDate !== undefined) updatePayload.allotmentDate = dto.allotmentDate;
    if (dto.listingDate !== undefined) updatePayload.listingDate = dto.listingDate;
    if (dto.leadManagers !== undefined) updatePayload.leadManagers = dto.leadManagers;
    if (dto.registrar !== undefined) updatePayload.registrar = dto.registrar;
    if (dto.registrarUrl !== undefined) updatePayload.registrarUrl = dto.registrarUrl;
    if (dto.isAllotmentDeclared !== undefined)
      updatePayload.isAllotmentDeclared = dto.isAllotmentDeclared;
    if (dto.allotmentDeclaredAt !== undefined) {
      updatePayload.allotmentDeclaredAt = dto.allotmentDeclaredAt
        ? new Date(dto.allotmentDeclaredAt)
        : null;
    }

    if (dto.ipoTypeCode) {
      updatePayload.ipoTypeId = await lookupService.getDetailId('IPO_TYPE', dto.ipoTypeCode);
    }

    if (dto.statusCode) {
      updatePayload.statusId = await lookupService.getDetailId('IPO_STATUS', dto.statusCode);
    }

    const updated = await this.ipoRepo.update(id, updatePayload);
    if (!updated) {
      throw AppError.notFound(`IPO with ID '${id}' not found`);
    }

    return this.getIpoById(id);
  }

  async deleteIpo(id: number): Promise<void> {
    // 1. Verify existence
    await this.getIpoById(id);

    // 2. Safeguard: Block deletion if applications exist (Rule 16)
    const hasApps = await this.ipoRepo.hasApplications(id);
    if (hasApps) {
      throw AppError.badRequest(
        'Cannot delete IPO because applications have already been submitted against it',
        'CANNOT_DELETE_ACTIVE_IPO',
      );
    }

    await this.ipoRepo.delete(id);
  }
}

export const ipoService = new IpoService();
