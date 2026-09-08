import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { Role } from '@prisma/client';

export class UpdateAdminDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @Matches(/^\+?[0-9]{7,15}$/)
  phone?: string;

  @IsOptional()
  @IsIn([Role.ADMIN, Role.SUPER_ADMIN], { message: 'role must be ADMIN or SUPER_ADMIN' })
  role?: Role;
}
