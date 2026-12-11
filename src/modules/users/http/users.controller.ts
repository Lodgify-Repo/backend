import {ApiTags,ApiOperation,ApiBearerAuth,ApiBody,ApiConsumes,} from '@nestjs/swagger';
import {BadRequestException,Controller,Get,Body,UseGuards,Request,Patch,Delete,Post,Param,Query,UploadedFile,UseInterceptors,Res,} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import {UsersService,type UploadedAvatarFile,} from '../services/users.service';
import {AVATAR_ALLOWED_MIME_TYPES,AVATAR_MAX_BYTES,} from '../avatar.constants';
import { UpdateProfileDto } from '../dto/update-profile.dto';
import { CreatePaymentMethodDto } from '../dto/payment-method.dto';
import { InviteSubAccountDto, AcceptSubAccountDto } from '../dto/sub-account.dto';
import { CompleteOnboardingDto, ActivateOwnerProfileDto, ActivateAgentProfileDto, UpdateAgentProfileDetailsDto } from '../dto/onboarding.dto';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { CapabilityGuard } from '@/common/guards/capability.guard';
import { RequireCapability } from '@/common/decorators/capability.decorator';
import type { LocationAutocompleteResult } from '@/infra/geocoding/geocoding.service';

interface AuthenticatedRequest {
  readonly user: { readonly id: string };
}

const AVATAR_UPLOAD_OPTIONS: MulterOptions = {
  limits: { fileSize: AVATAR_MAX_BYTES },
  fileFilter: (_request, file, callback) => {
    if (!AVATAR_ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(
        new BadRequestException('Avatar must be a PNG, JPEG, or WebP image.'),
        false,
      );
      return;
    }

    callback(null, true);
  },
};

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('capabilities')
  @ApiOperation({ summary: 'Get current user active capabilities and personas' })
  async getCapabilities(@Request() req: any) {
    return this.usersService.getUserCapabilities(req.user.id);
  }

  @Post('onboarding')
  @ApiOperation({ summary: 'Complete initial user onboarding' })
  async completeOnboarding(@Request() req: any, @Body() dto: CompleteOnboardingDto) {
    return this.usersService.completeOnboarding(req.user.id, dto);
  }

  @Post('personas/owner')
  @ApiOperation({ summary: 'Activate property owner profile' })
  async activateOwnerProfile(@Request() req: any, @Body() dto: ActivateOwnerProfileDto) {
    return this.usersService.activateOwnerProfile(req.user.id, dto);
  }

  @Post('personas/agent')
  @ApiOperation({ summary: 'Activate property agent profile' })
  async activateAgentProfile(@Request() req: any, @Body() dto: ActivateAgentProfileDto) {
    return this.usersService.activateAgentProfile(req.user.id, dto);
  }

  @Get('location/autocomplete')
  @ApiOperation({ summary: 'Autocomplete a location using LocationIQ' })
  async autocompleteLocation(
    @Query('q') query = '',
  ): Promise<readonly LocationAutocompleteResult[]> {
    return this.usersService.autocompleteLocation(query);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get profile' })
  async getProfile(@Request() req: any) {
    return this.usersService.getProfile(req.user.id);
  }

  @Get('me/location/map')
  @ApiOperation({ summary: 'Get the current user location map image' })
  async getLocationMap(
    @Request() req: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const image = await this.usersService.getLocationMap(req.user.id);
    response.type('image/png').send(image);
  }

  @Get('me/payment-methods')
  @ApiOperation({ summary: 'List current user payment methods' })
  async listPaymentMethods(@Request() req: AuthenticatedRequest) {
    return this.usersService.listPaymentMethods(req.user.id);
  }

  @Post('me/payment-methods')
  @ApiOperation({ summary: 'Add a payment method' })
  async addPaymentMethod(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreatePaymentMethodDto,
  ) {
    return this.usersService.addPaymentMethod(req.user.id, dto);
  }

  @Delete('me/payment-methods/:id')
  @ApiOperation({ summary: 'Remove a payment method' })
  async removePaymentMethod(
    @Request() req: AuthenticatedRequest,
    @Param('id') paymentMethodId: string,
  ) {
    return this.usersService.removePaymentMethod(req.user.id, paymentMethodId);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update profile' })
  async updateProfile(@Request() req: any, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(req.user.id, dto);
  }

  @Patch('me/agent-profile')
  @ApiOperation({ summary: 'Update agent directory details (specialties and areas served)' })
  async updateAgentProfileDetails(
    @Request() req: any,
    @Body() dto: UpdateAgentProfileDetailsDto,
  ) {
    return this.usersService.updateAgentProfileDetails(req.user.id, dto);
  }

  @Post('me/avatar')
  @ApiOperation({ summary: 'Upload profile avatar' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['avatar'],
      properties: {
        avatar: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(FileInterceptor('avatar', AVATAR_UPLOAD_OPTIONS))
  async uploadAvatar(
    @Request() req: any,
    @UploadedFile() file?: UploadedAvatarFile,
  ) {
    if (!file) {
      throw new BadRequestException('Avatar image is required.');
    }

    return this.usersService.uploadAvatar(req.user.id, file);
  }

  @Delete('me')
  @ApiOperation({ summary: 'Delete account' })
  async deleteAccount(@Request() req: any) {
    return this.usersService.deleteAccount(req.user.id);
  }

  @UseGuards(CapabilityGuard)
  @RequireCapability('OWNER')
  @Post('sub-accounts/invite')
  @ApiOperation({ summary: 'Invite sub-account (e.g., manager or agent)' })
  async inviteSubAccount(@Request() req: any, @Body() dto: InviteSubAccountDto) {
    return this.usersService.inviteSubAccount(req.user.id, dto);
  }

  @UseGuards(CapabilityGuard)
  @RequireCapability('OWNER')
  @Get('sub-accounts')
  @ApiOperation({ summary: 'List owner sub-accounts' })
  async getSubAccounts(@Request() req: any) {
    return this.usersService.getSubAccounts(req.user.id);
  }

  @Post('sub-accounts/accept')
  @ApiOperation({ summary: 'Accept a sub-account invitation' })
  async acceptInvitation(@Request() req: any, @Body() dto: AcceptSubAccountDto) {
    return this.usersService.acceptInvitation(req.user.id, dto);
  }

  @UseGuards(CapabilityGuard)
  @RequireCapability('OWNER')
  @Patch('sub-accounts/:id/status')
  @ApiOperation({ summary: 'Activate/deactivate sub-account' })
  async setSubAccountStatus(@Request() req: any, @Param('id') id: string, @Body('isActive') isActive: boolean) {
    return this.usersService.setSubAccountStatus(req.user.id, id, isActive);
  }

  @UseGuards(CapabilityGuard)
  @RequireCapability('OWNER')
  @Delete('sub-accounts/:id')
  @ApiOperation({ summary: 'Remove sub-account from organization' })
  async removeSubAccount(@Request() req: any, @Param('id') id: string) {
    return this.usersService.removeSubAccount(req.user.id, id);
  }
}
