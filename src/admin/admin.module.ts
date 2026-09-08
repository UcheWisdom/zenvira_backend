import { Module } from '@nestjs/common';
import { AdministratorsController } from './administrators.controller';
import { AdministratorsService } from './administrators.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [MailModule],
  controllers: [AdministratorsController, ReportsController],
  providers: [AdministratorsService, ReportsService],
})
export class AdminModule {}
