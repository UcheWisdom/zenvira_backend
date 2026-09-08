import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { BookingStatus, PaymentStatus, Role, RoomType } from '@prisma/client';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { csvFilename, toCsv } from '../common/utils/csv.util';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class ReportsController {
  constructor(private reports: ReportsService) {}

  @Get('overview')
  getOverview() {
    return this.reports.getOverview();
  }

  @Get('payments')
  async getPayments(
    @Res({ passthrough: true }) res: Response,
    @Query('format') format: 'json' | 'csv' = 'json',
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('status') status?: PaymentStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
  ) {
    const csv = format === 'csv';
    const { data, ...rest } = await this.reports.getPaymentsReport({ page, limit, csv, status, from, to, search });

    if (!csv) return { data, ...rest };

    this.setCsvHeaders(res, 'payments');
    return toCsv(data, [
      { key: 'id', label: 'Payment ID' },
      { key: 'bookingId', label: 'Booking ID' },
      { key: 'guestName', label: 'Guest Name' },
      { key: 'guestEmail', label: 'Guest Email' },
      { key: 'roomName', label: 'Room' },
      { key: 'roomNumber', label: 'Room Number' },
      { key: 'amount', label: 'Amount' },
      { key: 'status', label: 'Status' },
      { key: 'method', label: 'Payment Method' },
      { key: 'channel', label: 'Channel' },
      { key: 'paystackRef', label: 'Reference' },
      { key: 'paidAt', label: 'Paid At' },
      { key: 'createdAt', label: 'Created At' },
    ]);
  }

  @Get('users')
  async getUsers(
    @Res({ passthrough: true }) res: Response,
    @Query('format') format: 'json' | 'csv' = 'json',
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('role') role?: Role,
    @Query('search') search?: string,
  ) {
    const csv = format === 'csv';
    const { data, ...rest } = await this.reports.getUsersReport({ page, limit, csv, role, search });

    if (!csv) return { data, ...rest };

    this.setCsvHeaders(res, 'users');
    return toCsv(data, [
      { key: 'id', label: 'User ID' },
      { key: 'firstName', label: 'First Name' },
      { key: 'lastName', label: 'Last Name' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Phone' },
      { key: 'role', label: 'Role' },
      { key: 'isActive', label: 'Active' },
      { key: 'emailVerified', label: 'Email Verified' },
      { key: 'bookingsCount', label: 'Total Bookings' },
      { key: 'createdAt', label: 'Joined' },
    ]);
  }

  @Get('bookings')
  async getBookings(
    @Res({ passthrough: true }) res: Response,
    @Query('format') format: 'json' | 'csv' = 'json',
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('status') status?: BookingStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
  ) {
    const csv = format === 'csv';
    const { data, ...rest } = await this.reports.getBookingsReport({ page, limit, csv, status, from, to, search });

    if (!csv) return { data, ...rest };

    this.setCsvHeaders(res, 'bookings');
    return toCsv(data, [
      { key: 'id', label: 'Booking ID' },
      { key: 'guestName', label: 'Guest Name' },
      { key: 'guestEmail', label: 'Guest Email' },
      { key: 'roomName', label: 'Room' },
      { key: 'roomNumber', label: 'Room Number' },
      { key: 'checkIn', label: 'Check In' },
      { key: 'checkOut', label: 'Check Out' },
      { key: 'nights', label: 'Nights' },
      { key: 'guestCount', label: 'Guests' },
      { key: 'totalAmount', label: 'Total Amount' },
      { key: 'status', label: 'Status' },
      { key: 'paymentMethod', label: 'Payment Method' },
      { key: 'paymentStatus', label: 'Payment Status' },
      { key: 'createdAt', label: 'Created At' },
    ]);
  }

  @Get('rooms')
  async getRooms(
    @Res({ passthrough: true }) res: Response,
    @Query('format') format: 'json' | 'csv' = 'json',
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('type') type?: RoomType,
  ) {
    const csv = format === 'csv';
    const { data, ...rest } = await this.reports.getRoomsReport({ page, limit, csv, type });

    if (!csv) return { data, ...rest };

    this.setCsvHeaders(res, 'rooms');
    return toCsv(data, [
      { key: 'id', label: 'Room ID' },
      { key: 'roomNumber', label: 'Room Number' },
      { key: 'name', label: 'Name' },
      { key: 'type', label: 'Type' },
      { key: 'pricePerNight', label: 'Price / Night' },
      { key: 'capacity', label: 'Capacity' },
      { key: 'floor', label: 'Floor' },
      { key: 'isAvailable', label: 'Available' },
      { key: 'bookingsCount', label: 'Total Bookings' },
      { key: 'amenities', label: 'Amenities' },
      { key: 'createdAt', label: 'Created At' },
    ]);
  }

  @Get('calendar')
  async getCalendar(
    @Res({ passthrough: true }) res: Response,
    @Query('format') format: 'json' | 'csv' = 'json',
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const csv = format === 'csv';
    const { data, ...rest } = await this.reports.getCalendarReport({ page, limit, csv, from, to });

    if (!csv) return { data, ...rest };

    this.setCsvHeaders(res, 'calendar');
    return toCsv(data, [
      { key: 'id', label: 'Booking ID' },
      { key: 'roomName', label: 'Room' },
      { key: 'roomNumber', label: 'Room Number' },
      { key: 'guestName', label: 'Guest Name' },
      { key: 'checkIn', label: 'Check In' },
      { key: 'checkOut', label: 'Check Out' },
      { key: 'nights', label: 'Nights' },
      { key: 'status', label: 'Status' },
    ]);
  }

  private setCsvHeaders(res: Response, reportName: string) {
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFilename(reportName)}"`,
    });
  }
}
