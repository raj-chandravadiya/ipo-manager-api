import { EmailFactory } from './email.factory.js';
import {
  buildForgotPasswordEmail,
  buildOnboardingEmail,
  buildRegistrationOtpEmail,
} from './email.templates.js';
import type {
  ForgotPasswordEmailData,
  OnboardingEmailData,
  RegistrationOtpEmailData,
  SendEmailPayload,
  SendEmailResult,
} from './email.types.js';

export class EmailService {
  async sendEmail(payload: SendEmailPayload): Promise<SendEmailResult> {
    const provider = EmailFactory.getProvider();
    return provider.send(payload);
  }

  async sendRegistrationOtpEmail(
    to: string,
    data: RegistrationOtpEmailData,
  ): Promise<SendEmailResult> {
    const template = buildRegistrationOtpEmail(data);
    return this.sendEmail({
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
      tags: [{ name: 'event', value: 'email_verification_otp' }],
    });
  }

  async sendOnboardingEmail(to: string, data: OnboardingEmailData): Promise<SendEmailResult> {
    const template = buildOnboardingEmail(data);
    return this.sendEmail({
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
      tags: [{ name: 'event', value: 'onboarding' }],
    });
  }

  async sendForgotPasswordEmail(
    to: string,
    data: ForgotPasswordEmailData,
  ): Promise<SendEmailResult> {
    const template = buildForgotPasswordEmail(data);
    return this.sendEmail({
      to,
      subject: template.subject,
      html: template.html,
      text: template.text,
      tags: [{ name: 'event', value: 'forgot_password' }],
    });
  }
}

export const emailService = new EmailService();
