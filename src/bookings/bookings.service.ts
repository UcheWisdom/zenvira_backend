import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MailService } from '../mail/mail.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { BookingStatus, NotificationType, PaymentMethod, PaymentStatus } from '@prisma/client';

@Injectable()
export class BookingsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private mail: MailService,
  ) {}

  async create(userId: string, dto: CreateBookingDto) {
    const room = await this.prisma.room.findUnique({ where: { id: dto.roomId } });
    if (!room) throw new NotFoundException('Room not found');
    if (!room.isAvailable) throw new BadRequestException('Room is not available');

    const checkIn = new Date(dto.checkIn);
    const checkOut = new Date(dto.checkOut);

    if (checkIn >= checkOut) throw new BadRequestException('Check-out must be after check-in');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (checkIn < today) throw new BadRequestException('Check-in cannot be in the past');

    const conflict = await this.prisma.booking.findFirst({
      where: {
        roomId: dto.roomId,
        status: { notIn: [BookingStatus.CANCELLED, BookingStatus.CHECKED_OUT] },
        AND: [{ checkIn: { lt: checkOut } }, { checkOut: { gt: checkIn } }],
      },
    });
    if (conflict) throw new BadRequestException('Room is already booked for these dates');

    const nights = Math.ceil((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));
    const totalAmount = Number(room.pricePerNight) * nights;

    const booking = await this.prisma.booking.create({
      data: {
        userId,
        roomId: dto.roomId,
        checkIn,
        checkOut,
        nights,
        totalAmount: String(totalAmount),
        paymentMethod: dto.paymentMethod,
        guestCount: dto.guestCount ?? 1,
        specialRequests: dto.specialRequests,
        status: BookingStatus.PENDING,
      },
      include: { room: true, user: { select: { firstName: true, lastName: true, email: true } } },
    });

    await this.prisma.payment.create({
      data: { bookingId: booking.id, amount: String(totalAmount) },
    });

    await this.notifications.create({
      userId,
      title: 'Booking Received',
      message: `Your booking for ${room.name} (${nights} night${nights > 1 ? 's' : ''}) is pending confirmation.`,
      type: NotificationType.BOOKING_CREATED,
      link: `/user/bookings/${booking.id}`,
    });

    const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN' } });
    for (const admin of admins) {
      await this.notifications.create({
        userId: admin.id,
        title: 'New Booking',
        message: `${booking.user.firstName} ${booking.user.lastName} booked ${room.name}`,
        type: NotificationType.BOOKING_CREATED,
        link: `/admin/bookings/${booking.id}`,
      });
    }

    await this.mail.sendBookingConfirmation({
      to: booking.user.email,
      name: booking.user.firstName,
      bookingId: booking.id,
      roomName: room.name,
      checkIn,
      checkOut,
      totalAmount: Number(totalAmount),
      paymentMethod: dto.paymentMethod,
    });

    return booking;
  }

  async findUserBookings(userId: string, page = 1, limit = 10, status?: BookingStatus) {
    const skip = (page - 1) * limit;
    const where = { userId, ...(status && { status }) };
    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        skip,
        take: limit,
        include: { room: { select: { name: true, type: true, images: true, roomNumber: true } }, payment: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.booking.count({ where }),
    ]);
    return { data: bookings, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findOne(id: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        room: true,
        user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        payment: true,
        review: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  async findAllAdmin(page = 1, limit = 20, status?: BookingStatus, search?: string) {
    const skip = (page - 1) * limit;
    const where: any = {
      ...(status && { status }),
      ...(search && {
        OR: [
          { id: { contains: search, mode: 'insensitive' } },
          { user: { firstName: { contains: search, mode: 'insensitive' } } },
          { user: { lastName: { contains: search, mode: 'insensitive' } } },
          { user: { email: { contains: search, mode: 'insensitive' } } },
        ],
      }),
    };

    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        skip,
        take: limit,
        include: {
          room: { select: { name: true, type: true, roomNumber: true } },
          user: { select: { firstName: true, lastName: true, email: true, phone: true } },
          payment: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.booking.count({ where }),
    ]);

    return { data: bookings, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getCalendarBookings(from: Date, to: Date) {
    return this.prisma.booking.findMany({
      where: {
        status: { not: BookingStatus.CANCELLED },
        checkIn: { lt: to },
        checkOut: { gt: from },
      },
      select: {
        id: true,
        roomId: true,
        checkIn: true,
        checkOut: true,
        status: true,
        room: { select: { roomNumber: true, name: true } },
        user: { select: { firstName: true, lastName: true } },
      },
      orderBy: { checkIn: 'asc' },
    });
  }

  async updateStatus(id: string, status: BookingStatus, adminId: string) {
    const booking = await this.findOne(id);

    const validTransitions: Record<BookingStatus, BookingStatus[]> = {
      PENDING: [BookingStatus.CONFIRMED, BookingStatus.CANCELLED],
      CONFIRMED: [BookingStatus.CHECKED_IN, BookingStatus.CANCELLED],
      CHECKED_IN: [BookingStatus.CHECKED_OUT],
      CHECKED_OUT: [],
      CANCELLED: [],
    };

    if (!validTransitions[booking.status].includes(status)) {
      throw new BadRequestException(`Cannot transition from ${booking.status} to ${status}`);
    }

    if (status === BookingStatus.CHECKED_OUT && booking.paymentStatus !== PaymentStatus.PAID) {
      throw new BadRequestException('Outstanding balance must be cleared before check-out');
    }

    const updated = await this.prisma.booking.update({
      where: { id },
      data: { status },
      include: { room: true, user: { select: { firstName: true, email: true } } },
    });

    const notifMap: Partial<Record<BookingStatus, { title: string; message: string; type: NotificationType }>> = {
      CONFIRMED: {
        title: 'Booking Confirmed',
        message: `Your booking for ${booking.room.name} has been confirmed!`,
        type: NotificationType.BOOKING_CONFIRMED,
      },
      CANCELLED: {
        title: 'Booking Cancelled',
        message: `Your booking for ${booking.room.name} has been cancelled.`,
        type: NotificationType.BOOKING_CANCELLED,
      },
      CHECKED_IN: {
        title: 'Welcome!',
        message: `You have been checked in to ${booking.room.name}. Enjoy your stay!`,
        type: NotificationType.CHECKED_IN,
      },
      CHECKED_OUT: {
        title: 'Checked Out',
        message: `You have been checked out from ${booking.room.name}. Thank you for staying with us!`,
        type: NotificationType.CHECKED_OUT,
      },
    };

    const notif = notifMap[status];
    if (notif) {
      await this.notifications.create({
        userId: booking.userId,
        title: notif.title,
        message: notif.message,
        type: notif.type,
        link: `/user/bookings/${booking.id}`,
      });
    }

    return updated;
  }

  async cancelByUser(id: string, userId: string) {
    const booking = await this.findOne(id);
    if (booking.userId !== userId) throw new ForbiddenException();
    const cancellableStatuses: string[] = [BookingStatus.PENDING, BookingStatus.CONFIRMED];
    if (!cancellableStatuses.includes(booking.status)) {
      throw new BadRequestException('Booking cannot be cancelled at this stage');
    }
    return this.updateStatus(id, BookingStatus.CANCELLED, userId);
  }

  async getAdminStats() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

    const [total, todayCheckIns, monthlyRevenue, statusCounts] = await Promise.all([
      this.prisma.booking.count(),
      this.prisma.booking.count({
        where: { checkIn: { gte: today }, status: BookingStatus.CONFIRMED },
      }),
      this.prisma.payment.aggregate({
        where: { status: 'PAID', paidAt: { gte: monthStart } },
        _sum: { amount: true },
      }),
      this.prisma.booking.groupBy({ by: ['status'], _count: true }),
    ]);

    return { total, todayCheckIns, monthlyRevenue: monthlyRevenue._sum.amount ?? 0, statusCounts };
  }

  async submitReview(bookingId: string, userId: string, rating: number, comment?: string) {
    const booking = await this.findOne(bookingId);
    if (booking.userId !== userId) throw new ForbiddenException();
    if (booking.status !== BookingStatus.CHECKED_OUT) {
      throw new BadRequestException('You can only review after check-out');
    }
    if (booking.review) throw new BadRequestException('Review already submitted');

    const review = await this.prisma.review.create({
      data: { userId, bookingId, rating, comment },
    });

    await this.notifications.create({
      userId,
      title: 'Review Submitted',
      message: `Thank you for reviewing your stay at ${booking.room.name}!`,
      type: NotificationType.REVIEW_SUBMITTED,
    });

    return review;
  }
}
