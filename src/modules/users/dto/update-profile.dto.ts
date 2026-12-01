import { Equals, IsLatitude, IsLongitude, IsOptional, IsPhoneNumber, IsString, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateProfileDto {
  @ApiPropertyOptional({ description: 'Phone number (E.164 format)', example: '+2348012345678' })
  @IsOptional()
  @IsPhoneNumber()
  phone?: string | null;

  @ApiPropertyOptional({
    description: 'Set to null to remove the current avatar',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @Equals(null)
  avatarUrl?: string | null;

  @ApiPropertyOptional({ description: 'Street address', example: '12 Admiralty Way' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  address?: string;

  @ApiPropertyOptional({ description: 'City', example: 'Ikeja' })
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
    description: 'Display label for the location',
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
  latitude?: number;

  @ApiPropertyOptional({ description: 'Longitude (auto-geocoded if omitted)', example: 3.4219 })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number;
}
