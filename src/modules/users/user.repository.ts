import { LookupDetail } from '../lookups/lookup-detail.model.js';
import { User } from './user.model.js';

export class UserRepository {
  async findByEmail(email: string): Promise<User | null> {
    return User.findOne({
      where: { email: email.toLowerCase().trim() },
      include: [
        {
          model: LookupDetail,
          as: 'role',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
    });
  }

  async findByMobile(mobileNumber: string): Promise<User | null> {
    return User.findOne({
      where: { mobileNumber: mobileNumber.trim() },
    });
  }

  async findByPan(panNumber: string): Promise<User | null> {
    return User.findOne({
      where: { panNumber: panNumber.toUpperCase().trim() },
    });
  }

  async findById(id: number): Promise<User | null> {
    return User.findOne({
      where: { id },
      include: [
        {
          model: LookupDetail,
          as: 'role',
          attributes: ['id', 'code', 'displayName'],
        },
      ],
    });
  }

  async create(userData: {
    name: string;
    email: string;
    passwordHash: string;
    panNumber: string;
    mobileNumber: string;
    roleId: number;
  }): Promise<User> {
    return User.create({
      name: userData.name.trim(),
      email: userData.email.toLowerCase().trim(),
      passwordHash: userData.passwordHash,
      panNumber: userData.panNumber.toUpperCase().trim(),
      mobileNumber: userData.mobileNumber.trim(),
      roleId: userData.roleId,
      isActive: true,
    });
  }

  async update(
    id: number,
    data: {
      name?: string;
      mobileNumber?: string;
      passwordHash?: string;
    },
  ): Promise<User | null> {
    const user = await this.findById(id);
    if (!user) return null;

    if (data.name !== undefined) user.name = data.name.trim();
    if (data.mobileNumber !== undefined) user.mobileNumber = data.mobileNumber.trim();
    if (data.passwordHash !== undefined) user.passwordHash = data.passwordHash;

    await user.save();
    return user;
  }
}
