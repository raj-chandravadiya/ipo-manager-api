import { AllotmentCheck } from '../allotment/allotment-check.model.js';
import { IpoApplication } from '../applications/application.model.js';
import { DematAccount } from '../demat-accounts/demat-account.model.js';
import { Ipo } from '../ipos/ipo.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';

export class DashboardRepository {
  async findAllApplicationsForAnalytics(
    userId: number,
    limit?: number,
  ): Promise<IpoApplication[]> {
    return IpoApplication.findAll({
      where: { userId },
      include: [
        {
          model: Ipo,
          as: 'ipo',
          attributes: [
            'id',
            'companyName',
            'symbol',
            'minPrice',
            'maxPrice',
            'allotmentDate',
            'listingDate',
          ],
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
          attributes: ['id', 'holderName', 'panNumber'],
          include: [
            {
              model: LookupDetail,
              as: 'holderType',
              attributes: ['id', 'code', 'displayName'],
            },
          ],
        },
        {
          model: LookupDetail,
          as: 'status',
          attributes: ['id', 'code', 'displayName'],
        },
        {
          model: LookupDetail,
          as: 'settlementStatus',
          attributes: ['id', 'code', 'displayName'],
        },
        {
          model: AllotmentCheck,
          as: 'allotmentCheck',
          required: false,
          attributes: ['id', 'status', 'sharesAllotted'],
        },
      ],
      order: [['createdAt', 'DESC']],
      ...(limit ? { limit } : {}),
    });
  }
}
