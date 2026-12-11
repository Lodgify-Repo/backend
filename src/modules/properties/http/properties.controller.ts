import {BadRequestException,Controller,Post,Get,Body,UseGuards,Request,Param,Patch,Delete,UploadedFile,UploadedFiles,UseInterceptors,} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiBody, ApiConsumes } from '@nestjs/swagger';
import { PropertiesService } from '../services/properties.service';
import { MediaService, type UploadedPropertyDocument, type UploadedPropertyDocumentResult, type UploadedPropertyImage } from '@/infra/media/media.service';
import {PROPERTY_DOCUMENT_ALLOWED_MIME_TYPES,PROPERTY_DOCUMENT_MAX_BYTES,PROPERTY_IMAGE_ALLOWED_MIME_TYPES,PROPERTY_IMAGE_MAX_BYTES,PROPERTY_IMAGE_MAX_COUNT,} from '@/infra/media/media.constants';
import {CreatePropertyDto,UpdatePropertyDto,AuthorizeAgentDto,RespondAuthorizationDto,} from '../dto/property.dto';
import { AssignPropertyStaffDto } from '../dto/assignment.dto';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { CapabilityGuard } from '@/common/guards/capability.guard';
import { RequireCapability } from '@/common/decorators/capability.decorator';

interface AuthenticatedRequest {
  readonly user: { readonly id: string };
}

const PROPERTY_IMAGE_UPLOAD_OPTIONS: MulterOptions = {
  storage: undefined,
  limits: {
    fileSize: PROPERTY_IMAGE_MAX_BYTES,
    files: PROPERTY_IMAGE_MAX_COUNT,
  },
  fileFilter: (_request, file, callback) => {
    if (!PROPERTY_IMAGE_ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(
        new BadRequestException('Property images must be PNG, JPEG, or WebP files.'),
        false,
      );
      return;
    }

    callback(null, true);
  },
};

const PROPERTY_DOCUMENT_UPLOAD_OPTIONS: MulterOptions = {
  storage: undefined,
  limits: {
    fileSize: PROPERTY_DOCUMENT_MAX_BYTES,
    files: 1,
  },
  fileFilter: (_request, file, callback) => {
    if (!PROPERTY_DOCUMENT_ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(
        new BadRequestException('Property documents must be PDF, JPEG, or PNG files.'),
        false,
      );
      return;
    }

    callback(null, true);
  },
};

@ApiTags('Properties')
@ApiBearerAuth('access-token')
@Controller('properties')
@UseGuards(JwtAuthGuard, CapabilityGuard)
export class PropertiesController {
  constructor(
    private readonly propertiesService: PropertiesService,
    private readonly mediaService: MediaService,
  ) {}

  @Post('images')
  @RequireCapability('OWNER')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['images'],
      properties: {
        images: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @UseInterceptors(FilesInterceptor('images', PROPERTY_IMAGE_MAX_COUNT, PROPERTY_IMAGE_UPLOAD_OPTIONS))
  async uploadPropertyImages(
    @Request() _request: AuthenticatedRequest,
    @UploadedFiles() files: readonly UploadedPropertyImage[],
  ): Promise<{ images: string[] }> {
    const images = await this.mediaService.uploadPropertyImages(files);
    return { images };
  }

  @Post('documents')
  @RequireCapability('OWNER')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['document'],
      properties: {
        document: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(FileInterceptor('document', PROPERTY_DOCUMENT_UPLOAD_OPTIONS))
  async uploadPropertyDocument(
    @Request() _request: AuthenticatedRequest,
    @UploadedFile() file: UploadedPropertyDocument,
  ): Promise<UploadedPropertyDocumentResult> {
    return this.mediaService.uploadPropertyDocument(file);
  }

  @Post()
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Create a new property (Hotel, Shortlet, Rental, or Sale)' })
  async createProperty(@Request() req: any, @Body() dto: CreatePropertyDto) {
    return this.propertiesService.createProperty(req.user.id, dto);
  }

  @Get('portfolio')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Get unified property portfolio for owner' })
  async getPortfolio(@Request() req: any) {
    return this.propertiesService.getOwnerPortfolio(req.user.id);
  }

  @Get('assigned')
  @ApiOperation({ summary: 'Get properties assigned to current user (branch manager or agent)' })
  async getMyAssignedProperties(@Request() req: any) {
    return this.propertiesService.getStaffAssignments(req.user.id);
  }

  @Get('agent/assignments')
  @RequireCapability('AGENT')
  @ApiOperation({ summary: 'Get properties assigned to this agent' })
  async getAgentAssignments(@Request() req: any) {
    return this.propertiesService.getAgentAssignments(req.user.id);
  }

  @Get('agent/referral-leads')
  @RequireCapability('AGENT')
  @ApiOperation({ summary: 'Get referral lead counts per property for this agent' })
  async getAgentReferralLeads(@Request() req: any) {
    return this.propertiesService.getAgentReferralLeads(req.user.id);
  }

  @Patch('agent/authorizations/:authId/respond')
  @RequireCapability('AGENT')
  @ApiOperation({ summary: 'Accept or reject a request for authorization' })
  async respondToAuthorization(
    @Request() req: any,
    @Param('authId') authId: string,
    @Body() dto: RespondAuthorizationDto,
  ) {
    return this.propertiesService.respondToAuthorization(req.user.id, authId, dto);
  }

  @Post(':id/assignments')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Assign a branch manager or agent to a property' })
  async assignStaff(
    @Request() req: any,
    @Param('id') propertyId: string,
    @Body() dto: AssignPropertyStaffDto,
  ) {
    return this.propertiesService.assignStaff(req.user.id, propertyId, dto);
  }

  @Get(':id/assignments')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'List assigned managers and agents for a property' })
  async getPropertyAssignments(
    @Request() req: any,
    @Param('id') propertyId: string,
  ) {
    return this.propertiesService.getPropertyAssignments(req.user.id, propertyId);
  }

  @Delete(':id/assignments/:assignmentId')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Remove a manager or agent assignment from a property' })
  async unassignStaff(
    @Request() req: any,
    @Param('id') propertyId: string,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.propertiesService.unassignStaff(req.user.id, propertyId, assignmentId);
  }

  @Post(':id/authorize-agent')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Authorize an external agent to manage a property' })
  async authorizeAgent(
    @Request() req: any,
    @Param('id') propertyId: string,
    @Body() dto: AuthorizeAgentDto,
  ) {
    return this.propertiesService.authorizeAgent(req.user.id, propertyId, dto);
  }

  @Patch('authorizations/:authId/revoke')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Revoke an agent authorization' })
  async revokeAuthorization(@Request() req: any, @Param('authId') authId: string) {
    return this.propertiesService.revokeAuthorization(req.user.id, authId);
  }

  @Patch(':id')
  @RequireCapability('OWNER')
  @ApiOperation({ summary: 'Update a property and its details-page content' })
  async updateProperty(
    @Request() req: any,
    @Param('id') propertyId: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.propertiesService.updateProperty(req.user.id, propertyId, dto);
  }
}
