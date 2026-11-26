import { LookupDetail } from './lookup-detail.model.js';
import { Lookup } from './lookup.model.js';

export class LookupRepository {
  async findAllLookups(): Promise<Lookup[]> {
    return Lookup.findAll({
      where: { isActive: true },
      order: [
        ['code', 'ASC'],
        [{ model: LookupDetail, as: 'details' }, 'sortOrder', 'ASC'],
      ],
      include: [
        {
          model: LookupDetail,
          as: 'details',
          where: { isActive: true },
          required: false,
        },
      ],
    });
  }

  async findByCode(code: string): Promise<Lookup | null> {
    return Lookup.findOne({
      where: {
        code: code.toUpperCase(),
        isActive: true,
      },
      order: [[{ model: LookupDetail, as: 'details' }, 'sortOrder', 'ASC']],
      include: [
        {
          model: LookupDetail,
          as: 'details',
          where: { isActive: true },
          required: false,
        },
      ],
    });
  }

  async findDetailsByCategoryCode(categoryCode: string): Promise<LookupDetail[]> {
    return LookupDetail.findAll({
      where: { isActive: true },
      order: [['sortOrder', 'ASC']],
      include: [
        {
          model: Lookup,
          as: 'lookup',
          where: {
            code: categoryCode.toUpperCase(),
            isActive: true,
          },
          attributes: [],
          required: true,
        },
      ],
    });
  }

  async findDetailByCode(categoryCode: string, detailCode: string): Promise<LookupDetail | null> {
    return LookupDetail.findOne({
      where: {
        code: detailCode.toUpperCase(),
        isActive: true,
      },
      include: [
        {
          model: Lookup,
          as: 'lookup',
          where: {
            code: categoryCode.toUpperCase(),
            isActive: true,
          },
          attributes: [],
          required: true,
        },
      ],
    });
  }

  async findDetailById(id: string): Promise<LookupDetail | null> {
    return LookupDetail.findOne({
      where: { id, isActive: true },
    });
  }
}
