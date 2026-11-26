import { AppError } from '../../common/errors/app-error.js';
import type { LookupDetail } from './lookup-detail.model.js';
import type { Lookup } from './lookup.model.js';
import { LookupRepository } from './lookup.repository.js';

export class LookupService {
  private lookupRepo: LookupRepository;

  constructor(lookupRepo = new LookupRepository()) {
    this.lookupRepo = lookupRepo;
  }

  async getAllLookups(): Promise<Lookup[]> {
    return this.lookupRepo.findAllLookups();
  }

  async getLookupByCode(code: string): Promise<Lookup> {
    const lookup = await this.lookupRepo.findByCode(code);
    if (!lookup) {
      throw AppError.notFound(`Lookup category '${code.toUpperCase()}' not found`);
    }
    return lookup;
  }

  async getLookupDetailsByCategory(categoryCode: string): Promise<LookupDetail[]> {
    const details = await this.lookupRepo.findDetailsByCategoryCode(categoryCode);
    if (!details || details.length === 0) {
      const categoryExists = await this.lookupRepo.findByCode(categoryCode);
      if (!categoryExists) {
        throw AppError.notFound(`Lookup category '${categoryCode.toUpperCase()}' not found`);
      }
    }
    return details;
  }

  async getDetailId(categoryCode: string, detailCode: string): Promise<number> {
    const detail = await this.lookupRepo.findDetailByCode(categoryCode, detailCode);
    if (!detail) {
      throw AppError.notFound(
        `Lookup detail '${detailCode.toUpperCase()}' not found in category '${categoryCode.toUpperCase()}'`,
      );
    }
    return detail.id;
  }
}

export const lookupService = new LookupService();
