import type { Transaction } from 'sequelize';
import { type OtpPurpose, UserOtp } from './user-otp.model.js';

export class UserOtpRepository {
  async invalidatePendingOtps(
    userId: number,
    purpose: OtpPurpose,
    transaction?: Transaction,
  ): Promise<void> {
    await UserOtp.update(
      { consumedAt: new Date() },
      {
        where: {
          userId,
          purpose,
          consumedAt: null,
        },
        transaction,
      },
    );
  }

  async createOtp(
    data: {
      userId: number;
      purpose: OtpPurpose;
      otpCode: string;
      expiresAt: Date;
      maxAttempts?: number;
    },
    transaction?: Transaction,
  ): Promise<UserOtp> {
    return UserOtp.create(
      {
        userId: data.userId,
        purpose: data.purpose,
        otpCode: data.otpCode,
        expiresAt: data.expiresAt,
        attempts: 0,
        maxAttempts: data.maxAttempts ?? 5,
        consumedAt: null,
      },
      { transaction },
    );
  }

  async findLatestActiveOtp(userId: number, purpose: OtpPurpose): Promise<UserOtp | null> {
    return UserOtp.findOne({
      where: {
        userId,
        purpose,
        consumedAt: null,
      },
      order: [['id', 'DESC']],
    });
  }

  async hasAnyEmailVerificationRecord(userId: number): Promise<boolean> {
    const count = await UserOtp.count({
      where: {
        userId,
        purpose: 'EMAIL_VERIFICATION',
        consumedAt: null,
      },
    });
    return count > 0;
  }

  async incrementAttempts(otpRecord: UserOtp): Promise<UserOtp> {
    otpRecord.attempts = (otpRecord.attempts || 0) + 1;
    await otpRecord.save();
    return otpRecord;
  }

  async markConsumed(otpRecord: UserOtp, transaction?: Transaction): Promise<UserOtp> {
    otpRecord.consumedAt = new Date();
    await otpRecord.save({ transaction });
    return otpRecord;
  }
}
