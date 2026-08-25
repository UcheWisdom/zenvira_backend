import {
  Controller,
  Post,
  Param,
  UseGuards,
  Req,
  Headers,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import type { RawBodyRequest } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '@prisma/client';

@Controller('payments')
export class PaymentsController {
  constructor(private payments: PaymentsService) {}

  @Post('initialize/:bookingId')
  @UseGuards(JwtAuthGuard)
  initializePayment(@Param('bookingId') bookingId: string, @CurrentUser() user: any) {
    return this.payments.initializePayment(bookingId, user.id);
  }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature: string,
  ) {
    return this.payments.handleWebhook(req.rawBody!, signature);
  }

  @Post('confirm-on-site/:bookingId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  confirmOnSite(@Param('bookingId') bookingId: string) {
    return this.payments.confirmOnSitePayment(bookingId);
  }
}
