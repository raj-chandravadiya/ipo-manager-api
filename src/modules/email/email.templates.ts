import type {
  ForgotPasswordEmailData,
  OnboardingEmailData,
  RegistrationOtpEmailData,
} from './email.types.js';

export interface RenderedEmailTemplate {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const DEFAULT_FOOTER_NOTE =
  'This is an automated email from IPO Manager. Please do not reply directly to this message.';
const OTP_SECURITY_FOOTER_NOTE =
  'This is an automated security notification from IPO Manager. Do not share OTP codes with anyone.';

function wrapEmailLayout(
  title: string,
  bodyHtml: string,
  footerNote = DEFAULT_FOOTER_NOTE,
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8faf9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#06261f;padding:20px 28px;">
              <div style="font-size:18px;font-weight:700;color:#ffffff;letter-spacing:-0.01em;">IPO Manager</div>
              <div style="font-size:12px;color:#6ee7b7;margin-top:2px;">Portfolio &amp; Allotment Workspace</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
              ${escapeHtml(footerNote)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildRegistrationOtpEmail(data: RegistrationOtpEmailData): RenderedEmailTemplate {
  const safeName = escapeHtml(data.name || 'Investor');
  const safeOtp = escapeHtml(data.otp);
  const subject = `${data.otp} is your IPO Manager verification code`;

  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Verify your email address</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
      Hi ${safeName},<br />
      Use the 6-digit verification code below to activate your IPO Manager account:
    </p>
    <div style="margin:20px 0;padding:18px;background-color:#f0fdf6;border:1px solid #a7f3d0;border-radius:12px;text-align:center;">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.35em;color:#06261f;">${safeOtp}</span>
    </div>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">
      This code expires in <strong>${data.expiresInMinutes} minutes</strong>. If you did not create an account, you can safely ignore this email.
    </p>
    `,
    OTP_SECURITY_FOOTER_NOTE,
  );

  const text = `Hi ${data.name || 'Investor'},\n\nYour IPO Manager verification code is: ${data.otp}\n\nThis code expires in ${data.expiresInMinutes} minutes. Do not share it with anyone.`;

  return { subject, html, text };
}

export function buildOnboardingEmail(data: OnboardingEmailData): RenderedEmailTemplate {
  const safeName = escapeHtml(data.name || 'Investor');
  const subject = 'Welcome to IPO Manager — Your account is verified';

  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Welcome aboard, ${safeName}!</h1>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#475569;">
      Your email has been verified and your IPO Manager account is now active.
    </p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">
      You can now add your Demat accounts, configure funding sources, track active IPO applications, verify registrar allotments, and calculate realized net returns in one place.
    </p>
    `,
    'Thank you for choosing IPO Manager. Keep your account credentials private and manage your portfolio securely.',
  );

  const text = `Welcome aboard, ${data.name || 'Investor'}!\n\nYour email has been verified and your IPO Manager account is now active.`;

  return { subject, html, text };
}

export function buildForgotPasswordEmail(data: ForgotPasswordEmailData): RenderedEmailTemplate {
  const safeName = escapeHtml(data.name || 'Investor');
  const safeToken = escapeHtml(data.otpOrResetLink);
  const subject = 'Reset your IPO Manager password';

  const html = wrapEmailLayout(
    subject,
    `
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Password reset request</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
      Hi ${safeName},<br />
      We received a request to reset your password. Use the verification code below to continue:
    </p>
    <div style="margin:20px 0;padding:16px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;text-align:center;">
      <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:26px;font-weight:700;letter-spacing:0.25em;color:#0f172a;">${safeToken}</span>
    </div>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">
      This code is valid for <strong>${data.expiresInMinutes} minutes</strong>. If you did not request a password reset, no action is needed.
    </p>
    `,
    OTP_SECURITY_FOOTER_NOTE,
  );

  const text = `Hi ${data.name || 'Investor'},\n\nYour password reset code is: ${data.otpOrResetLink}\nValid for ${data.expiresInMinutes} minutes.`;

  return { subject, html, text };
}
