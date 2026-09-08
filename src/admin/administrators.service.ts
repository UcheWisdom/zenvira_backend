import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { CreateAdminDto } from './dto/create-admin.dto';
import { UpdateAdminDto } from './dto/update-admin.dto';

const ADMIN_ROLES: Role[] = [Role.ADMIN, Role.SUPER_ADMIN];

const ADMIN_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  avatar: true,
  role: true,
  isActive: true,
  emailVerified: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AdministratorsService {
  constructor(
    private prisma: PrismaService,
    private mail: MailService,
  ) {}

  async findAll(page = 1, limit = 20, search?: string) {
    const skip = (page - 1) * limit;
    const where: Prisma.UserWhereInput = {
      role: { in: ADMIN_ROLES },
      ...(search && {
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        select: ADMIN_SELECT,
        orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.user.count({ where }),
    ]);

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  private async findAdminOrThrow(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: ADMIN_SELECT });
    if (!user || !ADMIN_ROLES.includes(user.role)) {
      throw new NotFoundException('Administrator not found');
    }
    return user;
  }

  async findOne(id: string) {
    return this.findAdminOrThrow(id);
  }

  async create(dto: CreateAdminDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) throw new ConflictException('Email already registered');

    const hash = await bcrypt.hash(dto.password, 12);
    const admin = await this.prisma.user.create({
      data: {
        email: dto.email,
        password: hash,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        role: dto.role ?? Role.ADMIN,
        emailVerified: true,
        isActive: true,
      },
      select: ADMIN_SELECT,
    });

    await this.mail.sendGeneric({
      to: admin.email,
      name: admin.firstName,
      subject: 'You have been added as a Zenvira administrator',
      body: `You now have ${admin.role === Role.SUPER_ADMIN ? 'super admin' : 'admin'} access to the Zenvira dashboard. Sign in with the email and password provided by your super admin.`,
    });

    return admin;
  }

  async update(id: string, dto: UpdateAdminDto, actingUserId: string) {
    const target = await this.findAdminOrThrow(id);

    if (dto.role && dto.role !== target.role && target.role === Role.SUPER_ADMIN) {
      if (id === actingUserId) {
        throw new ForbiddenException('You cannot change your own role');
      }
      await this.ensureAnotherActiveSuperAdminExists(id);
    }

    return this.prisma.user.update({
      where: { id },
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
        role: dto.role,
      },
      select: ADMIN_SELECT,
    });
  }

  async setActive(id: string, isActive: boolean, actingUserId: string) {
    if (id === actingUserId) {
      throw new ForbiddenException('You cannot change your own account status');
    }

    const target = await this.findAdminOrThrow(id);

    if (!isActive && target.role === Role.SUPER_ADMIN) {
      await this.ensureAnotherActiveSuperAdminExists(id);
    }

    const updated = await this.prisma.user.update({
      where: { id },
      data: { isActive },
      select: ADMIN_SELECT,
    });

    if (!isActive) {
      await this.prisma.refreshToken.deleteMany({ where: { userId: id } });
    }

    return updated;
  }

  async remove(id: string, actingUserId: string) {
    if (id === actingUserId) {
      throw new ForbiddenException('You cannot delete your own account');
    }

    const target = await this.findAdminOrThrow(id);

    if (target.role === Role.SUPER_ADMIN) {
      await this.ensureAnotherActiveSuperAdminExists(id);
    }

    try {
      await this.prisma.user.delete({ where: { id } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException(
          'This administrator has related records (bookings or reviews) and cannot be deleted. Deactivate the account instead.',
        );
      }
      throw err;
    }

    return { message: 'Administrator deleted' };
  }

  private async ensureAnotherActiveSuperAdminExists(excludeId: string) {
    const count = await this.prisma.user.count({
      where: { role: Role.SUPER_ADMIN, isActive: true, id: { not: excludeId } },
    });
    if (count === 0) {
      throw new BadRequestException('At least one active super admin must remain');
    }
  }
}
