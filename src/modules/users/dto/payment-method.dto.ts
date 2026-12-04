import { Type } from 'class-transformer';
import { IsInt, IsString, Length, Matches, Max, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreatePaymentMethodDto {
  @ApiProperty({ description: 'Name on the card', example: 'Ada Okafor' })
  @IsString()
  @Length(2, 100)
  holderName: string;

  @ApiProperty({ description: 'Full card number', example: '4242424242424242' })
  @Matches(/^\d{13,19}$/, { message: 'Enter a valid card number.' })
  cardNumber: string;

  @ApiProperty({ description: 'Expiry month', example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  expiryMonth: number;

  @ApiProperty({ description: 'Expiry year', example: 2030 })
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  expiryYear: number;

  @ApiProperty({ description: 'Card security code', example: '123' })
  @Matches(/^\d{3,4}$/, { message: 'Enter a valid security code.' })
  cvv: string;
}
