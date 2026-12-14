import { Op, type Transaction, type WhereOptions } from 'sequelize';
import { DematAccount } from '../demat-accounts/demat-account.model.js';
import { FundingSource } from '../funding-sources/funding-source.model.js';
import { Ipo } from '../ipos/ipo.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { IpoApplication } from './application.model.js';
import type { ApplicationFilterOptions } from './application.types.js';

export class ApplicationRepository {
  private getStandardIncludes(options: ApplicationFilterOptions = {}) {
    return [
      {
        model: Ipo,
        as: 'ipo',
        attributes: [
          'id',
          'companyName',
          'symbol',
          'statusId',
          'minPrice',
          'maxPrice',
          'lotSize',
          'gmpPrice',
          'gmpPercentage',
          'openDate',
          'closeDate',
          'allotmentDate',
          'listingPrice',
          'listingPercentage',
          'listingDate',
          'currentPrice',
          'currentPercentage',
          'currentPriceFetchedAt',
        ],
        include: [
          {
            model: LookupDetail,
            as: 'status',
            attributes: ['id', 'code', 'displayName'],
          },
          {
            model: LookupDetail,
            as: 'ipoType',
            attributes: ['id', 'code', 'displayName'],
          },
        ],
      },
      {
        model: DematAccount,
        as: 'dematAccount',
        attributes: ['id', 'holderName', 'panNumber', 'mobileNumber'],
        include: [
          {
            model: LookupDetail,
            as: 'holderType',
            attributes: ['id', 'code', 'displayName'],
          },
        ],
      },
      {
        model: FundingSource,
        as: 'fundingSource',
        attributes: ['id', 'investorName', 'displayLabel', 'upiId', 'accountLastFour'],
        include: [
          {
            model: LookupDetail,
            as: 'bank',
            attributes: ['id', 'code', 'displayName'],
          },
          {
            model: LookupDetail,
            as: 'fundingMethod',
            attributes: ['id', 'code', 'displayName'],
          },
        ],
      },
      {
        model: LookupDetail,
        as: 'applicationType',
        attributes: ['id', 'code', 'displayName'],
        ...(options.applicationType
          ? { where: { code: options.applicationType.toUpperCase() } }
          : {}),
      },
      {
        model: LookupDetail,
        as: 'category',
        attributes: ['id', 'code', 'displayName'],
        ...(options.category ? { where: { code: options.category.toUpperCase() } } : {}),
      },
      {
        model: LookupDetail,
        as: 'status',
        attributes: ['id', 'code', 'displayName'],
        ...(options.status
          ? {
              where:
                options.status.toUpperCase() === 'ALLOTMENT'
                  ? {
                      [Op.or]: [
                        { code: 'ALLOTMENT' },
                        { code: 'ALLOTTED' },
                        { code: 'NOT_ALLOTTED' },
                        { code: 'PARTIALLY_ALLOTTED' },
                      ],
                    }
                  : { code: options.status.toUpperCase() },
            }
          : {}),
      },
      {
        model: LookupDetail,
        as: 'settlementStatus',
        attributes: ['id', 'code', 'displayName'],
      },
    ];
  }

  async findAllByUserId(
    userId: number,
    options: ApplicationFilterOptions = {},
  ): Promise<{ rows: IpoApplication[]; count: number }> {
    const page = Math.max(1, options.page || 1);
    const limit = Math.min(100, Math.max(1, options.limit || 50));
    const offset = (page - 1) * limit;

    const where: WhereOptions = { userId };
    if (options.ipoId) where.ipoId = options.ipoId;
    if (options.dematAccountId) where.dematAccountId = options.dematAccountId;
    if (options.fundingSourceId) where.fundingSourceId = options.fundingSourceId;

    return IpoApplication.findAndCountAll({
      where,
      include: this.getStandardIncludes(options),
      order: [['createdAt', 'DESC']],
      limit,
      offset,
      distinct: true,
    });
  }

  async findByIdAndUserId(id: number, userId: number): Promise<IpoApplication | null> {
    return IpoApplication.findOne({
      where: { id, userId },
      include: this.getStandardIncludes(),
    });
  }

  async findByDematAndIpo(
    dematAccountId: number,
    ipoId: number,
    transaction?: Transaction,
  ): Promise<IpoApplication | null> {
    return IpoApplication.findOne({
      where: { dematAccountId, ipoId },
      include: [
        {
          model: LookupDetail,
          as: 'category',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
      transaction,
    });
  }

  async findAllByDematAndIpo(
    dematAccountId: number,
    ipoId: number,
    transaction?: Transaction,
  ): Promise<IpoApplication[]> {
    return IpoApplication.findAll({
      where: { dematAccountId, ipoId },
      include: [
        {
          model: LookupDetail,
          as: 'category',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
      transaction,
    });
  }

  async create(
    data: {
      userId: number;
      ipoId: number;
      dematAccountId: number;
      fundingSourceId: number;
      applicationTypeId: number;
      categoryId: number;
      lotsApplied: number;
      sharesApplied: number;
      appliedAmount: number;
      commissionRate: number;
      panNumber?: string | null;
      statusId: number;
      settlementStatusId: number;
    },
    transaction?: Transaction,
  ): Promise<IpoApplication> {
    return IpoApplication.create(data, { transaction });
  }

  async bulkCreate(
    items: Array<{
      userId: number;
      ipoId: number;
      dematAccountId: number;
      fundingSourceId: number;
      applicationTypeId: number;
      categoryId: number;
      lotsApplied: number;
      sharesApplied: number;
      appliedAmount: number;
      commissionRate: number;
      panNumber?: string | null;
      statusId: number;
      settlementStatusId: number;
    }>,
    transaction?: Transaction,
  ): Promise<IpoApplication[]> {
    return IpoApplication.bulkCreate(items, {
      transaction,
      returning: true,
    });
  }

  async update(
    id: number,
    userId: number,
    data: Partial<{
      lotsApplied: number;
      sharesApplied: number;
      appliedAmount: number;
      categoryId: number;
      commissionRate: number;
      fundingSourceId: number;
      statusId: number;
      sharesAllotted: number;
      allottedAmount: number;
      refundAmount: number;
      salePrice: number | null;
      saleDate: string | null;
      settlementStatusId: number;
      closedAt: Date | null;
    }>,
    transaction?: Transaction,
  ): Promise<IpoApplication | null> {
    const app = await this.findByIdAndUserId(id, userId);
    if (!app) return null;

    await app.update(data, { transaction });
    return app;
  }

  async delete(id: number, userId: number, transaction?: Transaction): Promise<boolean> {
    const count = await IpoApplication.destroy({
      where: { id, userId },
      transaction,
    });
    return count > 0;
  }
}
