import { QueryTypes, type Transaction } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { findLinkedApplicationRecords } from '../../common/utils/linked-applications.util.js';
import { IpoApplication } from '../applications/application.model.js';
import { DematAccount } from '../demat-accounts/demat-account.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { FundingSource } from './funding-source.model.js';
import type { FundingSourceFilterOptions } from './funding-source.types.js';

export class FundingSourceRepository {
  async findAllByUserId(
    userId: number,
    options: FundingSourceFilterOptions = {},
  ): Promise<FundingSource[]> {
    const includeOptions: Array<Record<string, unknown>> = [
      {
        model: LookupDetail,
        as: 'sourceType',
        attributes: ['id', 'code', 'displayName'],
        ...(options.sourceType ? { where: { code: options.sourceType.toUpperCase() } } : {}),
      },
      {
        model: DematAccount,
        as: 'dematAccount',
        attributes: ['id', 'holderName', 'mobileNumber'],
      },
      {
        model: LookupDetail,
        as: 'bank',
        attributes: ['id', 'code', 'displayName'],
        ...(options.bank ? { where: { code: options.bank.toUpperCase() } } : {}),
      },
      {
        model: LookupDetail,
        as: 'fundingMethod',
        attributes: ['id', 'code', 'displayName'],
        ...(options.fundingMethod ? { where: { code: options.fundingMethod.toUpperCase() } } : {}),
      },
    ];

    return FundingSource.findAll({
      where: {
        userId,
        isActive: true,
      },
      include: includeOptions,
      order: [['displayLabel', 'ASC']],
    });
  }

  async findByIdAndUserId(id: number, userId: number): Promise<FundingSource | null> {
    return FundingSource.findOne({
      where: { id, userId, isActive: true },
      include: [
        {
          model: LookupDetail,
          as: 'sourceType',
          attributes: ['id', 'code', 'displayName'],
        },
        {
          model: DematAccount,
          as: 'dematAccount',
          attributes: ['id', 'holderName', 'mobileNumber'],
        },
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
    });
  }

  async create(
    data: {
      userId: number;
      sourceTypeId: number;
      dematAccountId?: number | null;
      investorName: string;
      mobileNumber?: string | null;
      bankId: number;
      fundingMethodId: number;
      upiId?: string | null;
      accountLastFour?: string | null;
      displayLabel: string;
    },
    transaction?: Transaction,
  ): Promise<FundingSource> {
    return FundingSource.create(
      {
        userId: data.userId,
        sourceTypeId: data.sourceTypeId,
        dematAccountId: data.dematAccountId || null,
        investorName: data.investorName.trim(),
        mobileNumber: data.mobileNumber ? data.mobileNumber.trim() : null,
        bankId: data.bankId,
        fundingMethodId: data.fundingMethodId,
        upiId: data.upiId ? data.upiId.trim() : null,
        accountLastFour: data.accountLastFour ? data.accountLastFour.trim() : null,
        displayLabel: data.displayLabel.trim(),
        isActive: true,
      },
      { transaction },
    );
  }

  async update(
    id: number,
    userId: number,
    data: Partial<{
      sourceTypeId: number;
      dematAccountId: number | null;
      investorName: string;
      mobileNumber: string | null;
      bankId: number;
      fundingMethodId: number;
      upiId: string | null;
      accountLastFour: string | null;
      displayLabel: string;
    }>,
    transaction?: Transaction,
  ): Promise<FundingSource | null> {
    const fundingSource = await this.findByIdAndUserId(id, userId);
    if (!fundingSource) return null;

    await fundingSource.update(data, { transaction });
    return fundingSource;
  }

  async delete(id: number, userId: number, transaction?: Transaction): Promise<boolean> {
    const count = await FundingSource.destroy({
      where: { id, userId },
      transaction,
    });
    return count > 0;
  }

  async hasApplications(fundingSourceId: number): Promise<boolean> {
    try {
      const count = await IpoApplication.count({
        where: { fundingSourceId },
      });
      return count > 0;
    } catch {
      return false;
    }
  }

  async getApplicationCount(fundingSourceId: number): Promise<number> {
    try {
      return await IpoApplication.count({
        where: { fundingSourceId },
      });
    } catch {
      return 0;
    }
  }

  async getApplicationCounts(fundingSourceIds: number[]): Promise<Map<number, number>> {
    const map = new Map<number, number>();
    if (!fundingSourceIds || fundingSourceIds.length === 0) return map;

    try {
      const results = await sequelize.query<any>(
        `SELECT funding_source_id AS "fundingSourceId", COUNT(*)::int AS "count"
        FROM ipo_applications
        WHERE funding_source_id IN (:ids)
        GROUP BY funding_source_id`,
        {
          replacements: { ids: fundingSourceIds },
          type: QueryTypes.SELECT,
        },
      );

      if (results && Array.isArray(results)) {
        for (const r of results) {
          map.set(Number(r.fundingSourceId), Number(r.count || 0));
        }
      }
    } catch (err) {
      console.error('getApplicationCounts error:', err);
    }
    return map;
  }

  async getApplicationStats(fundingSourceId: number): Promise<{ totalLinked: number; activeLinked: number }> {
    try {
      const results = await sequelize.query<any>(
        `SELECT 
          COUNT(*)::int AS "totalLinked",
          COUNT(CASE WHEN app_status.code IN ('PENDING', 'ALLOTMENT', 'ALLOTTED', 'PARTIALLY_ALLOTTED', 'LISTED') THEN 1 END)::int AS "activeLinked"
        FROM ipo_applications app
        LEFT JOIN lookup_details app_status ON app.status_id = app_status.id
        WHERE app.funding_source_id = :id`,
        {
          replacements: { id: fundingSourceId },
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

  async findLinkedApplications(fundingSourceId: number): Promise<any[]> {
    return findLinkedApplicationRecords({ fundingSourceId });
  }
}

