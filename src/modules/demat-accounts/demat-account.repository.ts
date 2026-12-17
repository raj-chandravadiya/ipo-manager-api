import { QueryTypes, type Transaction } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { findLinkedApplicationRecords } from '../../common/utils/linked-applications.util.js';
import { IpoApplication } from '../applications/application.model.js';
import { FundingSource } from '../funding-sources/funding-source.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { DematAccount } from './demat-account.model.js';
import type { DematFilterOptions } from './demat-account.types.js';

export class DematAccountRepository {
  async findAllByUserId(userId: number, options: DematFilterOptions = {}): Promise<DematAccount[]> {
    const includeOptions: Array<Record<string, unknown>> = [
      {
        model: LookupDetail,
        as: 'holderType',
        attributes: ['id', 'code', 'displayName'],
        ...(options.holderType ? { where: { code: options.holderType.toUpperCase() } } : {}),
      },
    ];

    return DematAccount.findAll({
      where: {
        userId,
        isActive: true,
      },
      include: includeOptions,
      order: [['holderName', 'ASC']],
    });
  }

  async findByIdAndUserId(
    id: number,
    userId: number,
    transaction?: Transaction,
  ): Promise<DematAccount | null> {
    return DematAccount.findOne({
      where: { id, userId, isActive: true },
      include: [
        {
          model: LookupDetail,
          as: 'holderType',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
      transaction,
    });
  }

  async findOwnByUserId(userId: number): Promise<DematAccount | null> {
    return DematAccount.findOne({
      where: { userId, isActive: true },
      include: [
        {
          model: LookupDetail,
          as: 'holderType',
          where: { code: 'OWN' },
          attributes: ['id', 'code', 'displayName'],
        },
      ],
    });
  }

  async findByPanAndUserId(panNumber: string, userId: number): Promise<DematAccount | null> {
    return DematAccount.findOne({
      where: {
        userId,
        panNumber: panNumber.toUpperCase().trim(),
        isActive: true,
      },
    });
  }

  async create(
    data: {
      userId: number;
      holderTypeId: number;
      holderName: string;
      panNumber?: string | null;
      mobileNumber: string;
    },
    transaction?: Transaction,
  ): Promise<DematAccount> {
    return DematAccount.create(
      {
        userId: data.userId,
        holderTypeId: data.holderTypeId,
        holderName: data.holderName.trim(),
        panNumber: data.panNumber ? data.panNumber.toUpperCase().trim() : null,
        mobileNumber: data.mobileNumber.trim(),
        isActive: true,
      },
      { transaction },
    );
  }

  async update(
    id: number,
    userId: number,
    data: Partial<{
      holderTypeId: number;
      holderName: string;
      panNumber: string | null;
      mobileNumber: string;
    }>,
    transaction?: Transaction,
  ): Promise<DematAccount | null> {
    const account = await this.findByIdAndUserId(id, userId, transaction);
    if (!account) return null;

    await account.update(data, { transaction });
    return account;
  }

  async delete(id: number, userId: number, transaction?: Transaction): Promise<boolean> {
    const count = await DematAccount.destroy({
      where: { id, userId },
      transaction,
    });
    return count > 0;
  }

  async hasApplications(dematAccountId: number): Promise<boolean> {
    try {
      const count = await IpoApplication.count({
        where: { dematAccountId },
      });
      return count > 0;
    } catch {
      return false;
    }
  }

  async hasFundingSources(dematAccountId: number): Promise<boolean> {
    try {
      const count = await FundingSource.count({
        where: { dematAccountId },
      });
      return count > 0;
    } catch {
      return false;
    }
  }

  async getFundingSourcesCount(dematAccountId: number): Promise<number> {
    try {
      return await FundingSource.count({
        where: { dematAccountId },
      });
    } catch {
      return 0;
    }
  }

  async getApplicationStats(dematAccountId: number): Promise<{ totalLinked: number; activeLinked: number }> {
    try {
      const results = await sequelize.query<any>(
        `SELECT 
          COUNT(*)::int AS "totalLinked",
          COUNT(CASE WHEN app_status.code IN ('PENDING', 'ALLOTTED', 'PARTIALLY_ALLOTTED') THEN 1 END)::int AS "activeLinked"
        FROM ipo_applications app
        LEFT JOIN lookup_details app_status ON app.status_id = app_status.id
        WHERE app.demat_account_id = :id`,
        {
          replacements: { id: dematAccountId },
          type: QueryTypes.SELECT,
        },
      );
      const row = results && results[0] ? results[0] : {};
      return {
        totalLinked: Number(row.totalLinked || 0),
        activeLinked: Number(row.activeLinked || 0),
      };
    } catch (err) {
      console.error('getApplicationStats error:', err);
      return { totalLinked: 0, activeLinked: 0 };
    }
  }

  async getStatsForAccounts(
    dematAccountIds: number[],
  ): Promise<
    Map<number, { totalLinked: number; activeLinked: number; hasFunding: boolean; fundingCount: number }>
  > {
    const map = new Map<
      number,
      { totalLinked: number; activeLinked: number; hasFunding: boolean; fundingCount: number }
    >();
    if (!dematAccountIds || dematAccountIds.length === 0) return map;

    try {
      const appResults = await sequelize.query<any>(
        `SELECT 
          app.demat_account_id AS "dematAccountId",
          COUNT(*)::int AS "totalLinked",
          COUNT(CASE WHEN app_status.code IN ('PENDING', 'ALLOTTED', 'PARTIALLY_ALLOTTED') THEN 1 END)::int AS "activeLinked"
        FROM ipo_applications app
        LEFT JOIN lookup_details app_status ON app.status_id = app_status.id
        WHERE app.demat_account_id IN (:ids)
        GROUP BY app.demat_account_id`,
        {
          replacements: { ids: dematAccountIds },
          type: QueryTypes.SELECT,
        },
      );

      const fundingResults = await sequelize.query<any>(
        `SELECT demat_account_id AS "dematAccountId", COUNT(*)::int AS "cnt"
        FROM funding_sources
        WHERE demat_account_id IN (:ids)
        GROUP BY demat_account_id`,
        {
          replacements: { ids: dematAccountIds },
          type: QueryTypes.SELECT,
        },
      );

      const fundingCountMap = new Map<number, number>();
      if (fundingResults && Array.isArray(fundingResults)) {
        for (const r of fundingResults) {
          if (r.dematAccountId) {
            fundingCountMap.set(Number(r.dematAccountId), Number(r.cnt || 0));
          }
        }
      }

      const appMap = new Map<number, { totalLinked: number; activeLinked: number }>();
      if (appResults && Array.isArray(appResults)) {
        for (const r of appResults) {
          appMap.set(Number(r.dematAccountId), {
            totalLinked: Number(r.totalLinked || 0),
            activeLinked: Number(r.activeLinked || 0),
          });
        }
      }

      for (const id of dematAccountIds) {
        const appStats = appMap.get(id) || { totalLinked: 0, activeLinked: 0 };
        const fundingCount = fundingCountMap.get(id) || 0;
        map.set(id, {
          totalLinked: appStats.totalLinked,
          activeLinked: appStats.activeLinked,
          hasFunding: fundingCount > 0,
          fundingCount,
        });
      }
    } catch (err) {
      console.error('getStatsForAccounts error:', err);
      for (const id of dematAccountIds) {
        if (!map.has(id)) {
          map.set(id, {
            totalLinked: 0,
            activeLinked: 0,
            hasFunding: false,
            fundingCount: 0,
          });
        }
      }
    }

    return map;
  }

  async findLinkedApplications(dematAccountId: number): Promise<any[]> {
    return findLinkedApplicationRecords({ dematAccountId });
  }
}
