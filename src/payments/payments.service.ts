import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingStatus, NotificationType, PaymentStatus } from '@prisma/client';
import * as crypto from 'crypto';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly paystackSecretKey: string;
  private readonly paystackBaseUrl = 'https://api.paystack.co';

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private notifications: NotificationsService,
  ) {
    this.paystackSecretKey = config.get<string>('PAYSTACK_SECRET_KEY') ?? '';
  }

  async initializePayment(bookingId: string, userId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { user: true, room: true, payment: true },
    });

    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) throw new BadRequestException('Unauthorized');
    if (booking.payment?.status === PaymentStatus.PAID) {
      throw new BadRequestException('Booking already paid');
    }

    const reference = `ZEN-${bookingId.slice(0, 8)}-${Date.now()}`;
    const amountKobo = Math.round(Number(booking.totalAmount) * 100);

    const response = await fetch(`${this.paystackBaseUrl}/transaction/initialize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.paystackSecretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: booking.user.email,
        amount: amountKobo,
        reference,
        metadata: {
          bookingId,
          userId,
          roomName: booking.room.name,
        },
        callback_url: `${this.config.get('FRONTEND_URL')}/user/bookings/${bookingId}?payment=success`,
      }),
    });

    const data: any = await response.json();
    if (!data.status) throw new BadRequestException(data.message ?? 'Payment initialization failed');

    await this.prisma.$transaction([
      this.prisma.booking.update({ where: { id: bookingId }, data: { paystackRef: reference } }),
      this.prisma.payment.update({
        where: { bookingId },
        data: { paystackRef: reference },
      }),
    ]);

    return { authorizationUrl: data.data.authorization_url, reference };
  }

  async handleWebhook(rawBody: Buffer, signature: string) {
    const hash = crypto
      .createHmac('sha512', this.paystackSecretKey)
      .update(rawBody)
      .digest('hex');

    if (hash !== signature) {
      this.logger.warn('Invalid Paystack webhook signature');
      return;
    }

    const event = JSON.parse(rawBody.toString());
    this.logger.log(`Paystack event: ${event.event}`);

    if (event.event === 'charge.success') {
      await this.handleChargeSuccess(event.data);
    }
  }

  private async handleChargeSuccess(data: any) {
    const { reference, amount, channel, id: paystackId } = data;

    const booking = await this.prisma.booking.findFirst({
      where: { paystackRef: reference },
      include: { user: true, room: true },
    });

    if (!booking) {
      this.logger.warn(`No booking found for reference: ${reference}`);
      return;
    }

    await this.prisma.$transaction([
      this.prisma.payment.update({
        where: { bookingId: booking.id },
        data: {
          status: PaymentStatus.PAID,
          paystackId: String(paystackId),
          channel,
          paidAt: new Date(),
          amount: amount / 100,
        },
      }),
      this.prisma.booking.update({
        where: { id: booking.id },
        data: {
          paymentStatus: PaymentStatus.PAID,
          status: BookingStatus.CONFIRMED,
        },
      }),
    ]);

    await this.notifications.create({
      userId: booking.userId,
      title: 'Payment Confirmed',
      message: `Your payment of ₦${(amount / 100).toLocaleString()} for ${booking.room.name} has been confirmed.`,
      type: NotificationType.PAYMENT_CONFIRMED,
      link: `/user/bookings/${booking.id}`,
    });
  }

  async confirmOnSitePayment(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { room: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');

    await this.prisma.$transaction([
      this.prisma.payment.update({
        where: { bookingId },
        data: { status: PaymentStatus.PAID, paidAt: new Date() },
      }),
      this.prisma.booking.update({
        where: { id: bookingId },
        data: { paymentStatus: PaymentStatus.PAID, status: BookingStatus.CONFIRMED },
      }),
    ]);

    await this.notifications.create({
      userId: booking.userId,
      title: 'On-site Payment Confirmed',
      message: `Your on-site payment for ${booking.room.name} has been recorded.`,
      type: NotificationType.PAYMENT_CONFIRMED,
      link: `/user/bookings/${bookingId}`,
    });

    return { message: 'On-site payment confirmed' };
  }
}
