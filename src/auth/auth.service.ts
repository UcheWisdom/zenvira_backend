import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import * as bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { OtpType, Role } from '@prisma/client';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private config: ConfigService,
    private mail: MailService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) throw new ConflictException('Email already registered');

    const hash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        password: hash,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone,
      },
    });

    await this.sendOtp(user.id, user.email, user.firstName, OtpType.EMAIL_VERIFICATION);

    return {
      message: 'Registration successful. Check your email for the verification code.',
      userId: user.id,
      dummyOtpMode: this.mail.isUsingDummyOtp,
      ...(this.mail.isUsingDummyOtp && { devOtpCode: this.mail.getDummyCode() }),
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) throw new BadRequestException('User not found');

    const effectiveCode = this.mail.isUsingDummyOtp
      ? this.mail.getDummyCode()
      : dto.code;

    const otp = await this.prisma.otpCode.findFirst({
      where: {
        userId: user.id,
        type: OtpType.EMAIL_VERIFICATION,
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otp) throw new BadRequestException('OTP expired or not found. Request a new one.');

    const valid = this.mail.isUsingDummyOtp
      ? dto.code === effectiveCode
      : otp.code === dto.code;

    if (!valid) throw new BadRequestException('Invalid OTP code');

    await this.prisma.$transaction([
      this.prisma.otpCode.update({ where: { id: otp.id }, data: { used: true } }),
      this.prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } }),
    ]);

    await this.mail.sendWelcome(user.email, user.firstName);

    const tokens = await this.generateTokens(user.id, user.email, user.role);
    return { message: 'Email verified successfully', ...tokens, user: this.sanitizeUser(user) };
  }

  async resendOtp(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('User not found');
    if (user.emailVerified) throw new BadRequestException('Email already verified');

    await this.sendOtp(user.id, user.email, user.firstName, OtpType.EMAIL_VERIFICATION);
    return {
      message: 'OTP resent',
      dummyOtpMode: this.mail.isUsingDummyOtp,
      ...(this.mail.isUsingDummyOtp && { devOtpCode: this.mail.getDummyCode() }),
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    if (!user.emailVerified) {
      throw new ForbiddenException('Please verify your email before logging in');
    }

    if (!user.isActive) {
      throw new ForbiddenException('Your account has been deactivated. Contact a super admin.');
    }

    const tokens = await this.generateTokens(user.id, user.email, user.role);
    return { ...tokens, user: this.sanitizeUser(user) };
  }

  async refreshTokens(refreshToken: string) {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { token: refreshToken },
      include: { user: true },
    });

    if (!stored || stored.expiresAt < new Date()) {
      if (stored) await this.prisma.refreshToken.delete({ where: { id: stored.id } });
      throw new UnauthorizedException('Refresh token invalid or expired');
    }

    if (!stored.user.isActive) {
      await this.prisma.refreshToken.delete({ where: { id: stored.id } });
      throw new UnauthorizedException('Account has been deactivated');
    }

    await this.prisma.refreshToken.delete({ where: { id: stored.id } });
    const tokens = await this.generateTokens(stored.user.id, stored.user.email, stored.user.role);
    return tokens;
  }

  async logout(userId: string, refreshToken?: string) {
    if (refreshToken) {
      await this.prisma.refreshToken.deleteMany({
        where: { userId, token: refreshToken },
      });
    }
    return { message: 'Logged out successfully' };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) return { message: 'If this email exists, a reset code was sent' };

    await this.sendOtp(user.id, user.email, user.firstName, OtpType.PASSWORD_RESET);
    return {
      message: 'If this email exists, a reset code was sent',
      dummyOtpMode: this.mail.isUsingDummyOtp,
      ...(this.mail.isUsingDummyOtp && { devOtpCode: this.mail.getDummyCode() }),
    };
  }

  async resetPassword(email: string, code: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('User not found');

    const otp = await this.prisma.otpCode.findFirst({
      where: {
        userId: user.id,
        type: OtpType.PASSWORD_RESET,
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    const effectiveCode = this.mail.isUsingDummyOtp ? this.mail.getDummyCode() : code;
    if (!otp || (this.mail.isUsingDummyOtp ? code !== effectiveCode : otp.code !== code)) {
      throw new BadRequestException('Invalid or expired reset code');
    }

    const hash = await bcrypt.hash(newPassword, 12);
    await this.prisma.$transaction([
      this.prisma.otpCode.update({ where: { id: otp.id }, data: { used: true } }),
      this.prisma.user.update({ where: { id: user.id }, data: { password: hash } }),
      this.prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
    ]);

    return { message: 'Password reset successful' };
  }

  private async sendOtp(userId: string, email: string, name: string, type: OtpType) {
    const code = this.mail.isUsingDummyOtp
      ? this.mail.getDummyCode()
      : Math.floor(100000 + Math.random() * 900000).toString();

    await this.prisma.otpCode.create({
      data: {
        userId,
        code,
        type,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    await this.mail.sendOtp({ to: email, name, code, type });
  }

  private async generateTokens(userId: string, email: string, role: Role) {
    const accessToken = this.jwt.sign(
      { sub: userId, email, role },
      { secret: this.config.get('JWT_SECRET'), expiresIn: '15m' },
    );

    const refreshToken = uuidv4();
    await this.prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    return { accessToken, refreshToken };
  }

  private sanitizeUser(user: any) {
    const { password, ...rest } = user;
    return rest;
  }
}
