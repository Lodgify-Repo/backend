import { Controller, Get, Param, Post, Body, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PropertiesService } from '../services/properties.service';
import { SearchPropertiesDto } from '../dto/search-properties.dto';
import { RecordReferralLeadDto } from '../dto/property.dto';

@ApiTags('Properties')
@Controller('properties')
export class PublicPropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Get()
  @ApiOperation({ summary: 'Search published properties (public)' })
  async search(@Query() query: SearchPropertiesDto) {
    return this.propertiesService.searchProperties(query);
  }

  @Get(':id/map')
  @ApiOperation({ summary: 'Get a property location map image (public)' })
  async getMap(@Param('id') id: string, @Res() response: Response): Promise<void> {
    const image = await this.propertiesService.getPropertyMapImage(id);
    response.type('image/png').send(image);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get property details (public)' })
  async findOne(@Param('id') id: string) {
    return this.propertiesService.getPropertyDetails(id);
  }

  @Post(':id/referral-lead')
  @ApiOperation({ summary: 'Record a visit from an agent referral link (public)' })
  async recordReferralLead(@Param('id') id: string, @Body() dto: RecordReferralLeadDto) {
    return this.propertiesService.recordReferralLead(id, dto);
  }
}
