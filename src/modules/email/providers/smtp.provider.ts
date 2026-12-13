import nodemailer, { type Transporter } from 'nodemailer';
import { AppError } from '../../../common/errors/app-error.js';
import { env } from '../../../config/env.js';
import type { IEmailProvider } from '../email.interface.js';
import type { SendEmailPayload, SendEmailResult } from '../email.types.js';

export class SmtpEmailProvider implements IEmailProvider {
  readonly name = 'SMTP' as const;
  private transporter: Transporter | null = null;
  private configSignature: string | null = null;

  private getTransporter(): { transporter: Transporter; user: string } {
    const { host, port, secure, user, pass } = env.email.smtp;
    const trimmedUser = user.trim();
    const normalizedPass = host.toLowerCase().includes('gmail') ? pass.replace(/\s+/g, '') : pass;

    if (!trimmedUser || !normalizedPass) {
      throw AppError.internal(
        'SMTP email delivery is not configured. Please set SMTP_USER and SMTP_PASS in environment configuration.',
        'EMAIL_CONFIG_ERROR',
      );
    }

    const signature = `${host}:${port}:${secure}:${trimmedUser}`;
    if (!this.transporter || this.configSignature !== signature) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: {
          user: trimmedUser,
          pass: normalizedPass,
        },
      });
      this.configSignature = signature;
    }

    return { transporter: this.transporter, user: trimmedUser };
  }

  async send(payload: SendEmailPayload): Promise<SendEmailResult> {
    const { transporter, user } = this.getTransporter();
    const from = payload.from || env.email.from || `IPO Manager <${user}>`;
    const replyTo = payload.replyTo || env.email.replyTo;
    const recipients = Array.isArray(payload.to) ? payload.to.join(', ') : payload.to;

    try {
      const info = await transporter.sendMail({
        from,
        to: recipients,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        replyTo,
      });

      return {
        success: true,
        provider: this.name,
        messageId: info.messageId,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown SMTP error';
      console.error('[SmtpEmailProvider] Failed to send email:', message);
      throw AppError.internal(
        'Failed to deliver email via SMTP. Check SMTP_USER, SMTP_PASS, and network connectivity.',
        'EMAIL_DELIVERY_FAILED',
      );
    }
  }
}
