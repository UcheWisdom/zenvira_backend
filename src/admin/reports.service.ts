import { Injectable } from '@nestjs/common';
import { Prisma, PaymentStatus, BookingStatus, RoomType, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const MAX_EXPORT_ROWS = 10000;

interface PageOpts {
  page: number;
  limit: number;
  csv: boolean;
}

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  d.setHours(23, 59, 59, 999);
  return d;
}

function pageSlice({ page, limit, csv }: PageOpts) {
  return csv ? { skip: 0, take: MAX_EXPORT_ROWS } : { skip: (page - 1) * limit, take: limit };
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  async getOverview() {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const yearStart = new Date(now.getFullYear(), 0, 1);

    const [
      totalUsers,
      totalGuests,
      totalAdmins,
      totalSuperAdmins,
      newUsersThisMonth,
      totalBookings,
      bookingsThisMonth,
      bookingsByStatus,
      revenueAllTime,
      revenueThisMonth,
      revenueThisYear,
      totalRooms,
      availableRooms,
      roomsByType,
      totalReviews,
      avgRating,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { role: Role.GUEST } }),
      this.prisma.user.count({ where: { role: Role.ADMIN } }),
      this.prisma.user.count({ where: { role: Role.SUPER_ADMIN } }),
      this.prisma.user.count({ where: { createdAt: { gte: monthStart } } }),
      this.prisma.booking.count(),
      this.prisma.booking.count({ where: { createdAt: { gte: monthStart } } }),
      this.prisma.booking.groupBy({ by: ['status'], _count: true }),
      this.prisma.payment.aggregate({ where: { status: PaymentStatus.PAID }, _sum: { amount: true } }),
      this.prisma.payment.aggregate({
        where: { status: PaymentStatus.PAID, paidAt: { gte: monthStart } },
        _sum: { amount: true },
      }),
      this.prisma.payment.aggregate({
        where: { status: PaymentStatus.PAID, paidAt: { gte: yearStart } },
        _sum: { amount: true },
      }),
      this.prisma.room.count(),
      this.prisma.room.count({ where: { isAvailable: true } }),
      this.prisma.room.groupBy({ by: ['type'], _count: true }),
      this.prisma.review.count(),
      this.prisma.review.aggregate({ _avg: { rating: true } }),
    ]);

    return {
      users: { total: totalUsers, guests: totalGuests, admins: totalAdmins, superAdmins: totalSuperAdmins, newThisMonth: newUsersThisMonth },
      bookings: { total: totalBookings, thisMonth: bookingsThisMonth, byStatus: bookingsByStatus },
      revenue: {
        allTime: revenueAllTime._sum.amount ?? 0,
        thisMonth: revenueThisMonth._sum.amount ?? 0,
        thisYear: revenueThisYear._sum.amount ?? 0,
      },
      rooms: { total: totalRooms, available: availableRooms, occupied: totalRooms - availableRooms, byType: roomsByType },
      reviews: { total: totalReviews, averageRating: avgRating._avg.rating ?? 0 },
    };
  }

  async getPaymentsReport(opts: PageOpts & { status?: PaymentStatus; from?: string; to?: string; search?: string }) {
    const { status, from, to, search } = opts;
    const where: Prisma.PaymentWhereInput = {
      ...(status && { status }),
      ...((from || to) && {
        createdAt: {
          ...(from && { gte: new Date(from) }),
          ...(to && { lte: endOfDay(to) }),
        },
      }),
      ...(search && {
        OR: [
          { paystackRef: { contains: search, mode: 'insensitive' } },
          { booking: { user: { firstName: { contains: search, mode: 'insensitive' } } } },
          { booking: { user: { lastName: { contains: search, mode: 'insensitive' } } } },
          { booking: { user: { email: { contains: search, mode: 'insensitive' } } } },
        ],
      }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageSlice(opts),
        include: {
          booking: {
            select: {
              paymentMethod: true,
              user: { select: { firstName: true, lastName: true, email: true } },
              room: { select: { name: true, roomNumber: true } },
            },
          },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    const data = rows.map((p) => ({
      id: p.id,
      bookingId: p.bookingId,
      guestName: `${p.booking.user.firstName} ${p.booking.user.lastName}`,
      guestEmail: p.booking.user.email,
      roomName: p.booking.room.name,
      roomNumber: p.booking.room.roomNumber,
      amount: Number(p.amount),
      status: p.status,
      method: p.booking.paymentMethod,
      channel: p.channel ?? '',
      paystackRef: p.paystackRef ?? '',
      paidAt: p.paidAt ? p.paidAt.toISOString() : '',
      createdAt: p.createdAt.toISOString(),
    }));

    return { data, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
  }

  async getUsersReport(opts: PageOpts & { role?: Role; search?: string }) {
    const { role, search } = opts;
    const where: Prisma.UserWhereInput = {
      ...(role && { role }),
      ...(search && {
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageSlice(opts),
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          emailVerified: true,
          createdAt: true,
          _count: { select: { bookings: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const data = rows.map((u) => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      phone: u.phone ?? '',
      role: u.role,
      isActive: u.isActive,
      emailVerified: u.emailVerified,
      bookingsCount: u._count.bookings,
      createdAt: u.createdAt.toISOString(),
    }));

    return { data, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
  }

  async getBookingsReport(opts: PageOpts & { status?: BookingStatus; from?: string; to?: string; search?: string }) {
    const { status, from, to, search } = opts;
    const where: Prisma.BookingWhereInput = {
      ...(status && { status }),
      ...((from || to) && {
        checkIn: {
          ...(from && { gte: new Date(from) }),
          ...(to && { lte: endOfDay(to) }),
        },
      }),
      ...(search && {
        OR: [
          { id: { contains: search, mode: 'insensitive' } },
          { user: { firstName: { contains: search, mode: 'insensitive' } } },
          { user: { lastName: { contains: search, mode: 'insensitive' } } },
          { user: { email: { contains: search, mode: 'insensitive' } } },
        ],
      }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        orderBy: { checkIn: 'desc' },
        ...pageSlice(opts),
        include: {
          room: { select: { name: true, roomNumber: true } },
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      }),
      this.prisma.booking.count({ where }),
    ]);

    const data = rows.map((b) => ({
      id: b.id,
      guestName: `${b.user.firstName} ${b.user.lastName}`,
      guestEmail: b.user.email,
      roomName: b.room.name,
      roomNumber: b.room.roomNumber,
      checkIn: b.checkIn.toISOString(),
      checkOut: b.checkOut.toISOString(),
      nights: b.nights,
      guestCount: b.guestCount,
      totalAmount: Number(b.totalAmount),
      status: b.status,
      paymentMethod: b.paymentMethod,
      paymentStatus: b.paymentStatus,
      createdAt: b.createdAt.toISOString(),
    }));

    return { data, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
  }

  async getRoomsReport(opts: PageOpts & { type?: RoomType }) {
    const where: Prisma.RoomWhereInput = { ...(opts.type && { type: opts.type }) };

    const [rows, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        orderBy: { roomNumber: 'asc' },
        ...pageSlice(opts),
        include: { _count: { select: { bookings: true } } },
      }),
      this.prisma.room.count({ where }),
    ]);

    const data = rows.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber,
      name: r.name,
      type: r.type,
      pricePerNight: Number(r.pricePerNight),
      capacity: r.capacity,
      floor: r.floor,
      isAvailable: r.isAvailable,
      bookingsCount: r._count.bookings,
      amenities: r.amenities.join('; '),
      createdAt: r.createdAt.toISOString(),
    }));

    return { data, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
  }

  async getCalendarReport(opts: PageOpts & { from?: string; to?: string }) {
    const now = new Date();
    const from = opts.from ? new Date(opts.from) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = opts.to ? endOfDay(opts.to) : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const where: Prisma.BookingWhereInput = {
      status: { not: BookingStatus.CANCELLED },
      checkIn: { lt: to },
      checkOut: { gt: from },
    };

    const [rows, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        orderBy: { checkIn: 'asc' },
        ...pageSlice(opts),
        include: {
          room: { select: { name: true, roomNumber: true } },
          user: { select: { firstName: true, lastName: true } },
        },
      }),
      this.prisma.booking.count({ where }),
    ]);

    const data = rows.map((b) => ({
      id: b.id,
      roomName: b.room.name,
      roomNumber: b.room.roomNumber,
      guestName: `${b.user.firstName} ${b.user.lastName}`,
      checkIn: b.checkIn.toISOString(),
      checkOut: b.checkOut.toISOString(),
      nights: b.nights,
      status: b.status,
    }));

    return { data, total, page: opts.page, limit: opts.limit, totalPages: Math.ceil(total / opts.limit) };
  }
}
