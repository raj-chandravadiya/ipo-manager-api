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

export interface AuthResponseData {
  user: SanitizedUser;
  token: string;
}
