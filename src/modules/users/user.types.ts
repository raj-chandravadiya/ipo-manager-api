export interface AuthUserPayload {
  id: number;
  email: string;
  role: string; // 'USER' | 'ADMIN'
  roleId: number;
  name: string;
}

export interface SanitizedUser {
  id: number;
  name: string;
  email: string;
  role: string;
  mobileNumber: string;
  maskedPan: string;
  panNumber: string;
  isActive: boolean;
  createdAt: Date;
}

export interface RegisterUserDto {
  name: string;
  email: string;
  password: string;
  panNumber: string;
  mobileNumber: string;
}

export interface LoginDto {
  email: string;
  password: string;
}

export interface UpdateProfileDto {
  name: string;
  mobileNumber: string;
}

export interface ChangePasswordDto {
  currentPassword: string;
  newPassword: string;
}

export interface VerifyEmailOtpDto {
  email: string;
  otp: string;
}

export interface ResendEmailOtpDto {
  email: string;
}

export interface RegisterResponseData {
  requiresVerification: boolean;
  email: string;
  expiresInMinutes: number;
  user: SanitizedUser;
  token?: string;
}

export interface ResendOtpResponseData {
  email: string;
  expiresInMinutes: number;
}

export interface ForgotPasswordDto {
  email: string;
}

export interface ResetPasswordDto {
  email: string;
  otp: string;
  newPassword: string;
}

export interface ForgotPasswordResponseData {
  email: string;
  expiresInMinutes: number;
}

export interface AuthResponseData {
  user: SanitizedUser;
  token: string;
}
