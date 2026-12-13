import type { EmailProviderType, SendEmailPayload, SendEmailResult } from './email.types.js';

/**
 * Contract that every email delivery provider (Resend, SMTP, SES, SendGrid, etc.) must satisfy.
 * Swapping email providers requires implementing this interface and registering it in EmailFactory.
 */
export interface IEmailProvider {
  readonly name: EmailProviderType;
  send(payload: SendEmailPayload): Promise<SendEmailResult>;
}
