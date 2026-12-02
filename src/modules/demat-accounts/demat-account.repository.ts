import { Op, QueryTypes, type Transaction } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { AllotmentCheck } from '../allotment/allotment-check.model.js';
import { IpoApplication } from '../applications/application.model.js';
import { FundingSource } from '../funding-sources/funding-source.model.js';
import { Ipo } from '../ipos/ipo.model.js';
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

  async findByIdAndUserId(id: number, userId: number): Promise<DematAccount | null> {
    return DematAccount.findOne({
      where: { id, userId, isActive: true },
      include: [
        {
          model: LookupDetail,
          as: 'holderType',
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
      holderName: string;
      panNumber: string | null;
      mobileNumber: string;
    }>,
    transaction?: Transaction,
  ): Promise<DematAccount | null> {
    const account = await this.findByIdAndUserId(id, userId);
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

  async getStatsForAccounts(dematAccountIds: number[]): Promise<Map<number, { totalLinked: number; activeLinked: number; hasFunding: boolean }>> {
    const map = new Map<number, { totalLinked: number; activeLinked: number; hasFunding: boolean }>();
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

      const fundingSet = new Set<number>();
      if (fundingResults && Array.isArray(fundingResults)) {
        for (const r of fundingResults) {
          if (r.dematAccountId) fundingSet.add(Number(r.dematAccountId));
        }
      }

      if (appResults && Array.isArray(appResults)) {
        for (const r of appResults) {
          const id = Number(r.dematAccountId);
          map.set(id, {
            totalLinked: Number(r.totalLinked || 0),
            activeLinked: Number(r.activeLinked || 0),
            hasFunding: fundingSet.has(id),
          });
        }
      }
    } catch (err) {
      console.error('getStatsForAccounts error:', err);
    }

    for (const id of dematAccountIds) {
      if (!map.has(id)) {
        map.set(id, {
          totalLinked: 0,
          activeLinked: 0,
          hasFunding: false,
        });
      }
    }

    return map;
  }

  async findLinkedApplications(dematAccountId: number): Promise<any[]> {
    try {
      const apps = await IpoApplication.findAll({
        where: { dematAccountId },
        include: [
          {
            model: Ipo,
            as: 'ipo',
            attributes: ['id', 'companyName'],
            include: [
              {
                model: LookupDetail,
                as: 'status',
                attributes: ['id', 'code', 'displayName'],
              },
            ],
          },
          {
            model: FundingSource,
            as: 'fundingSource',
            attributes: ['id', 'displayLabel'],
          },
          {
            model: LookupDetail,
            as: 'category',
            attributes: ['id', 'code', 'displayName'],
          },
          {
            model: LookupDetail,
            as: 'status',
            attributes: ['id', 'code', 'displayName'],
          },
        ],
        order: [['createdAt', 'DESC']],
      });

      if (!apps || !Array.isArray(apps) || apps.length === 0) return [];

      const appIds = [...new Set(apps.map((a: any) => Number(a.id)).filter(Boolean))];
      const checks =
        appIds.length > 0
          ? await AllotmentCheck.findAll({
              where: { applicationId: { [Op.in]: appIds } },
            })
          : [];
      const checkMap = new Map<number, AllotmentCheck>();
      for (const c of checks) {
        checkMap.set(Number(c.applicationId), c);
      }

      return apps.map((app: any) => {
        const plain = typeof app.get === 'function' ? app.get({ plain: true }) : app;
        const matchedCheck = checkMap.get(Number(plain.id));

        const statusCode = plain.status?.code || 'PENDING';
        let allotmentStatus = plain.status?.displayName || 'Pending';
        let allotmentStatusCode = statusCode;
        if (matchedCheck) {
          if (matchedCheck.status === 'ALLOTTED') {
            allotmentStatus = `Allotted (${matchedCheck.sharesAllotted || plain.sharesAllotted || 0} sh)`;
            allotmentStatusCode = 'ALLOTTED';
          } else if (matchedCheck.status === 'NOT_ALLOTTED') {
            allotmentStatus = 'Not allotted';
            allotmentStatusCode = 'NOT_ALLOTTED';
          } else if (matchedCheck.status === 'NOT_FOUND') {
            allotmentStatus = 'Not found';
            allotmentStatusCode = 'NOT_FOUND';
          } else if (matchedCheck.status === 'NOT_AVAILABLE') {
            allotmentStatus = 'Not available';
            allotmentStatusCode = 'NOT_AVAILABLE';
          }
        } else if (statusCode === 'ALLOTMENT') {
          allotmentStatus =
            (plain.sharesAllotted || 0) > 0
              ? `Allotted (${plain.sharesAllotted} sh)`
              : 'Not allotted';
        } else if (statusCode === 'ALLOTTED') {
          allotmentStatus = `Allotted (${plain.sharesAllotted || 0} sh)`;
        } else if (statusCode === 'PARTIALLY_ALLOTTED') {
          allotmentStatus = `Partially (${plain.sharesAllotted || 0} sh)`;
        } else if (statusCode === 'NOT_ALLOTTED') {
          allotmentStatus = 'Not allotted';
        }

        return {
          id: Number(plain.id),
          referenceNumber: `APP-${plain.id}`,
          ipoId: Number(plain.ipoId),
          ipoName: plain.ipo?.companyName || `IPO #${plain.ipoId}`,
          fundingSource: plain.fundingSource?.displayLabel || '—',
          category: plain.category?.displayName || plain.category?.code || 'Retail',
          lots: Number(plain.lotsApplied || 1),
          sharesApplied: Number(plain.sharesApplied || 0),
          sharesAllotted: Number(plain.sharesAllotted || 0),
          allotmentStatus,
          allotmentStatusCode,
          allotmentCheck: matchedCheck
            ? {
                id: Number(matchedCheck.id),
                applicationId: Number(matchedCheck.applicationId),
                panNumber: matchedCheck.panNumber,
                applicantName: matchedCheck.applicantName ?? null,
                applicationNumber: matchedCheck.applicationNumber ?? null,
                sharesApplied: Number(matchedCheck.sharesApplied ?? 0),
                sharesAllotted: Number(matchedCheck.sharesAllotted ?? 0),
                status: matchedCheck.status,
                source: matchedCheck.source,
                checkedAt: matchedCheck.checkedAt
                  ? new Date(matchedCheck.checkedAt).toISOString()
                  : null,
              }
            : null,
          ipoStatus: plain.ipo?.status?.displayName || plain.ipo?.status?.code || 'Active',
          ipoStatusCode: plain.ipo?.status?.code || 'OPEN',
          createdAt: plain.createdAt,
        };
      });
    } catch (err) {
      console.error('findLinkedApplications error:', err);
      return [];
    }
  }
}
