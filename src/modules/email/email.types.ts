export type EmailProviderType = 'SMTP' | 'CONSOLE';

export type EmailEventType = 'EMAIL_VERIFICATION_OTP' | 'ONBOARDING' | 'FORGOT_PASSWORD';

export interface SendEmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  tags?: Array<{ name: string; value: string }>;
}

export interface SendEmailResult {
  success: boolean;
  provider: EmailProviderType;
  messageId?: string;
}

export interface RegistrationOtpEmailData {
  name: string;
  otp: string;
  expiresInMinutes: number;
}

export interface OnboardingEmailData {
  name: string;
}

export interface ForgotPasswordEmailData {
  name: string;
  otpOrResetLink: string;
  expiresInMinutes: number;
}
