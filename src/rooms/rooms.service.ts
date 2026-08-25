import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { RoomType } from '@prisma/client';

export class UpdateRoomDto extends CreateRoomDto {}

@Injectable()
export class RoomsService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateRoomDto) {
    const existing = await this.prisma.room.findUnique({ where: { roomNumber: dto.roomNumber } });
    if (existing) throw new ConflictException('Room number already exists');

    return this.prisma.room.create({ data: dto });
  }

  async findAll(filters: {
    type?: RoomType;
    minPrice?: number;
    maxPrice?: number;
    capacity?: number;
    checkIn?: string;
    checkOut?: string;
    page?: number;
    limit?: number;
  }) {
    const { page = 1, limit = 12, type, minPrice, maxPrice, capacity, checkIn, checkOut } = filters;
    const skip = (page - 1) * limit;

    const where: any = {
      isAvailable: true,
      ...(type && { type }),
      ...(capacity && { capacity: { gte: Number(capacity) } }),
      ...(minPrice || maxPrice) && {
        pricePerNight: {
          ...(minPrice && { gte: Number(minPrice) }),
          ...(maxPrice && { lte: Number(maxPrice) }),
        },
      },
    };

    if (checkIn && checkOut) {
      where.bookings = {
        none: {
          status: { notIn: ['CANCELLED', 'CHECKED_OUT'] },
          AND: [
            { checkIn: { lt: new Date(checkOut) } },
            { checkOut: { gt: new Date(checkIn) } },
          ],
        },
      };
    }

    const [rooms, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        skip,
        take: limit,
        orderBy: { pricePerNight: 'asc' },
        include: {
          _count: { select: { bookings: true } },
        },
      }),
      this.prisma.room.count({ where }),
    ]);

    return { data: rooms, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findAllAdmin(page = 1, limit = 20, type?: RoomType) {
    const skip = (page - 1) * limit;
    const where = type ? { type } : {};
    const [rooms, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        skip,
        take: limit,
        orderBy: { roomNumber: 'asc' },
      }),
      this.prisma.room.count({ where }),
    ]);
    return { data: rooms, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findOne(id: string) {
    const room = await this.prisma.room.findUnique({
      where: { id },
      include: {
        bookings: {
          where: { status: { notIn: ['CANCELLED', 'CHECKED_OUT'] } },
          select: { checkIn: true, checkOut: true, status: true },
        },
      },
    });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  async update(id: string, dto: Partial<CreateRoomDto>) {
    await this.findOne(id);
    return this.prisma.room.update({ where: { id }, data: dto });
  }

  async toggleAvailability(id: string) {
    const room = await this.findOne(id);
    return this.prisma.room.update({
      where: { id },
      data: { isAvailable: !room.isAvailable },
    });
  }

  async delete(id: string) {
    await this.findOne(id);
    return this.prisma.room.delete({ where: { id } });
  }

  async getStats() {
    const [total, available, byType] = await Promise.all([
      this.prisma.room.count(),
      this.prisma.room.count({ where: { isAvailable: true } }),
      this.prisma.room.groupBy({ by: ['type'], _count: true }),
    ]);
    return { total, available, occupied: total - available, byType };
  }
}
