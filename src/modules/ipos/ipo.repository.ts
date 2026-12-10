import { Op, type Transaction } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { IpoSubscriptionDetail } from './ipo-subscription-detail.model.js';
import { Ipo } from './ipo.model.js';
import type { IpoFilterOptions } from './ipo.types.js';

export class IpoRepository {
  async findAll(options: IpoFilterOptions = {}): Promise<{
    ipos: Ipo[];
    total: number;
    page: number;
    totalPages: number;
  }> {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 20));
    const offset = (page - 1) * limit;

    const whereClause: Record<string, unknown> = {};

    if (options.search && options.search.trim()) {
      const searchPattern = `%${options.search.trim()}%`;
      whereClause[Op.or as unknown as string] = [
        { companyName: { [Op.iLike]: searchPattern } },
        { symbol: { [Op.iLike]: searchPattern } },
      ];
    }

    const ipoTypeFilter =
      options.ipoType && options.ipoType.toUpperCase() !== 'ALL'
        ? options.ipoType.toUpperCase()
        : null;

    const statusFilter =
      options.status && options.status.toUpperCase() !== 'ALL'
        ? options.status.toUpperCase()
        : null;

    const includeOptions: Array<Record<string, unknown>> = [
      {
        model: LookupDetail,
        as: 'ipoType',
        attributes: ['id', 'code', 'displayName'],
        ...(ipoTypeFilter ? { where: { code: ipoTypeFilter } } : {}),
      },
      {
        model: LookupDetail,
        as: 'status',
        attributes: ['id', 'code', 'displayName'],
        ...(statusFilter ? { where: { code: statusFilter } } : {}),
      },
    ];

    const openDateSortOrder: 'ASC' | 'DESC' =
      statusFilter === 'OPEN' || statusFilter === 'UPCOMING' ? 'ASC' : 'DESC';

    const { rows: ipos, count: total } = await Ipo.findAndCountAll({
      where: whereClause,
      attributes: [
        'id',
        'companyName',
        'symbol',
        'statusId',
        'minPrice',
        'maxPrice',
        'lotSize',
        'issueSize',
        'openDate',
        'closeDate',
        'allotmentDate',
        'listingDate',
        'gmpPrice',
        'gmpPercentage',
        'listingPrice',
        'listingPercentage',
        'currentPrice',
        'currentPercentage',
        'currentPriceFetchedAt',
        'registrar',
        'registrarUrl',
        'isAllotmentDeclared',
      ],
      include: includeOptions,
      distinct: true,
      order: [
        ['openDate', openDateSortOrder],
        ['id', openDateSortOrder],
      ],
      limit,
      offset,
    });

    return {
      ipos,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Returns all IPOs excluding specified status codes (e.g. UPCOMING),
   * sorted strictly by openDate DESC, id DESC for selection dropdowns.
   */
  async findAllExcludingStatus(excludedStatusCodes: string[]): Promise<Ipo[]> {
    const normalizedCodes = excludedStatusCodes.map((c) => c.toUpperCase());

    return Ipo.findAll({
      attributes: [
        'id',
        'companyName',
        'symbol',
        'statusId',
        'minPrice',
        'maxPrice',
        'lotSize',
        'issueSize',
        'openDate',
        'closeDate',
      ],
      include: [
        {
          model: LookupDetail,
          as: 'status',
          attributes: ['id', 'code', 'displayName'],
          where:
            normalizedCodes.length > 0
              ? { code: { [Op.notIn]: normalizedCodes } }
              : undefined,
        },
      ],
      order: [
        ['openDate', 'DESC'],
        ['id', 'DESC'],
      ],
    });
  }

  async findById(id: number): Promise<Ipo | null> {
    return Ipo.findByPk(id, {
      include: [
        { model: LookupDetail, as: 'ipoType', attributes: ['id', 'code', 'displayName'] },
        { model: LookupDetail, as: 'status', attributes: ['id', 'code', 'displayName'] },
        {
          model: IpoSubscriptionDetail,
          as: 'subscriptionDetails',
          include: [
            {
              model: LookupDetail,
              as: 'subscriptionType',
              attributes: ['id', 'code', 'displayName'],
            },
            { model: LookupDetail, as: 'category', attributes: ['id', 'code', 'displayName'] },
          ],
        },
      ],
      order: [[{ model: IpoSubscriptionDetail, as: 'subscriptionDetails' }, 'id', 'ASC']],
    });
  }

  async findByIds(ids: number[]): Promise<Ipo[]> {
    if (!ids.length) return [];
    return Ipo.findAll({
      where: {
        id: {
          [Op.in]: ids,
        },
      },
      attributes: [
        'id',
        'companyName',
        'symbol',
        'statusId',
        'maxPrice',
        'lotSize',
        'listingPrice',
        'currentPrice',
        'currentPercentage',
        'currentPriceFetchedAt',
      ],
      include: [{ model: LookupDetail, as: 'status', attributes: ['id', 'code', 'displayName'] }],
    });
  }

  async findByNameOrSymbol(companyName: string, symbol?: string | null): Promise<Ipo | null> {
    const conditions: Array<Record<string, unknown>> = [
      { companyName: { [Op.iLike]: companyName.trim() } },
    ];

    if (symbol?.trim()) {
      conditions.push({ symbol: { [Op.iLike]: symbol.trim() } });
    }

    return Ipo.findOne({
      where: {
        [Op.or]: conditions,
      },
      include: [
        { model: LookupDetail, as: 'ipoType', attributes: ['id', 'code', 'displayName'] },
        { model: LookupDetail, as: 'status', attributes: ['id', 'code', 'displayName'] },
      ],
    });
  }

  async create(
    data: {
      companyName: string;
      symbol?: string | null;
      ipoTypeId: number;
      statusId: number;
      minPrice: number;
      maxPrice: number;
      lotSize: number;
      issueSize?: number | null;
      gmpPrice?: number;
      gmpPercentage?: number | null;
      listingPrice?: number | null;
      listingPercentage?: number | null;
      currentPrice?: number | null;
      currentPercentage?: number | null;
      currentPriceFetchedAt?: Date | string | null;
      openDate: string;
      closeDate: string;
      allotmentDate?: string | null;
      listingDate?: string | null;
      leadManagers?: string | null;
      registrar?: string | null;
      registrarUrl?: string | null;
      isAllotmentDeclared?: boolean;
      allotmentDeclaredAt?: Date | string | null;
      isManualCreation?: boolean;
    },
    transaction?: Transaction,
  ): Promise<Ipo> {
    return Ipo.create(
      {
        companyName: data.companyName.trim(),
        symbol: data.symbol ? data.symbol.trim() : null,
        ipoTypeId: data.ipoTypeId,
        statusId: data.statusId,
        minPrice: data.minPrice,
        maxPrice: data.maxPrice,
        lotSize: data.lotSize,
        issueSize: data.issueSize || null,
        gmpPrice: data.gmpPrice || 0,
        gmpPercentage: data.gmpPercentage ?? null,
        listingPrice: data.listingPrice ?? null,
        listingPercentage: data.listingPercentage ?? null,
        currentPrice: data.currentPrice ?? null,
        currentPercentage: data.currentPercentage ?? null,
        currentPriceFetchedAt: data.currentPriceFetchedAt ? new Date(data.currentPriceFetchedAt) : null,
        openDate: data.openDate,
        closeDate: data.closeDate,
        allotmentDate: data.allotmentDate || null,
        listingDate: data.listingDate || null,
        leadManagers: data.leadManagers || null,
        registrar: data.registrar || null,
        registrarUrl: data.registrarUrl || null,
        isAllotmentDeclared: data.isAllotmentDeclared ?? false,
        allotmentDeclaredAt: data.allotmentDeclaredAt ? new Date(data.allotmentDeclaredAt) : null,
        isManualCreation: data.isManualCreation ?? true,
      },
      { transaction },
    );
  }

  async update(
    id: number,
    data: Partial<{
      companyName: string;
      symbol: string | null;
      ipoTypeId: number;
      statusId: number;
      minPrice: number;
      maxPrice: number;
      lotSize: number;
      issueSize: number | null;
      gmpPrice: number;
      gmpPercentage: number | null;
      listingPrice: number | null;
      listingPercentage: number | null;
      currentPrice: number | null;
      currentPercentage: number | null;
      currentPriceFetchedAt: Date | null;
      openDate: string;
      closeDate: string;
      allotmentDate: string | null;
      listingDate: string | null;
      leadManagers: string | null;
      registrar: string | null;
      registrarUrl: string | null;
      isAllotmentDeclared: boolean;
      allotmentDeclaredAt: Date | null;
      isManualCreation: boolean;
    }>,
    transaction?: Transaction,
  ): Promise<Ipo | null> {
    const ipo = await Ipo.findByPk(id, { transaction });
    if (!ipo) return null;

    await ipo.update(data, { transaction });
    return ipo;
  }

  async delete(id: number, transaction?: Transaction): Promise<boolean> {
    const deletedCount = await Ipo.destroy({
      where: { id },
      transaction,
    });
    return deletedCount > 0;
  }

  async replaceSubscriptionDetails(
    ipoId: number,
    subscriptions: Array<{
      subscriptionTypeId: number;
      categoryId: number;
      offeredUnits: number;
      appliedUnits: number;
      subscriptionTimes: number;
    }>,
    transaction?: Transaction,
  ): Promise<void> {
    // Delete existing subscription records for this IPO
    await IpoSubscriptionDetail.destroy({
      where: { ipoId },
      transaction,
    });

    if (subscriptions.length > 0) {
      await IpoSubscriptionDetail.bulkCreate(
        subscriptions.map((s) => ({
          ipoId,
          subscriptionTypeId: s.subscriptionTypeId,
          categoryId: s.categoryId,
          offeredUnits: s.offeredUnits,
          appliedUnits: s.appliedUnits,
          subscriptionTimes: s.subscriptionTimes,
        })),
        { transaction },
      );
    }
  }

  async hasApplications(ipoId: number): Promise<boolean> {
    const [results] = await sequelize.query(
      'SELECT 1 FROM ipo_applications WHERE ipo_id = :ipoId LIMIT 1',
      { replacements: { ipoId } },
    );
    return results.length > 0;
  }
}
