import { Op } from 'sequelize';
import { AllotmentCheck } from '../../modules/allotment/allotment-check.model.js';
import { IpoApplication } from '../../modules/applications/application.model.js';
import { DematAccount } from '../../modules/demat-accounts/demat-account.model.js';
import { FundingSource } from '../../modules/funding-sources/funding-source.model.js';
import { Ipo } from '../../modules/ipos/ipo.model.js';
import { LookupDetail } from '../../modules/lookups/lookup-detail.model.js';

/**
 * Queries IPO applications matching the provided filter and maps them
 * into lightweight summary items with consistent application and allotment statuses.
 */
export async function findLinkedApplicationRecords(
  where: { dematAccountId?: number; fundingSourceId?: number },
): Promise<any[]> {
  try {
    const apps = await IpoApplication.findAll({
      where,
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
          model: DematAccount,
          as: 'dematAccount',
          attributes: ['id', 'holderName'],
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
      const applicationStatus = plain.status?.displayName || 'Pending';
      const sharesAllotted = Number(plain.sharesAllotted || 0);
      const checkShares = Number(matchedCheck?.sharesAllotted || 0);

      let allotmentStatus = '—';
      let allotmentStatusCode = statusCode;

      if (sharesAllotted > 0) {
        if (statusCode === 'PARTIALLY_ALLOTTED') {
          allotmentStatus = `Partially (${sharesAllotted} shares)`;
          allotmentStatusCode = 'PARTIALLY_ALLOTTED';
        } else {
          allotmentStatus = `Allotted (${sharesAllotted} shares)`;
          allotmentStatusCode = 'ALLOTTED';
        }
      } else if (statusCode === 'CLOSED') {
        if (matchedCheck?.status === 'ALLOTTED' && checkShares > 0) {
          allotmentStatus = `Allotted (${checkShares} shares)`;
          allotmentStatusCode = 'ALLOTTED';
        } else {
          allotmentStatus = 'Not allotted';
          allotmentStatusCode = 'NOT_ALLOTTED';
        }
      } else if (statusCode === 'SETTLED') {
        if (matchedCheck?.status === 'ALLOTTED' && checkShares > 0) {
          allotmentStatus = `Allotted (${checkShares} shares)`;
          allotmentStatusCode = 'ALLOTTED';
        } else {
          allotmentStatus = 'Settled';
          allotmentStatusCode = 'SETTLED';
        }
      } else if (statusCode === 'LISTED') {
        if (matchedCheck?.status === 'ALLOTTED' && checkShares > 0) {
          allotmentStatus = `Allotted (${checkShares} shares)`;
          allotmentStatusCode = 'ALLOTTED';
        } else {
          allotmentStatus = 'Allotted';
          allotmentStatusCode = 'ALLOTTED';
        }
      } else if (statusCode === 'NOT_ALLOTTED') {
        allotmentStatus = 'Not allotted';
        allotmentStatusCode = 'NOT_ALLOTTED';
      } else if (statusCode === 'PENDING') {
        if (matchedCheck?.status === 'ALLOTTED') {
          allotmentStatus = `Allotted (${checkShares} shares)`;
          allotmentStatusCode = 'ALLOTTED';
        } else if (matchedCheck?.status === 'NOT_ALLOTTED') {
          allotmentStatus = 'Not allotted';
          allotmentStatusCode = 'NOT_ALLOTTED';
        } else {
          allotmentStatus = 'Pending';
          allotmentStatusCode = 'PENDING';
        }
      } else if (matchedCheck) {
        if (matchedCheck.status === 'ALLOTTED') {
          allotmentStatus = `Allotted (${checkShares} shares)`;
          allotmentStatusCode = 'ALLOTTED';
        } else if (matchedCheck.status === 'NOT_ALLOTTED') {
          allotmentStatus = 'Not allotted';
          allotmentStatusCode = 'NOT_ALLOTTED';
        } else if (matchedCheck.status === 'NOT_APPLIED' || matchedCheck.status === 'NOT_FOUND') {
          allotmentStatus = 'Not applied';
          allotmentStatusCode = 'NOT_APPLIED';
        } else if (matchedCheck.status === 'NOT_AVAILABLE') {
          allotmentStatus = 'Not available';
          allotmentStatusCode = 'NOT_AVAILABLE';
        } else {
          allotmentStatus = 'Unchecked';
          allotmentStatusCode = 'UNCHECKED';
        }
      } else if (statusCode === 'ALLOTMENT') {
        allotmentStatus = 'Unchecked';
        allotmentStatusCode = 'UNCHECKED';
      } else if (statusCode === 'ALLOTTED') {
        allotmentStatus = 'Allotted (0 shares)';
        allotmentStatusCode = 'ALLOTTED';
      } else if (statusCode === 'PARTIALLY_ALLOTTED') {
        allotmentStatus = 'Partially (0 shares)';
        allotmentStatusCode = 'PARTIALLY_ALLOTTED';
      }

      return {
        id: Number(plain.id),
        referenceNumber: `APP-${plain.id}`,
        ipoId: Number(plain.ipoId),
        ipoName: plain.ipo?.companyName || `IPO #${plain.ipoId}`,
        dematHolderName: plain.dematAccount?.holderName || '—',
        fundingSource: plain.fundingSource?.displayLabel || '—',
        category: plain.category?.displayName || plain.category?.code || 'Retail',
        lots: Number(plain.lotsApplied || 1),
        sharesApplied: Number(plain.sharesApplied || 0),
        sharesAllotted,
        applicationStatus,
        applicationStatusCode: statusCode,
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
    console.error('findLinkedApplicationRecords error:', err);
    return [];
  }
}
