import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AppError } from '../../common/errors/app-error.js';
import { decryptPayload, encryptPayload } from '../../common/utils/crypto.util.js';
import { sequelize } from '../../config/database.js';
import { env } from '../../config/env.js';
import { emailService } from '../email/email.service.js';
import { lookupService } from '../lookups/lookup.service.js';
import type { User } from '../users/user.model.js';
import { UserRepository } from '../users/user.repository.js';
import type {
  AuthResponseData,
  AuthUserPayload,
  ChangePasswordDto,
  ForgotPasswordDto,
  ForgotPasswordResponseData,
  LoginDto,
  RegisterResponseData,
  RegisterUserDto,
  ResendEmailOtpDto,
  ResendOtpResponseData,
  ResetPasswordDto,
  SanitizedUser,
  UpdateProfileDto,
  VerifyEmailOtpDto,
} from '../users/user.types.js';
import type { OtpPurpose, UserOtp } from './user-otp.model.js';
import { UserOtpRepository } from './user-otp.repository.js';

const OTP_RESEND_COOLDOWN_MS = 30 * 1000;

export class AuthService {
  private userRepo: UserRepository;
  private otpRepo: UserOtpRepository;

  constructor(userRepo = new UserRepository(), otpRepo = new UserOtpRepository()) {
    this.userRepo = userRepo;
    this.otpRepo = otpRepo;
  }

  private generateSixDigitOtp(): string {
    return crypto.randomInt(100000, 1000000).toString();
  }

  async register(dto: RegisterUserDto): Promise<RegisterResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const normalizedMobile = dto.mobileNumber.trim();
    const normalizedPan = dto.panNumber.toUpperCase().trim();

    // Hash password and prepare OTP before opening DB transaction
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);
    const userRoleId = await lookupService.getDetailId('USER_ROLES', 'USER');
    const expiresInMinutes = env.otp.expiryMinutes;
    const otpCode = this.generateSixDigitOtp();
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

    const transaction = await sequelize.transaction();
    let createdUser: User;

    try {
      // 1. Verify uniqueness inside transaction
      const existingEmail = await this.userRepo.findByEmail(normalizedEmail, transaction);
      if (existingEmail) {
        throw AppError.conflict(
          'An account with this email address already exists',
          'DUPLICATE_EMAIL',
        );
      }

      const existingMobile = await this.userRepo.findByMobile(normalizedMobile, transaction);
      if (existingMobile) {
        throw AppError.conflict(
          'An account with this mobile number already exists',
          'DUPLICATE_MOBILE',
        );
      }

      const existingPan = await this.userRepo.findByPan(normalizedPan, transaction);
      if (existingPan) {
        throw AppError.conflict('An account with this PAN number already exists', 'DUPLICATE_PAN');
      }

      // 2. Create user with isActive = false
      createdUser = await this.userRepo.create(
        {
          name: dto.name,
          email: normalizedEmail,
          passwordHash,
          panNumber: normalizedPan,
          mobileNumber: normalizedMobile,
          roleId: userRoleId,
          isActive: false,
        },
        transaction,
      );

      // 3. Store 6-digit OTP in user_otps
      await this.otpRepo.createOtp(
        {
          userId: createdUser.id,
          purpose: 'EMAIL_VERIFICATION',
          otpCode,
          expiresAt,
        },
        transaction,
      );

      // 4. Send 6-digit OTP email (any failure rolls back user + OTP creation)
      await emailService.sendRegistrationOtpEmail(createdUser.email, {
        name: createdUser.name,
        otp: otpCode,
        expiresInMinutes,
      });

      await transaction.commit();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // Ignore rollback failure to preserve original error
      }
      throw error;
    }

    return {
      requiresVerification: true,
      email: createdUser.email,
      expiresInMinutes,
      user: this.sanitizeUser(createdUser, 'USER'),
    };
  }

  private async verifyUserOtp(userId: number, purpose: OtpPurpose, rawOtp: string): Promise<UserOtp> {
    const normalizedOtp = rawOtp.trim();
    const otpRecord = await this.otpRepo.findLatestActiveOtp(userId, purpose);
    if (!otpRecord) {
      throw AppError.badRequest(
        'Verification code not found or expired. Please request a new OTP.',
        'OTP_EXPIRED',
      );
    }

    if (otpRecord.expiresAt.getTime() < Date.now()) {
      throw AppError.badRequest(
        'Verification code has expired. Please request a new OTP.',
        'OTP_EXPIRED',
      );
    }

    if (otpRecord.attempts >= otpRecord.maxAttempts) {
      throw AppError.badRequest(
        'Too many invalid attempts. Please request a new OTP.',
        'OTP_MAX_ATTEMPTS',
      );
    }

    if (otpRecord.otpCode !== normalizedOtp) {
      const updatedOtp = await this.otpRepo.incrementAttempts(otpRecord);
      if (updatedOtp.attempts >= updatedOtp.maxAttempts) {
        throw AppError.badRequest(
          'Too many invalid attempts. Please request a new OTP.',
          'OTP_MAX_ATTEMPTS',
        );
      }
      throw AppError.badRequest('Invalid verification code. Please try again.', 'INVALID_OTP');
    }

    return otpRecord;
  }

  private async issueOtpWithCooldown(
    user: User,
    purpose: OtpPurpose,
    sendFn: (otpCode: string, expiresInMinutes: number) => Promise<unknown>,
  ): Promise<{ email: string; expiresInMinutes: number }> {
    const latestOtp = await this.otpRepo.findLatestActiveOtp(user.id, purpose);
    if (latestOtp && Date.now() - latestOtp.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
      throw AppError.badRequest(
        'Please wait a few seconds before requesting another verification code.',
        'OTP_COOLDOWN',
      );
    }

    const expiresInMinutes = env.otp.expiryMinutes;
    const otpCode = this.generateSixDigitOtp();
    const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000);

    const transaction = await sequelize.transaction();
    try {
      await this.otpRepo.invalidatePendingOtps(user.id, purpose, transaction);
      await this.otpRepo.createOtp(
        {
          userId: user.id,
          purpose,
          otpCode,
          expiresAt,
        },
        transaction,
      );

      await sendFn(otpCode, expiresInMinutes);
      await transaction.commit();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // Preserve original error
      }
      throw error;
    }

    return {
      email: user.email,
      expiresInMinutes,
    };
  }

  async verifyEmailOtp(dto: VerifyEmailOtpDto): Promise<AuthResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.userRepo.findByEmail(normalizedEmail);
    if (!user) {
      throw AppError.badRequest('Invalid email or verification code', 'INVALID_OTP');
    }

    if (user.isActive) {
      throw AppError.badRequest('Email is already verified. Please sign in.', 'ALREADY_VERIFIED');
    }

    const otpRecord = await this.verifyUserOtp(user.id, 'EMAIL_VERIFICATION', dto.otp);

    const activatedUser = await sequelize.transaction(async (transaction) => {
      await this.otpRepo.markConsumed(otpRecord, transaction);
      const updated = await this.userRepo.update(user.id, { isActive: true }, transaction);
      if (!updated) {
        throw AppError.notFound('User not found');
      }
      return updated;
    });

    const roleCode = activatedUser.role ? activatedUser.role.code : 'USER';

    // Send onboarding welcome email non-blockingly once verified
    void emailService
      .sendOnboardingEmail(activatedUser.email, { name: activatedUser.name })
      .catch((err) => {
        console.error('[AuthService] Failed to send onboarding email:', err);
      });

    const token = this.generateToken({
      id: activatedUser.id,
      email: activatedUser.email,
      role: roleCode,
      roleId: activatedUser.roleId,
      name: activatedUser.name,
    });

    return {
      user: this.sanitizeUser(activatedUser, roleCode),
      token,
    };
  }

  async resendEmailOtp(dto: ResendEmailOtpDto): Promise<ResendOtpResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.userRepo.findByEmail(normalizedEmail);

    if (!user) {
      throw AppError.notFound('No account found with this email address', 'USER_NOT_FOUND');
    }

    if (user.isActive) {
      throw AppError.badRequest(
        'This email is already verified. Please sign in.',
        'ALREADY_VERIFIED',
      );
    }

    return this.issueOtpWithCooldown(user, 'EMAIL_VERIFICATION', (otpCode, expiresInMinutes) =>
      emailService.sendRegistrationOtpEmail(user.email, {
        name: user.name,
        otp: otpCode,
        expiresInMinutes,
      }),
    );
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<ForgotPasswordResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.userRepo.findByEmail(normalizedEmail);

    if (!user) {
      throw AppError.notFound('No account found with this email address', 'USER_NOT_FOUND');
    }

    if (!user.isActive) {
      const hasPendingVerification = await this.otpRepo.hasAnyEmailVerificationRecord(user.id);
      if (!hasPendingVerification) {
        throw AppError.unauthorized(
          'Account has been deactivated. Please contact support.',
          'ACCOUNT_DEACTIVATED',
        );
      }
    }

    return this.issueOtpWithCooldown(user, 'FORGOT_PASSWORD', (otpCode, expiresInMinutes) =>
      emailService.sendForgotPasswordEmail(user.email, {
        name: user.name,
        otpOrResetLink: otpCode,
        expiresInMinutes,
      }),
    );
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ email: string; emailVerified: boolean }> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.userRepo.findByEmail(normalizedEmail);

    if (!user) {
      throw AppError.badRequest('Invalid email or verification code', 'INVALID_OTP');
    }

    const wasInactive = !user.isActive;
    if (wasInactive) {
      const hasPendingVerification = await this.otpRepo.hasAnyEmailVerificationRecord(user.id);
      if (!hasPendingVerification) {
        throw AppError.unauthorized(
          'Account has been deactivated. Please contact support.',
          'ACCOUNT_DEACTIVATED',
        );
      }
    }

    const otpRecord = await this.verifyUserOtp(user.id, 'FORGOT_PASSWORD', dto.otp);
    const passwordHash = await bcrypt.hash(dto.newPassword, 12);

    await sequelize.transaction(async (transaction) => {
      await this.otpRepo.markConsumed(otpRecord, transaction);

      // Verifying email via reset OTP also completes email verification if still pending
      if (wasInactive) {
        await this.otpRepo.invalidatePendingOtps(user.id, 'EMAIL_VERIFICATION', transaction);
      }

      await this.userRepo.update(
        user.id,
        wasInactive ? { passwordHash, isActive: true } : { passwordHash },
        transaction,
      );
    });

    return {
      email: user.email,
      emailVerified: true,
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();

    // 1. Find user by email
    const user = await this.userRepo.findByEmail(normalizedEmail);
    if (!user) {
      throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 2. Verify password
    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 3. Verify account is active (verified)
    if (!user.isActive) {
      const hasPendingVerification = await this.otpRepo.hasAnyEmailVerificationRecord(user.id);
      if (hasPendingVerification) {
        throw AppError.unauthorized(
          'Please verify your email address with OTP before signing in.',
          'EMAIL_NOT_VERIFIED',
        );
      }

      throw AppError.unauthorized(
        'Account has been deactivated. Please contact support.',
        'ACCOUNT_DEACTIVATED',
      );
    }

    // 4. Determine role code
    const roleCode = user.role ? user.role.code : 'USER';

    // 5. Generate JWT
    const token = this.generateToken({
      id: user.id,
      email: user.email,
      role: roleCode,
      roleId: user.roleId,
      name: user.name,
    });

    return {
      user: this.sanitizeUser(user, roleCode),
      token,
    };
  }

  generateToken(payload: AuthUserPayload, expiresIn?: jwt.SignOptions['expiresIn']): string {
    // Encrypt sensitive payload data with AES-256-GCM to prevent identity exposure
    const encryptedData = encryptPayload(payload, env.jwt.secret);
    return jwt.sign({ data: encryptedData }, env.jwt.secret, {
      expiresIn: (expiresIn || env.jwt.expiresIn) as jwt.SignOptions['expiresIn'],
    });
  }

  verifyToken(token: string): AuthUserPayload {
    try {
      const decoded = jwt.verify(token, env.jwt.secret) as { data?: string } & Partial<AuthUserPayload>;
      if (decoded.data && typeof decoded.data === 'string') {
        return decryptPayload<AuthUserPayload>(decoded.data, env.jwt.secret);
      }
      // Backward compatibility fallback for legacy or test tokens
      if (decoded.id && decoded.email) {
        return decoded as AuthUserPayload;
      }
      throw new Error('Malformed token payload');
    } catch (err: any) {
      if (err?.name === 'TokenExpiredError') {
        throw AppError.unauthorized('Session expired. Please login again.', 'TOKEN_EXPIRED');
      }
      throw AppError.unauthorized('Invalid or expired authentication token', 'INVALID_TOKEN');
    }
  }

  maskPan(pan: string): string {
    if (!pan || pan.length !== 10) return '**********';
    // Expose first 5 letters and last 1 letter, mask the 4 middle digits (e.g. ABCDE****F)
    return `${pan.slice(0, 5)}****${pan.slice(9)}`;
  }

  sanitizeUser(user: User, roleCode: string): SanitizedUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: roleCode,
      mobileNumber: user.mobileNumber,
      maskedPan: this.maskPan(user.panNumber),
      panNumber: user.panNumber,
      isActive: user.isActive,
      createdAt: user.createdAt,
    };
  }

  async updateProfile(userId: number, dto: UpdateProfileDto): Promise<SanitizedUser> {
    const normalizedMobile = dto.mobileNumber.trim();

    // Check if another user already has this mobile number
    const existingMobile = await this.userRepo.findByMobile(normalizedMobile);
    if (existingMobile && Number(existingMobile.id) !== Number(userId)) {
      throw AppError.conflict(
        'An account with this mobile number already exists',
        'DUPLICATE_MOBILE',
      );
    }

    const updatedUser = await this.userRepo.update(userId, {
      name: dto.name.trim(),
      mobileNumber: normalizedMobile,
    });

    if (!updatedUser) {
      throw AppError.notFound('User not found');
    }

    const roleCode = updatedUser.role ? updatedUser.role.code : 'USER';
    return this.sanitizeUser(updatedUser, roleCode);
  }

  async changePassword(userId: number, dto: ChangePasswordDto): Promise<void> {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw AppError.notFound('User not found');
    }

    const isPasswordValid = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!isPasswordValid) {
      throw AppError.unauthorized('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(dto.newPassword, saltRounds);

    await this.userRepo.update(userId, { passwordHash });
  }
}

export const authService = new AuthService();
