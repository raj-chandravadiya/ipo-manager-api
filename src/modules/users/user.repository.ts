import type { Transaction } from 'sequelize';
import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { User } from './user.model.js';

export class UserRepository {
  async findByEmail(email: string, transaction?: Transaction): Promise<User | null> {
    return User.findOne({
      where: { email: email.toLowerCase().trim() },
      include: [
        {
          model: LookupDetail,
          as: 'role',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
      transaction,
    });
  }

  async findByMobile(mobileNumber: string, transaction?: Transaction): Promise<User | null> {
    return User.findOne({
      where: { mobileNumber: mobileNumber.trim() },
      transaction,
    });
  }

  async findByPan(panNumber: string, transaction?: Transaction): Promise<User | null> {
    return User.findOne({
      where: { panNumber: panNumber.toUpperCase().trim() },
      transaction,
    });
  }

  async findById(id: number, transaction?: Transaction): Promise<User | null> {
    return User.findOne({
      where: { id },
      include: [
        {
          model: LookupDetail,
          as: 'role',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
      transaction,
    });
  }

  async create(
    userData: {
      name: string;
      email: string;
      passwordHash: string;
      panNumber: string;
      mobileNumber: string;
      roleId: number;
      isActive?: boolean;
    },
    transaction?: Transaction,
  ): Promise<User> {
    return User.create(
      {
        name: userData.name.trim(),
        email: userData.email.toLowerCase().trim(),
        passwordHash: userData.passwordHash,
        panNumber: userData.panNumber.toUpperCase().trim(),
        mobileNumber: userData.mobileNumber.trim(),
        roleId: userData.roleId,
        isActive: userData.isActive ?? false,
      },
      { transaction },
    );
  }

  async update(
    id: number,
    data: {
      name?: string;
      mobileNumber?: string;
      passwordHash?: string;
      isActive?: boolean;
    },
    transaction?: Transaction,
  ): Promise<User | null> {
    const user = await this.findById(id, transaction);
    if (!user) return null;

    if (data.name !== undefined) user.name = data.name.trim();
    if (data.mobileNumber !== undefined) user.mobileNumber = data.mobileNumber.trim();
    if (data.passwordHash !== undefined) user.passwordHash = data.passwordHash;
    if (data.isActive !== undefined) user.isActive = data.isActive;

    await user.save({ transaction });
    return user;
  }
}
