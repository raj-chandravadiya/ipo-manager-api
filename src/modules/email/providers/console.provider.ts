import { env } from '../../../config/env.js';
import type { IEmailProvider } from '../email.interface.js';
import type { SendEmailPayload, SendEmailResult } from '../email.types.js';

/**
 * Local/test provider that logs outbound emails to stdout instead of calling an external API.
 * Useful in offline development when EMAIL_PROVIDER=CONSOLE.
 */
export class ConsoleEmailProvider implements IEmailProvider {
  readonly name = 'CONSOLE' as const;

  async send(payload: SendEmailPayload): Promise<SendEmailResult> {
    const recipients = Array.isArray(payload.to) ? payload.to.join(', ') : payload.to;
    console.log(
      `[ConsoleEmailProvider] From: ${payload.from || env.email.from} | To: ${recipients} | Subject: "${payload.subject}"`,
    );
    if (payload.text) {
      console.log(`[ConsoleEmailProvider] Body:\n${payload.text}`);
    }
    return {
      success: true,
      provider: this.name,
      messageId: `console-${Date.now()}`,
    };
  }
}
