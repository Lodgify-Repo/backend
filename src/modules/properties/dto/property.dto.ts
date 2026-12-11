import {IsArray,IsBoolean,IsEmail,IsEnum,IsLatitude,IsLongitude,IsNumber,IsObject,IsOptional,IsString,Max,MaxLength,Min,MinLength,} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {CommissionType,Prisma,PropertyCategory,PropertyStatus,} from '@prisma/client';

export class CreatePropertyDto {
  @ApiProperty({ description: 'Title of the property' })
  @IsString()
  @MaxLength(160)
  title: string;

  @ApiProperty({ description: 'Category', enum: PropertyCategory })
  @IsEnum(PropertyCategory)
  category: PropertyCategory;

  @ApiPropertyOptional({ description: 'Listing status', enum: PropertyStatus })
  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: PropertyStatus;

  @ApiProperty({ description: 'Base price or rent/nightly rate', default: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price: number;

  @ApiPropertyOptional({ description: 'Currency code', example: 'NGN' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string;

  @ApiPropertyOptional({ description: 'Property type', example: 'Serviced apartment' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  type?: string;

  @ApiPropertyOptional({ description: 'Rating', example: 4.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({ description: 'Number of bedrooms', example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  bedrooms?: number;

  @ApiPropertyOptional({ description: 'Number of bathrooms', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  bathrooms?: number;

  @ApiPropertyOptional({ description: 'Minimum nightly stay', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  minNights?: number;

  @ApiPropertyOptional({ description: 'Maximum nightly stay', example: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  maxNights?: number;

  @ApiPropertyOptional({ description: 'Long-form property description shown on the details page' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Gallery image URLs for the details page', type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @ApiPropertyOptional({
    description: 'Amenity labels shown as facilities on the details page',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  amenities?: string[];

  @ApiPropertyOptional({ description: 'Street address', example: '12 Admiralty Way' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  address?: string;

  @ApiPropertyOptional({ description: 'City', example: 'Lagos' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional({ description: 'State or region', example: 'Lagos' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  state?: string;

  @ApiPropertyOptional({ description: 'Country', example: 'Nigeria' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @ApiPropertyOptional({
    description: 'Display label for the property location',
    example: 'Victoria Island, Lagos, Nigeria',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  formattedAddress?: string;

  @ApiPropertyOptional({ description: 'Latitude (auto-geocoded if omitted)', example: 6.4281 })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ApiPropertyOptional({ description: 'Longitude (auto-geocoded if omitted)', example: 3.4219 })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;

  @ApiPropertyOptional({ description: 'Category specific metadata' })
  @IsOptional()
  @IsObject()
  metadata?: Prisma.InputJsonObject;
}

export class UpdatePropertyDto extends PartialType(CreatePropertyDto) {}

export class AuthorizeAgentDto {
  @ApiPropertyOptional({ description: 'Agent Email (required if agentId is not provided)' })
  @IsOptional()
  @IsEmail()
  agentEmail?: string;

  @ApiPropertyOptional({ description: 'Agent ID (required if agentEmail is not provided)' })
  @IsOptional()
  @IsString()
  agentId?: string;

  @ApiProperty({ description: 'Commission type', enum: CommissionType })
  @IsEnum(CommissionType)
  commissionType: CommissionType;

  @ApiProperty({ description: 'Commission value (percent or fixed amount)' })
  @IsNumber()
  @Min(0)
  commissionValue: number;

  @ApiPropertyOptional({ description: 'List of permissions', type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissions?: string[];
}

export class RespondAuthorizationDto {
  @ApiProperty({ description: 'Accept or reject the authorization', enum: Boolean })
  @IsBoolean()
  accept: boolean;
}

export class RecordReferralLeadDto {
  @ApiProperty({ description: 'Agent id embedded in the referral link', example: 'uuid-agent' })
  @IsString()
  @MaxLength(64)
  ref: string;

  @ApiProperty({
    description: 'Anonymous visitor key used to deduplicate leads per day',
    example: 'uuid-visitor',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  visitorKey: string;
}
