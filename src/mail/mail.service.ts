import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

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

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly isDummyMode: boolean;
  private readonly dummyOtpCode: string;

  constructor(private config: ConfigService) {
    this.isDummyMode = config.get<string>('DUMMY_OTP_MODE') === 'true';
    this.dummyOtpCode = config.get<string>('DUMMY_OTP_CODE') ?? '123456';
  }

  get isUsingDummyOtp(): boolean {
    return this.isDummyMode;
  }

  getDummyCode(): string {
    return this.dummyOtpCode;
  }

  async sendOtp(options: SendOtpOptions): Promise<void> {
    if (this.isDummyMode) {
      this.logger.warn(
        `[DUMMY OTP] To: ${options.to} | Type: ${options.type} | Code: ${this.dummyOtpCode} (real code ignored)`,
      );
      return;
    }

    // TODO: plug in your email provider (Resend, SendGrid, Nodemailer, etc.)
    // Example for Resend:
    // await this.resend.emails.send({
    //   from: 'Zenvira <noreply@yourdomain.com>',
    //   to: options.to,
    //   subject: options.type === 'EMAIL_VERIFICATION' ? 'Verify your email' : 'Reset your password',
    //   html: this.buildOtpTemplate(options),
    // });
    this.logger.log(`[MAIL] OTP sent to ${options.to}`);
  }

  async sendBookingConfirmation(options: SendBookingConfirmationOptions): Promise<void> {
    if (this.isDummyMode) {
      this.logger.log(`[DUMMY MAIL] Booking confirmation to ${options.to}`);
      return;
    }
    // TODO: implement with your email provider
    this.logger.log(`[MAIL] Booking confirmation sent to ${options.to}`);
  }

  async sendWelcome(to: string, name: string): Promise<void> {
    if (this.isDummyMode) {
      this.logger.log(`[DUMMY MAIL] Welcome email to ${to}`);
      return;
    }
    // TODO: implement with your email provider
    this.logger.log(`[MAIL] Welcome email sent to ${to}`);
  }

  async sendGeneric(options: SendGenericEmailOptions): Promise<void> {
    if (this.isDummyMode) {
      this.logger.log(`[DUMMY MAIL] Generic email to ${options.to}: ${options.subject}`);
      return;
    }
    // TODO: implement with your email provider
    this.logger.log(`[MAIL] Email sent to ${options.to}: ${options.subject}`);
  }
}
