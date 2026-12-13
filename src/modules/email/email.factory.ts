import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import type { IEmailProvider } from './email.interface.js';
import type { EmailProviderType } from './email.types.js';
import { ConsoleEmailProvider } from './providers/console.provider.js';
import { SmtpEmailProvider } from './providers/smtp.provider.js';

const smtpProvider = new SmtpEmailProvider();
const consoleProvider = new ConsoleEmailProvider();

export const EmailFactory = {
  getProvider(providerOverride?: EmailProviderType): IEmailProvider {
    const providerType = providerOverride || env.email.provider;

    switch (providerType) {
      case 'SMTP':
        return smtpProvider;
      case 'CONSOLE':
        return consoleProvider;
      default:
        throw AppError.internal(
          `Unsupported email provider configured: "${String(providerType)}"`,
          'UNSUPPORTED_EMAIL_PROVIDER',
        );
    }
  },
};
