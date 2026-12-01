import { Module } from '@nestjs/common';
import { GeocodingModule } from '@/infra/geocoding/geocoding.module';
import { UsersService } from './services/users.service';
import { UsersController } from './http/users.controller';

@Module({
  imports: [GeocodingModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
