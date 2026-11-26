import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AppError } from '../../common/errors/app-error.js';
import { decryptPayload, encryptPayload } from '../../common/utils/crypto.util.js';
import { env } from '../../config/env.js';
import { lookupService } from '../lookups/lookup.service.js';
import type { User } from '../users/user.model.js';
import { UserRepository } from '../users/user.repository.js';
import type {
  AuthResponseData,
  AuthUserPayload,
  ChangePasswordDto,
  LoginDto,
  RegisterUserDto,
  SanitizedUser,
  UpdateProfileDto,
} from '../users/user.types.js';

export class AuthService {
  private userRepo: UserRepository;

  constructor(userRepo = new UserRepository()) {
    this.userRepo = userRepo;
  }

  async register(dto: RegisterUserDto): Promise<AuthResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const normalizedMobile = dto.mobileNumber.trim();
    const normalizedPan = dto.panNumber.toUpperCase().trim();

    // 1. Verify uniqueness
    const existingEmail = await this.userRepo.findByEmail(normalizedEmail);
    if (existingEmail) {
      throw AppError.conflict(
        'An account with this email address already exists',
        'DUPLICATE_EMAIL',
      );
    }

    const existingMobile = await this.userRepo.findByMobile(normalizedMobile);
    if (existingMobile) {
      throw AppError.conflict(
        'An account with this mobile number already exists',
        'DUPLICATE_MOBILE',
      );
    }

    const existingPan = await this.userRepo.findByPan(normalizedPan);
    if (existingPan) {
      throw AppError.conflict('An account with this PAN number already exists', 'DUPLICATE_PAN');
    }

    // 2. Hash password with bcryptjs
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(dto.password, saltRounds);

    // 3. Resolve default USER role ID from lookup system
    const userRoleId = await lookupService.getDetailId('USER_ROLES', 'USER');

    // 4. Create user record
    const user = await this.userRepo.create({
      name: dto.name,
      email: normalizedEmail,
      passwordHash,
      panNumber: normalizedPan,
      mobileNumber: normalizedMobile,
      roleId: userRoleId,
    });

    // 5. Generate JWT token
    const token = this.generateToken({
      id: user.id,
      email: user.email,
      role: 'USER',
      roleId: userRoleId,
      name: user.name,
    });

    return {
      user: this.sanitizeUser(user, 'USER'),
      token,
    };
  }

  async login(dto: LoginDto): Promise<AuthResponseData> {
    const normalizedEmail = dto.email.toLowerCase().trim();

    // 1. Find user by email
    const user = await this.userRepo.findByEmail(normalizedEmail);
    if (!user) {
      throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    // 2. Verify account is active
    if (!user.isActive) {
      throw AppError.unauthorized(
        'Account has been deactivated. Please contact support.',
        'ACCOUNT_DEACTIVATED',
      );
    }

    // 3. Verify password
    const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      throw AppError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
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
        throw AppError.unauthorized('Authentication token has expired. Please log in again.', 'TOKEN_EXPIRED');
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
