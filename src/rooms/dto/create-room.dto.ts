import { IsString, IsEnum, IsNumber, IsArray, IsOptional, IsBoolean, Min } from 'class-validator';
import { RoomType } from '@prisma/client';
import { Type } from 'class-transformer';

export class CreateRoomDto {
  @IsString()
  roomNumber: string;

  @IsString()
  name: string;

  @IsEnum(RoomType)
  type: RoomType;

  @IsString()
  description: string;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  pricePerNight: number;

  @IsNumber()
  @Min(1)
  @Type(() => Number)
  capacity: number;

  @IsNumber()
  @Type(() => Number)
  floor: number;

  @IsArray()
  @IsString({ each: true })
  images: string[];

  @IsArray()
  @IsString({ each: true })
  amenities: string[];

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;
}
