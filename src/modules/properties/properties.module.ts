import { Module } from '@nestjs/common';
import { GeocodingModule } from '@/infra/geocoding/geocoding.module';
import { MediaModule } from '@/infra/media/media.module';
import { PropertiesService } from './services/properties.service';
import { PropertiesController } from './http/properties.controller';
import { PublicPropertiesController } from './http/public-properties.controller';

@Module({
  imports: [GeocodingModule, MediaModule],
  controllers: [PropertiesController, PublicPropertiesController],
  providers: [PropertiesService],
  exports: [PropertiesService],
})
export class PropertiesModule {}
