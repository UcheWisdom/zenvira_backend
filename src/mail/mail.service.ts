import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export interface SendOtpOptions {
    to: string;
    name: string;
    code: string;
    type: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';
}

export interface SendBookingConfirmationOptions {
    to: string;
    name: string;
    bookingId: string;
    roomName: string;
    checkIn: Date;
    checkOut: Date;
    totalAmount: number;
    paymentMethod: string;
}

export interface SendGenericEmailOptions {
    to: string;
    name: string;
    subject: string;
    body: string;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatDate(date: Date): string {
    return new Intl.DateTimeFormat('en-GB', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    }).format(date);
}

function formatCurrency(amount: number): string {
    return `₦${amount.toLocaleString('en-NG')}`;
}

function layout(bodyHtml: string): string {
    return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background-color:#f4f4f5;font-family:'Helvetica Neue',Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#0f172a;padding:24px 32px;">
                <span style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:0.5px;">ZENVIRA</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;color:#1f2937;font-size:15px;line-height:1.6;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background-color:#f9fafb;color:#9ca3af;font-size:12px;text-align:center;">
                &copy; ${new Date().getFullYear()} Zenvira. All rights reserved.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function otpTemplate(options: SendOtpOptions): string {
    const isVerification = options.type === 'EMAIL_VERIFICATION';
    const heading = isVerification ? 'Verify your email' : 'Reset your password';
    const description = isVerification
        ? 'Use the code below to verify your email address and activate your Zenvira account.'
        : 'Use the code below to reset your Zenvira account password. If you did not request this, you can safely ignore this email.';

    return layout(`
    <p style="margin:0 0 4px;font-size:18px;font-weight:600;color:#0f172a;">${heading}</p>
    <p style="margin:0 0 16px;">Hi ${escapeHtml(options.name)},</p>
    <p style="margin:0 0 24px;">${description}</p>
    <div style="margin:0 0 24px;text-align:center;">
      <span style="display:inline-block;padding:16px 32px;background-color:#f1f5f9;border-radius:8px;font-size:28px;font-weight:700;letter-spacing:8px;color:#0f172a;">${escapeHtml(options.code)}</span>
    </div>
    <p style="margin:0;color:#6b7280;font-size:13px;">This code expires in 15 minutes. Do not share it with anyone.</p>
  `);
}

function welcomeTemplate(name: string): string {
    return layout(`
    <p style="margin:0 0 4px;font-size:18px;font-weight:600;color:#0f172a;">Welcome to Zenvira, ${escapeHtml(name)}!</p>
    <p style="margin:0 0 16px;">Your email has been verified and your account is ready to go.</p>
    <p style="margin:0;">Browse our rooms and book your next stay whenever you're ready.</p>
  `);
}

function bookingConfirmationTemplate(options: SendBookingConfirmationOptions): string {
    return layout(`
    <p style="margin:0 0 4px;font-size:18px;font-weight:600;color:#0f172a;">Booking received</p>
    <p style="margin:0 0 16px;">Hi ${escapeHtml(options.name)}, here are your booking details:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-collapse:collapse;">
      <tr>
        <td style="padding:8px 0;color:#6b7280;">Room</td>
        <td style="padding:8px 0;text-align:right;font-weight:600;">${escapeHtml(options.roomName)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#6b7280;">Check-in</td>
        <td style="padding:8px 0;text-align:right;font-weight:600;">${formatDate(options.checkIn)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#6b7280;">Check-out</td>
        <td style="padding:8px 0;text-align:right;font-weight:600;">${formatDate(options.checkOut)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#6b7280;">Payment method</td>
        <td style="padding:8px 0;text-align:right;font-weight:600;">${escapeHtml(options.paymentMethod)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#6b7280;border-top:1px solid #e5e7eb;">Total</td>
        <td style="padding:8px 0;text-align:right;font-weight:700;border-top:1px solid #e5e7eb;">${formatCurrency(options.totalAmount)}</td>
      </tr>
    </table>
    <p style="margin:0;color:#6b7280;font-size:13px;">Booking reference: ${escapeHtml(options.bookingId)}</p>
  `);
}

function genericTemplate(options: SendGenericEmailOptions): string {
    const bodyHtml = escapeHtml(options.body).replace(/\n/g, '<br />');
    return layout(`
    <p style="margin:0 0 16px;">Hi ${escapeHtml(options.name)},</p>
    <p style="margin:0;">${bodyHtml}</p>
  `);
}

@Injectable()
export class MailService {
    private readonly logger = new Logger(MailService.name);
    private readonly isDummyMode: boolean;
    private readonly dummyOtpCode: string;
    private readonly from: string;
    private readonly resend: Resend | null = null;

    constructor(private config: ConfigService) {
        this.isDummyMode = config.get<string>('DUMMY_OTP_MODE') === 'true';
        this.dummyOtpCode = config.get<string>('DUMMY_OTP_CODE') ?? '123456';
        this.from = config.get<string>('MAIL_FROM') ?? 'Zenvira <onboarding@resend.dev>';

        const apiKey = config.get<string>('RESEND_API_KEY');
        if (apiKey) {
            this.resend = new Resend(apiKey);
        } else if (!this.isDummyMode) {
            throw new Error(
                'RESEND_API_KEY is required when DUMMY_OTP_MODE is not "true". Set it in your .env or enable DUMMY_OTP_MODE for local development.',
            );
        }
    }

    get isUsingDummyOtp(): boolean {
        return this.isDummyMode;
    }

    getDummyCode(): string {
        return this.dummyOtpCode;
    }

    private async deliver(to: string, subject: string, html: string, logLabel: string): Promise<void> {
        if (this.isDummyMode) {
            this.logger.log(`[DUMMY MAIL] ${logLabel} -> ${to}`);
            return;
        }

        const { error } = await this.resend!.emails.send({
            from: this.from,
            to,
            subject,
            html,
        });

        if (error) {
            this.logger.error(`Failed to send "${logLabel}" to ${to}: ${error.message}`);
            throw new Error(`Failed to send email: ${error.message}`);
        }

        this.logger.log(`${logLabel} sent to ${to}`);
    }

    async sendOtp(options: SendOtpOptions): Promise<void> {
        if (this.isDummyMode) {
            this.logger.warn(
                `[DUMMY OTP] To: ${options.to} | Type: ${options.type} | Code: ${this.dummyOtpCode} (real code ignored)`,
            );
            return;
        }

        const subject =
            options.type === 'EMAIL_VERIFICATION' ? 'Verify your Zenvira account' : 'Reset your Zenvira password';
        await this.deliver(options.to, subject, otpTemplate(options), `OTP (${options.type}) email`);
    }

    async sendBookingConfirmation(options: SendBookingConfirmationOptions): Promise<void> {
        await this.deliver(
            options.to,
            `Booking received — ${options.roomName}`,
            bookingConfirmationTemplate(options),
            'Booking confirmation email',
        );
    }

    async sendWelcome(to: string, name: string): Promise<void> {
        await this.deliver(to, 'Welcome to Zenvira', welcomeTemplate(name), 'Welcome email');
    }

    async sendGeneric(options: SendGenericEmailOptions): Promise<void> {
        await this.deliver(options.to, options.subject, genericTemplate(options), 'Generic email');
    }
}