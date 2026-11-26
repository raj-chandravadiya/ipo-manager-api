import { IpoApplication } from '../applications/application.model.js';
import { DematAccount } from '../demat-accounts/demat-account.model.js';
import { Ipo } from '../ipos/ipo.model.js';
import { LookupDetail } from '../lookups/lookup-detail.model.js';

export class DashboardRepository {
  async findAllApplicationsForAnalytics(userId: number): Promise<IpoApplication[]> {
    return IpoApplication.findAll({
      where: { userId },
      include: [
        {
          model: Ipo,
          as: 'ipo',
          attributes: ['id', 'companyName', 'symbol', 'minPrice', 'maxPrice'],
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
      ],
      order: [['createdAt', 'DESC']],
    });
  }
}
