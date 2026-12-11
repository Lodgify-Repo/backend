import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { Service } from '@/common/domain/base.service';
import { PrismaService } from '@/infra/database/prisma.service';
import { EventBusService } from '@/infra/eventbus';
import { GeocodingService } from '@/infra/geocoding/geocoding.service';
import {USER_INVITATION_SENT,type SubAccountInvited,} from '@/common/events/user.events';
import { UpdateProfileDto } from '../dto/update-profile.dto';
import { CreatePaymentMethodDto } from '../dto/payment-method.dto';
import {InviteSubAccountDto,AcceptSubAccountDto,} from '../dto/sub-account.dto';
import {CompleteOnboardingDto,ActivateOwnerProfileDto,ActivateAgentProfileDto,UpdateAgentProfileDetailsDto,} from '../dto/onboarding.dto';
import {UserCapabilities,AccountPersona,} from '@/common/domain/user-capability.types';
import * as crypto from 'crypto';
import { DomainError } from '@/common/domain/error';
import { UserErrorCodes } from '../errors';
import {AVATAR_MAX_BYTES,AVATAR_MIME_EXTENSIONS,CLOUDINARY_AVATAR_FOLDER,} from '../avatar.constants';
import { PaymentMethodBrand, Prisma, User, Role } from '@prisma/client';

export interface UploadedAvatarFile {
  readonly buffer: Buffer;
  readonly mimetype: string;
  readonly size: number;
}

function normalizeTags(values: readonly string[] | undefined, limit: number): string[] {
  if (!values) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const value of values) {
    const tag = value.trim().replace(/\s+/g, ' ');
    if (tag === '' || seen.has(tag)) {
      continue;
    }

    seen.add(tag);
    normalized.push(tag);

    if (normalized.length >= limit) {
      break;
    }
  }

  return normalized;
}

export type UserProfile = Pick<
  User,
  | 'id'
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'role'
  | 'phone'
  | 'avatarUrl'
  | 'address'
  | 'city'
  | 'state'
  | 'country'
  | 'formattedAddress'
  | 'latitude'
  | 'longitude'
  | 'isActive'
  | 'createdAt'
> & {
  agentProfile: { isVerified: boolean } | null;
};

const INVITATION_TTL_DAYS = 7;

function formatInviterName(
  inviter: Pick<User, 'firstName' | 'lastName' | 'email'> | null,
): string {
  const fullName = inviter
    ? `${inviter.firstName} ${inviter.lastName}`.trim()
    : '';

  return fullName || inviter?.email || 'Your administrator';
}

function hasAvatarSignature(buffer: Buffer, mimetype: string): boolean {
  if (buffer.length < 12) {
    return false;
  }

  if (mimetype === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }

  if (mimetype === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (mimetype === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  return false;
}

const LOCATION_FIELDS = [
  'address',
  'city',
  'state',
  'country',
  'formattedAddress',
] as const;

function readCoordinatePair(dto: UpdateProfileDto): { latitude: number; longitude: number } | null {
  if (typeof dto.latitude !== 'number' || typeof dto.longitude !== 'number') {
    return null;
  }

  return { latitude: dto.latitude, longitude: dto.longitude };
}

function locationChange(dto: UpdateProfileDto): 'none' | 'clear' | 'update' {
  const provided = LOCATION_FIELDS.some((field) => dto[field] !== undefined);
  const explicit = readCoordinatePair(dto) !== null;

  if (!provided && !explicit) {
    return 'none';
  }

  const hasText = LOCATION_FIELDS.some((field) => {
    const value = dto[field];
    return typeof value === 'string' && value.trim() !== '';
  });

  return hasText || explicit ? 'update' : 'clear';
}

function passesLuhn(cardNumber: string): boolean {
  let sum = 0;
  let double = false;

  for (let index = cardNumber.length - 1; index >= 0; index -= 1) {
    let digit = cardNumber.charCodeAt(index) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    double = !double;
  }

  return sum % 10 === 0;
}

const VERVE_BINS = new Set([
  '506001','506002','506003','506004','506005','506006','506007','506008','506009','506010','506011',
  '506012','506013','506014','506015','506016','506017','506018','506019','506020',
  '506021','506022','506023','506024','506025','506099','650002','650003','650004','650005',
  '650006','650007','650008','650009','650018',
]);

function detectCardBrand(cardNumber: string): PaymentMethodBrand | null {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.startsWith('4')) {
    return PaymentMethodBrand.VISA;
  }

  if (VERVE_BINS.has(digits.slice(0, 6))) {
    return PaymentMethodBrand.VERVE;
  }

  const firstTwo = Number(digits.slice(0, 2));
  const firstFour = Number(digits.slice(0, 4));
  if ((firstTwo >= 51 && firstTwo <= 55) || (firstFour >= 2221 && firstFour <= 2720)) {
    return PaymentMethodBrand.MASTERCARD;
  }

  if (digits.startsWith('5060') || digits.startsWith('650')) {
    return PaymentMethodBrand.VERVE;
  }

  return null;
}

@Injectable()
export class UsersService extends Service {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventBusService,
    private readonly geocoding: GeocodingService,
  ) {
    super();
  }

  async getUserCapabilities(userId: string): Promise<UserCapabilities> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { ownerProfile: true, agentProfile: true },
    });

    if (!user) {
      throw new DomainError(UserErrorCodes.USER_NOT_FOUND);
    }

    const activePersonas: AccountPersona[] = ['CUSTOMER'];
    const isOwner = !!user.ownerProfile;
    const isAgent = !!user.agentProfile;

    if (isOwner) activePersonas.push('OWNER');
    if (isAgent) activePersonas.push('AGENT');

    return {
      isCustomer: true,
      isOwner,
      isAgent,
      activePersonas,
    };
  }

  async completeOnboarding(userId: string, dto: CompleteOnboardingDto) {
    const capabilities = await this.getUserCapabilities(userId);

    if (dto.intent === 'OWNER' && !capabilities.isOwner) {
      await this.activateOwnerProfile(userId, {});
    } else if (dto.intent === 'AGENT' && !capabilities.isAgent) {
      throw new DomainError(
        UserErrorCodes.INVALID_PROFILE_DATA,
        'Agent profile requires explicit details via agent activation endpoint',
      );
    }

    return this.getUserCapabilities(userId);
  }

  async activateOwnerProfile(userId: string, dto: ActivateOwnerProfileDto) {
    const existingProfile = await this.prisma.ownerProfile.findUnique({
      where: { userId },
    });
    if (existingProfile) {
      throw new DomainError(
        UserErrorCodes.PROFILE_ALREADY_EXISTS,
        'Owner profile already activated',
      );
    }

    await this.prisma.ownerProfile.create({
      data: {
        userId,
        businessName: dto.businessName,
      },
    });

    return this.getUserCapabilities(userId);
  }

  async activateAgentProfile(userId: string, dto: ActivateAgentProfileDto) {
    const existingProfile = await this.prisma.agentProfile.findUnique({
      where: { userId },
    });
    if (existingProfile) {
      throw new DomainError(
        UserErrorCodes.PROFILE_ALREADY_EXISTS,
        'Agent profile already activated',
      );
    }

    await this.prisma.agentProfile.create({
      data: {
        userId,
        agencyType: dto.agencyType,
        organizationName: dto.organizationName,
        credentialType: dto.credentialType,
        credentialNumber: dto.credentialNumber.trim().toUpperCase(),
        defaultCommissionRate: dto.defaultCommissionRate,
        specialties: normalizeTags(dto.specialties, 10),
        areasServed: normalizeTags(dto.areasServed, 20),
        isVerified: true,
      },
    });

    return this.getUserCapabilities(userId);
  }

  async updateAgentProfileDetails(userId: string, dto: UpdateAgentProfileDetailsDto) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!profile) {
      throw new DomainError(
        UserErrorCodes.INVALID_PROFILE_DATA,
        'Activate your agent profile before updating directory details.',
      );
    }

    const data: { specialties?: string[]; areasServed?: string[] } = {};
    if (dto.specialties !== undefined) {
      data.specialties = normalizeTags(dto.specialties, 10);
    }
    if (dto.areasServed !== undefined) {
      data.areasServed = normalizeTags(dto.areasServed, 20);
    }

    const updated = await this.prisma.agentProfile.update({
      where: { id: profile.id },
      data,
      select: { id: true, specialties: true, areasServed: true },
    });

    return updated;
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        phone: true,
        avatarUrl: true,
        address: true,
        city: true,
        state: true,
        country: true,
        formattedAddress: true,
        latitude: true,
        longitude: true,
        isActive: true,
        createdAt: true,
        agentProfile: {
          select: { isVerified: true },
        },
      },
    });

    if (!user) {
      throw new DomainError(UserErrorCodes.USER_NOT_FOUND);
    }

    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new DomainError(UserErrorCodes.USER_NOT_FOUND);
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.phone !== undefined) {
      data.phone = dto.phone;
    }
    if (dto.avatarUrl !== undefined) {
      data.avatarUrl = dto.avatarUrl;
    }

    const change = locationChange(dto);
    if (change === 'clear') {
      data.address = null;
      data.city = null;
      data.state = null;
      data.country = null;
      data.formattedAddress = null;
      data.latitude = null;
      data.longitude = null;
    } else if (change === 'update') {
      const address = dto.address?.trim() ?? user.address ?? '';
      const city = dto.city?.trim() ?? user.city ?? '';
      const state = dto.state?.trim() ?? user.state ?? '';
      const country = dto.country?.trim() ?? user.country ?? '';
      const explicit = readCoordinatePair(dto);
      const geocoded = explicit
        ? null
        : await this.geocoding.geocode(address, city, state, country);
      const fallbackAddress = [address, city, state, country].filter(Boolean).join(', ');

      data.address = address;
      data.city = city;
      data.state = state;
      data.country = country;
      data.formattedAddress =
        dto.formattedAddress?.trim() || geocoded?.formattedAddress || fallbackAddress;
      data.latitude = explicit?.latitude ?? geocoded?.latitude ?? null;
      data.longitude = explicit?.longitude ?? geocoded?.longitude ?? null;
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        phone: true,
        avatarUrl: true,
        address: true,
        city: true,
        state: true,
        country: true,
        formattedAddress: true,
        latitude: true,
        longitude: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        agentProfile: {
          select: { isVerified: true },
        },
      },
    });

    if (dto.avatarUrl === null) {
      await this.removeCloudinaryAvatar(user.avatarUrl);
    }

    return updated;
  }

  async listPaymentMethods(userId: string) {
    return this.prisma.paymentMethod.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        brand: true,
        holderName: true,
        last4: true,
        maskedNumber: true,
        expiryMonth: true,
        expiryYear: true,
        isDefault: true,
        createdAt: true,
      },
    });
  }

  async addPaymentMethod(userId: string, dto: CreatePaymentMethodDto) {
    const cardNumber = dto.cardNumber.replace(/\s+/g, '');
    if (!passesLuhn(cardNumber)) {
      throw new DomainError(
        UserErrorCodes.INVALID_CARD,
        'The card number is invalid.',
      );
    }

    const brand = detectCardBrand(cardNumber);
    if (!brand) {
      throw new DomainError(
        UserErrorCodes.CARD_BRAND_NOT_SUPPORTED,
        'Only Visa, Mastercard, and Verve cards are supported.',
      );
    }

    const expiry = new Date(dto.expiryYear, dto.expiryMonth, 1);
    if (expiry <= new Date()) {
      throw new DomainError(
        UserErrorCodes.INVALID_CARD,
        'The card expiry date has passed.',
      );
    }

    const maskedNumber = `${cardNumber.slice(0, 2)}${'*'.repeat(cardNumber.length - 5)}${cardNumber.slice(-3)}`;

    const existing = await this.prisma.paymentMethod.findFirst({
      where: { userId },
      select: { id: true },
    });

    if (!existing) {
      await this.prisma.paymentMethod.updateMany({
        where: { userId },
        data: { isDefault: false },
      });
    }

    return this.prisma.paymentMethod.create({
      data: {
        userId,
        brand,
        holderName: dto.holderName.trim(),
        last4: cardNumber.slice(-4),
        maskedNumber,
        expiryMonth: dto.expiryMonth,
        expiryYear: dto.expiryYear,
        isDefault: !existing,
      },
      select: {
        id: true,
        brand: true,
        holderName: true,
        last4: true,
        maskedNumber: true,
        expiryMonth: true,
        expiryYear: true,
        isDefault: true,
        createdAt: true,
      },
    });
  }

  async removePaymentMethod(userId: string, paymentMethodId: string) {
    const method = await this.prisma.paymentMethod.findFirst({
      where: { id: paymentMethodId, userId },
      select: { id: true, isDefault: true },
    });

    if (!method) {
      throw new DomainError(
        UserErrorCodes.PAYMENT_METHOD_NOT_FOUND,
        'Payment method not found.',
      );
    }

    await this.prisma.paymentMethod.delete({ where: { id: method.id } });

    if (method.isDefault) {
      const next = await this.prisma.paymentMethod.findFirst({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (next) {
        await this.prisma.paymentMethod.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }

    return { success: true };
  }

  async autocompleteLocation(query: string) {
    return this.geocoding.autocomplete(query);
  }

  async getLocationMap(userId: string): Promise<Buffer> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { latitude: true, longitude: true },
    });

    if (!user || user.latitude === null || user.longitude === null) {
      throw new DomainError(
        UserErrorCodes.LOCATION_NOT_FOUND,
        'Set your location before viewing the map.',
      );
    }

    const image = await this.geocoding.getStaticMap(user.latitude, user.longitude);
    if (!image) {
      throw new DomainError(
        UserErrorCodes.LOCATION_MAP_UNAVAILABLE,
        'The location map is temporarily unavailable.',
      );
    }

    return image;
  }

  async uploadAvatar(userId: string, file: UploadedAvatarFile) {
    if (!AVATAR_MIME_EXTENSIONS[file.mimetype]) {
      throw new BadRequestException(
        'Avatar must be a PNG, JPEG, or WebP image.',
      );
    }

    if (
      !file.buffer ||
      file.buffer.length === 0 ||
      file.size > AVATAR_MAX_BYTES
    ) {
      throw new BadRequestException(
        'Avatar must be a non-empty image no larger than 2 MB.',
      );
    }

    if (!hasAvatarSignature(file.buffer, file.mimetype)) {
      throw new BadRequestException('The uploaded file is not a valid image.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarUrl: true },
    });

    if (!user) {
      throw new DomainError(UserErrorCodes.USER_NOT_FOUND);
    }

    const upload = await this.uploadToCloudinary(file);

    try {
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: { avatarUrl: upload.secure_url },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          phone: true,
          avatarUrl: true,
          address: true,
          city: true,
          state: true,
          country: true,
          formattedAddress: true,
          latitude: true,
          longitude: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          agentProfile: {
            select: { isVerified: true },
          },
        },
      });

      await this.removeCloudinaryAvatar(user.avatarUrl);

      return updated;
    } catch (error) {
      await this.destroyCloudinaryImage(upload.public_id);
      throw error;
    }
  }

  private async uploadToCloudinary(
    file: UploadedAvatarFile,
  ): Promise<UploadApiResponse> {
    this.configureCloudinary();

    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: CLOUDINARY_AVATAR_FOLDER,
          public_id: crypto.randomUUID(),
          resource_type: 'image',
          overwrite: false,
          transformation: [
            {
              width: 512,
              height: 512,
              crop: 'fill',
              gravity: 'face',
              quality: 'auto',
              fetch_format: 'auto',
            },
          ],
        },
        (error, result) => {
          if (error || !result) {
            reject(
              error ??
                new InternalServerErrorException(
                  'Cloudinary did not return an uploaded image.',
                ),
            );
            return;
          }

          resolve(result);
        },
      );

      stream.end(file.buffer);
    });
  }

  private async removeCloudinaryAvatar(avatarUrl: string | null): Promise<void> {
    const publicId = this.extractCloudinaryPublicId(avatarUrl);

    if (publicId) {
      await this.destroyCloudinaryImage(publicId);
    }
  }

  private async destroyCloudinaryImage(publicId: string): Promise<void> {
    try {
      this.configureCloudinary();
      await cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
        invalidate: true,
      });
    } catch {
      return;
    }
  }

  private extractCloudinaryPublicId(avatarUrl: string | null): string | null {
    if (!avatarUrl || !avatarUrl.includes('res.cloudinary.com')) {
      return null;
    }

    const uploadMarker = '/upload/';
    const uploadIndex = avatarUrl.indexOf(uploadMarker);

    if (uploadIndex === -1) {
      return null;
    }

    const uploadedPath = avatarUrl.slice(uploadIndex + uploadMarker.length);
    const versionMatch = uploadedPath.match(/v\d+\/(.+)$/);

    if (!versionMatch) {
      return null;
    }

    return versionMatch[1].replace(/\.[^/.]+$/, '');
  }

  private configureCloudinary(): void {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      throw new InternalServerErrorException(
        'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
      );
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }

  async deleteAccount(userId: string): Promise<{ success: boolean }> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { deletedAt: new Date(), isActive: false, refreshToken: null },
    });

    return { success: true };
  }

  async inviteSubAccount(parentId: string, dto: InviteSubAccountDto) {
    if (dto.role !== Role.MANAGER && dto.role !== Role.USER) {
      throw new DomainError(
        UserErrorCodes.INVALID_PROFILE_DATA,
        'Owners cannot invite administrator sub-accounts',
      );
    }

    const [existingUser, inviter] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: dto.email } }),
      this.prisma.user.findUnique({
        where: { id: parentId },
        select: { firstName: true, lastName: true, email: true },
      }),
    ]);

    const token = crypto.randomUUID();
    const expiresAt = new Date(
      Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const invitation = await this.prisma.subAccountInvitation.create({
      data: {
        senderId: parentId,
        email: dto.email,
        role: dto.role,
        isAgent: dto.isAgent ?? false,
        token,
        expiresAt,
      },
    });

    const frontendUrl = (
      process.env.FRONTEND_URL || 'http://localhost:4200'
    ).replace(/\/+$/, '');

    const link = existingUser
      ? `${frontendUrl}/invitations/accept?token=${token}`
      : `${frontendUrl}/register?token=${token}`;

    this.events.emit(USER_INVITATION_SENT, {
      event: USER_INVITATION_SENT,
      email: dto.email,
      role: dto.role,
      isAgent: dto.isAgent ?? false,
      link,
      inviterName: formatInviterName(inviter),
      expiresInDays: INVITATION_TTL_DAYS,
    } satisfies SubAccountInvited);

    return { ...invitation, link };
  }

  async acceptInvitation(userId: string, dto: AcceptSubAccountDto) {
    const invitation = await this.prisma.subAccountInvitation.findUnique({
      where: { token: dto.token },
    });

    if (!invitation) {
      throw new DomainError(
        UserErrorCodes.RESOURCE_NOT_FOUND,
        'Invitation not found or invalid token',
      );
    }

    if (invitation.status !== 'PENDING') {
      throw new DomainError(
        UserErrorCodes.VALIDATION_FAILED,
        'Invitation is no longer pending',
      );
    }

    if (new Date() > invitation.expiresAt) {
      throw new DomainError(
        UserErrorCodes.VALIDATION_FAILED,
        'Invitation has expired',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { agentProfile: true },
    });

    if (!user || user.email !== invitation.email) {
      throw new DomainError(
        UserErrorCodes.UNAUTHORIZED,
        'Invitation email does not match your account',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.subAccountInvitation.update({
        where: { id: invitation.id },
        data: { status: 'ACCEPTED' },
      });

      if (invitation.isAgent && !user.agentProfile) {
        await tx.agentProfile.create({
          data: { userId },
        });
      }

      return tx.user.update({
        where: { id: userId },
        data: {
          parentId: invitation.senderId,
          role: invitation.role,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          parentId: true,
          avatarUrl: true,
          isActive: true,
          createdAt: true,
          agentProfile: {
            select: {
              id: true,
              agencyType: true,
              organizationName: true,
              isVerified: true,
            },
          },
        },
      });
    });
  }

  async getSubAccounts(parentId: string) {
    return this.prisma.user.findMany({
      where: { parentId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        avatarUrl: true,
        isActive: true,
        createdAt: true,
        agentProfile: {
          select: {
            id: true,
            agencyType: true,
            organizationName: true,
            isVerified: true,
          },
        },
        propertyAssignments: {
          include: {
            property: {
              select: {
                id: true,
                title: true,
                category: true,
                status: true,
                price: true,
              },
            },
          },
        },
      },
    });
  }

  async setSubAccountStatus(
    parentId: string,
    subAccountId: string,
    isActive: boolean,
  ) {
    return this.prisma.user.update({
      where: { id: subAccountId, parentId },
      data: { isActive },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        parentId: true,
        avatarUrl: true,
        isActive: true,
        createdAt: true,
        agentProfile: {
          select: {
            id: true,
            agencyType: true,
            organizationName: true,
            isVerified: true,
          },
        },
      },
    });
  }

  async removeSubAccount(parentId: string, subAccountId: string) {
    await this.prisma.user.update({
      where: { id: subAccountId, parentId },
      data: { parentId: null },
    });

    return { success: true };
  }
}
