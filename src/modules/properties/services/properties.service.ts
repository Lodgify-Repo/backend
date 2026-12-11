import { Injectable } from '@nestjs/common';
import { AuthorizationStatus, Prisma, Property, PropertyAssignmentRole, PropertyCategory, PropertyStatus } from '@prisma/client';
import { Service } from '@/common/domain/base.service';
import { PrismaService } from '@/infra/database/prisma.service';
import { GeocodingService } from '@/infra/geocoding/geocoding.service';
import { CreatePropertyDto, UpdatePropertyDto, AuthorizeAgentDto, RespondAuthorizationDto, RecordReferralLeadDto } from '../dto/property.dto';
import { AssignPropertyStaffDto } from '../dto/assignment.dto';
import { SearchPropertiesDto } from '../dto/search-properties.dto';
import { DomainError } from '@/common/domain/error';
import { PropertyErrorCodes } from '../errors';

const SEARCH_SCAN_LIMIT = 200;
const DEFAULT_RESULT_LIMIT = 24;
const NEARBY_RADIUS_KM = 100;

export type PropertyKind = 'LAND' | 'BUILDING';

export interface PropertyDocument {
  type: string;
  url: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
}

const LAND_DOCUMENT_TYPES = [
  'C_OF_O',
  'DEED_OF_ASSIGNMENT',
  'SURVEY_PLAN',
  'GOVERNORS_CONSENT',
  'EXCISION_GAZETTE',
  'DEED_OF_CONVEYANCE',
  'TAX_CLEARANCE_CERTIFICATE',
] as const;

const BUILDING_DOCUMENT_TYPES = [...LAND_DOCUMENT_TYPES, 'APPROVED_BUILDING_PLAN'] as const;

const PROPERTY_DOCUMENT_LABELS: Readonly<Record<string, string>> = {
  C_OF_O: 'Certificate of Occupancy',
  DEED_OF_ASSIGNMENT: 'Deed of Assignment',
  SURVEY_PLAN: 'Survey Plan',
  GOVERNORS_CONSENT: "Governor's Consent",
  EXCISION_GAZETTE: 'Excision Gazette',
  DEED_OF_CONVEYANCE: 'Registered Deed of Conveyance',
  TAX_CLEARANCE_CERTIFICATE: 'Tax Clearance Certificate',
  APPROVED_BUILDING_PLAN: 'Approved building plan',
};

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

interface SearchableMetadata {
  location?: string;
  imageUrl?: string;
  type?: string;
  rating?: number;
  bedrooms?: number;
  lat?: number;
  lng?: number;
}

export interface PropertyReview {
  guestName: string;
  guestLocation: string | null;
  rating: number;
  comment: string;
}

interface PropertyMetadata extends SearchableMetadata {
  description?: string;
  images?: string[];
  amenities?: string[];
  bathrooms?: number;
  reviews?: PropertyReview[];
  minNights?: number;
  maxNights?: number;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  formattedAddress?: string;
  currency?: string;
  propertyKind?: PropertyKind;
  documents?: PropertyDocument[];
}

interface PropertyLocationData {
  readonly location?: string;
  readonly lat?: number;
  readonly lng?: number;
}

export interface SearchResultItem {
  id: string;
  title: string;
  category: string;
  status: string;
  price: number;
  location: string | null;
  imageUrl: string | null;
  type: string | null;
  rating: number | null;
  bedrooms: number | null;
  distanceKm: number | null;
}

export interface PropertyDetailItem {
  id: string;
  title: string;
  category: PropertyCategory;
  status: PropertyStatus;
  price: number;
  location: string | null;
  imageUrl: string | null;
  images: string[];
  type: string | null;
  rating: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  distanceKm: number | null;
  description: string | null;
  amenities: string[];
  reviews: PropertyReview[];
  minNights: number;
  maxNights: number | null;
  currency: string;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  formattedAddress: string | null;
  lat: number | null;
  lng: number | null;
}

@Injectable()
export class PropertiesService extends Service {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geocoding: GeocodingService,
  ) {
    super();
  }

  async createProperty(ownerId: string, dto: CreatePropertyDto) {
    const ownerProfile = await this.prisma.ownerProfile.findUnique({ where: { userId: ownerId } });
    if (!ownerProfile) {
      throw new DomainError(
        PropertyErrorCodes.OWNER_PROFILE_REQUIRED,
        'An active Owner profile is required to create a property.',
      );
    }

    const location = await this.resolvePropertyLocation(dto, null);
    const metadata = this.buildPropertyMetadata(dto, location);

    this.assertSaleDocuments(dto.category, metadata);

    return this.prisma.property.create({
      data: {
        ownerId,
        title: dto.title,
        category: dto.category,
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        price: dto.price,
        metadata,
      },
    });
  }

  async updateProperty(
    ownerId: string,
    propertyId: string,
    dto: UpdatePropertyDto,
  ) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, ownerId },
    });

    if (!property) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found or you do not have permission to update it.',
      );
    }

    const location = await this.resolvePropertyLocation(
      dto,
      this.readPropertyMetadata(property.metadata),
    );
    const metadata = this.mergePropertyMetadata(property.metadata, dto, location);

    this.assertSaleDocuments(dto.category ?? property.category, metadata);

    return this.prisma.property.update({
      where: { id: propertyId },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        metadata,
      },
    });
  }

  async getPropertyDetails(id: string): Promise<PropertyDetailItem> {
    const property = await this.prisma.property.findUnique({ where: { id } });

    if (!property || property.status === PropertyStatus.DELISTED) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found.',
      );
    }

    const metadata = this.readPropertyMetadata(property.metadata);
    const images =
      metadata.images ??
      (metadata.imageUrl !== undefined ? [metadata.imageUrl] : []);

    return {
      id: property.id,
      title: property.title,
      category: property.category,
      status: property.status,
      price: Number(property.price),
      location: metadata.location ?? null,
      imageUrl: images[0] ?? null,
      images,
      type: metadata.type ?? null,
      rating: metadata.rating ?? null,
      bedrooms: metadata.bedrooms ?? null,
      bathrooms: metadata.bathrooms ?? null,
      distanceKm: null,
      description: metadata.description ?? null,
      amenities: metadata.amenities ?? [],
      reviews: metadata.reviews ?? [],
      minNights: Math.max(1, Math.trunc(metadata.minNights ?? 1)),
      maxNights:
        metadata.maxNights !== undefined
          ? Math.max(1, Math.trunc(metadata.maxNights))
          : null,
      currency: metadata.currency ?? 'NGN',
      address: metadata.address ?? null,
      city: metadata.city ?? null,
      state: metadata.state ?? null,
      country: metadata.country ?? null,
      formattedAddress: metadata.formattedAddress ?? metadata.location ?? null,
      lat: metadata.lat ?? null,
      lng: metadata.lng ?? null,
    };
  }

  async getPropertyMapImage(propertyId: string): Promise<Buffer> {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { metadata: true },
    });

    if (!property) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found.',
      );
    }

    const metadata = this.readPropertyMetadata(property.metadata);
    if (metadata.lat === undefined || metadata.lng === undefined) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_LOCATION_NOT_FOUND,
        'This property does not have a mapped location.',
      );
    }

    const image = await this.geocoding.getStaticMap(metadata.lat, metadata.lng);
    if (!image) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_MAP_UNAVAILABLE,
        'The property map is temporarily unavailable.',
      );
    }

    return image;
  }

  async getOwnerPortfolio(ownerId: string) {
    return this.prisma.property.findMany({
      where: { ownerId },
      include: {
        assignments: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                role: true,
                phone: true,
                avatarUrl: true,
              },
            },
          },
        },
        authorizations: {
          include: {
            agent: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                parentId: true,
                avatarUrl: true,
                agentProfile: {
                  select: {
                    id: true,
                    agencyType: true,
                    organizationName: true,
                    isVerified: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async authorizeAgent(ownerId: string, propertyId: string, dto: AuthorizeAgentDto) {
    const property = await this.prisma.property.findFirst({ where: { id: propertyId, ownerId } });
    if (!property) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found or not owned by you.',
      );
    }

    let agentId = dto.agentId;
    if (!agentId && dto.agentEmail) {
      const agentUser = await this.prisma.user.findUnique({ where: { email: dto.agentEmail } });
      if (!agentUser) {
        throw new DomainError(
          PropertyErrorCodes.AGENT_NOT_FOUND,
          'Agent user not found with provided email.',
        );
      }
      agentId = agentUser.id;
    }

    if (!agentId) {
      throw new DomainError(
        PropertyErrorCodes.VALIDATION_FAILED,
        'Must provide either agentId or agentEmail',
      );
    }

    const agentProfile = await this.prisma.agentProfile.findUnique({ where: { userId: agentId } });
    if (!agentProfile) {
      throw new DomainError(
        PropertyErrorCodes.AGENT_PROFILE_REQUIRED,
        'The targeted user does not have an active Agent profile.',
      );
    }

    await this.assertOperatorCapacity(property, agentId, 'authorization');

    return this.prisma.agentPropertyAuthorization.create({
      data: {
        propertyId,
        agentId,
        ownerId,
        commissionType: dto.commissionType,
        commissionValue: dto.commissionValue,
        permissions: dto.permissions ?? [],
      }
    });
  }

  async getAgentAssignments(agentId: string) {
    return this.prisma.agentPropertyAuthorization.findMany({
      where: { agentId },
      include: {
        property: true,
        owner: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async recordReferralLead(propertyId: string, dto: RecordReferralLeadDto) {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true },
    });

    if (!property) {
      throw new DomainError(PropertyErrorCodes.PROPERTY_NOT_FOUND, 'Property not found.');
    }

    const agent = await this.prisma.user.findFirst({
      where: { id: dto.ref, agentProfile: { isNot: null } },
      select: { id: true },
    });

    if (!agent) {
      throw new DomainError(
        PropertyErrorCodes.VALIDATION_FAILED,
        'This referral link does not belong to an agent.',
      );
    }

    try {
      await this.prisma.referralLead.create({
        data: {
          propertyId,
          agentId: agent.id,
          visitorKey: dto.visitorKey.trim(),
          visitDay: startOfUtcDay(new Date()),
        },
      });
      return { recorded: true };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P1002'
      ) {
        return { recorded: false };
      }
      throw error;
    }
  }

  async getAgentReferralLeads(agentId: string) {
    const groups = await this.prisma.referralLead.groupBy({
      by: ['propertyId'],
      where: { agentId },
      _count: { _all: true },
    });

    return groups.map((group) => ({
      propertyId: group.propertyId,
      leads: group._count._all,
    }));
  }

  async respondToAuthorization(agentId: string, authId: string, dto: RespondAuthorizationDto) {
    const auth = await this.prisma.agentPropertyAuthorization.findFirst({
      where: { id: authId, agentId }
    });

    if (!auth) {
      throw new DomainError(
        PropertyErrorCodes.AUTHORIZATION_NOT_FOUND,
        'Authorization request not found.',
      );
    }

    if (auth.status !== 'PENDING') {
      throw new DomainError(
        PropertyErrorCodes.INVALID_AUTHORIZATION_STATE,
        'Authorization is not pending.',
      );
    }

    const newStatus = dto.accept ? 'ACTIVE' : 'REJECTED';

    return this.prisma.agentPropertyAuthorization.update({
      where: { id: authId },
      data: { status: newStatus },
    });
  }

  async revokeAuthorization(ownerId: string, authId: string) {
    const auth = await this.prisma.agentPropertyAuthorization.findFirst({
      where: { id: authId, ownerId },
    });

    if (!auth) {
      throw new DomainError(
        PropertyErrorCodes.AUTHORIZATION_NOT_FOUND,
        'Authorization request not found or not yours.',
      );
    }

    return this.prisma.agentPropertyAuthorization.update({
      where: { id: authId },
      data: { status: 'REVOKED', validUntil: new Date() },
    });
  }

  async assignStaff(ownerId: string, propertyId: string, dto: AssignPropertyStaffDto) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, ownerId },
    });
    if (!property) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found or not owned by you.',
      );
    }

    let targetUserId = dto.userId;
    if (!targetUserId && dto.email) {
      const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
      if (!user) {
        throw new DomainError(
          PropertyErrorCodes.ASSIGNEE_NOT_FOUND,
          'Assignee user not found with provided email.',
        );
      }
      targetUserId = user.id;
    }
    if (!targetUserId) {
      throw new DomainError(
        PropertyErrorCodes.VALIDATION_FAILED,
        'Must provide either userId or email',
      );
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { agentProfile: true },
    });
    if (!targetUser) {
      throw new DomainError(
        PropertyErrorCodes.ASSIGNEE_NOT_FOUND,
        'Target user not found.',
      );
    }

    if (targetUser.parentId !== ownerId) {
      throw new DomainError(
        PropertyErrorCodes.NOT_TEAM_MEMBER,
        'Staff assignments are limited to your team members. Authorize external agents instead.',
      );
    }

    await this.assertOperatorCapacity(property, targetUserId, 'assignment', dto.role);

    return this.prisma.propertyAssignment.upsert({
      where: {
        propertyId_userId_role: {
          propertyId,
          userId: targetUserId,
          role: dto.role,
        },
      },
      update: {
        permissions: dto.permissions ?? [],
      },
      create: {
        propertyId,
        userId: targetUserId,
        role: dto.role,
        permissions: dto.permissions ?? [],
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            phone: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  async unassignStaff(ownerId: string, propertyId: string, assignmentId: string) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, ownerId },
    });
    if (!property) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found or not owned by you.',
      );
    }

    const assignment = await this.prisma.propertyAssignment.findFirst({
      where: { id: assignmentId, propertyId },
    });
    if (!assignment) {
      throw new DomainError(
        PropertyErrorCodes.ASSIGNMENT_NOT_FOUND,
        'Assignment not found on this property.',
      );
    }

    await this.prisma.propertyAssignment.delete({ where: { id: assignmentId } });
    return { success: true };
  }

  async getPropertyAssignments(ownerId: string, propertyId: string) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, ownerId },
    });
    if (!property) {
      throw new DomainError(
        PropertyErrorCodes.PROPERTY_NOT_FOUND,
        'Property not found or not owned by you.',
      );
    }

    return this.prisma.propertyAssignment.findMany({
      where: { propertyId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            phone: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getStaffAssignments(userId: string) {
    return this.prisma.propertyAssignment.findMany({
      where: { userId },
      include: {
        property: {
          include: {
            owner: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                avatarUrl: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async searchProperties(dto: SearchPropertiesDto) {
    const where: Prisma.PropertyWhereInput = {
      status: { not: PropertyStatus.DELISTED },
    };

    const categories = this.parseCategories(dto.categories);

    if (categories.length > 0) {
      where.category = { in: categories };
    } else if (dto.category) {
      where.category = dto.category;
    }

    if (dto.minPrice !== undefined || dto.maxPrice !== undefined) {
      where.price = {
        ...(dto.minPrice !== undefined ? { gte: dto.minPrice } : {}),
        ...(dto.maxPrice !== undefined ? { lte: dto.maxPrice } : {}),
      };
    }

    const properties = await this.prisma.property.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: SEARCH_SCAN_LIMIT,
    });

    const matched = properties
      .map((property) => ({
        property,
        metadata: this.readPropertyMetadata(property.metadata),
      }))
      .filter(({ property, metadata }) => this.matchesQuery(property, metadata, dto.q))
      .filter(({ metadata }) => this.matchesType(metadata, dto.type))
      .filter(({ metadata }) => this.matchesRating(metadata, dto.rating))
      .map(({ property, metadata }) => this.toSearchResult(property, metadata, dto));

    const nearby = this.filterNearby(matched, dto.lat, dto.lng);
    const limit = dto.limit ?? DEFAULT_RESULT_LIMIT;

    return {
      total: nearby.length,
      results: nearby.slice(0, limit),
    };
  }

  private async assertOperatorCapacity(
    property: Pick<Property, 'id' | 'category'>,
    targetUserId: string,
    kind: 'assignment' | 'authorization',
    role?: PropertyAssignmentRole,
  ): Promise<void> {
    if (property.category === PropertyCategory.HOTEL) {
      return;
    }

    const [assignments, authorizations] = await Promise.all([
      this.prisma.propertyAssignment.findMany({
        where: { propertyId: property.id },
        select: { userId: true, role: true },
      }),
      this.prisma.agentPropertyAuthorization.findMany({
        where: {
          propertyId: property.id,
          status: { in: [AuthorizationStatus.PENDING, AuthorizationStatus.ACTIVE] },
        },
        select: { agentId: true },
      }),
    ]);

    const existingAssignment = assignments.find((item) => item.userId === targetUserId);
    const otherAssignment = assignments.find((item) => item.userId !== targetUserId);
    const sameAgent = authorizations.find((item) => item.agentId === targetUserId);
    const otherAgent = authorizations.find((item) => item.agentId !== targetUserId);

    if (kind === 'assignment') {
      if (existingAssignment && existingAssignment.role !== role) {
        throw new DomainError(
          PropertyErrorCodes.SINGLE_OPERATOR_LIMIT,
          'This person is already assigned to this property in a different role.',
        );
      }

      if (otherAssignment || otherAgent) {
        throw new DomainError(
          PropertyErrorCodes.SINGLE_OPERATOR_LIMIT,
          'Only hotel properties can have multiple managers or agents. Remove the existing operator first.',
        );
      }

      return;
    }

    if (sameAgent) {
      throw new DomainError(
        PropertyErrorCodes.INVALID_AUTHORIZATION_STATE,
        'This agent already has a pending or active authorization for this property.',
      );
    }

    if (existingAssignment || otherAssignment || otherAgent) {
      throw new DomainError(
        PropertyErrorCodes.SINGLE_OPERATOR_LIMIT,
        'Only hotel properties can have multiple managers or agents. Remove the existing operator first.',
      );
    }
  }

  private matchesQuery(
    property: Property,
    metadata: SearchableMetadata,
    query?: string,
  ): boolean {
    const term = query?.trim().toLowerCase();
    if (!term) {
      return true;
    }

    const haystack = [property.title, metadata.location, metadata.type]
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.toLowerCase());

    return haystack.some((value) => value.includes(term));
  }

  private matchesType(metadata: SearchableMetadata, type?: string): boolean {
    if (!type) {
      return true;
    }
    return metadata.type?.toLowerCase() === type.toLowerCase();
  }

  private parseCategories(value?: string): PropertyCategory[] {
    if (!value) {
      return [];
    }

    const validCategories = new Set<string>(Object.values(PropertyCategory));

    return value
      .split(',')
      .map((entry) => entry.trim().toUpperCase())
      .filter((entry): entry is PropertyCategory => validCategories.has(entry));
  }

  private matchesRating(metadata: SearchableMetadata, rating?: number): boolean {
    if (rating === undefined) {
      return true;
    }
    return typeof metadata.rating === 'number' && metadata.rating >= rating;
  }

  private coverImage(metadata: PropertyMetadata): string | null {
    const image =
      metadata.imageUrl ??
      metadata.images?.find((value) => value.trim() !== '');
    return image !== undefined && image.trim() !== '' ? image : null;
  }

  private toSearchResult(
    property: Property,
    metadata: PropertyMetadata,
    dto: SearchPropertiesDto,
  ): SearchResultItem {
    return {
      id: property.id,
      title: property.title,
      category: property.category,
      status: property.status,
      price: Number(property.price),
      location: metadata.location ?? null,
      imageUrl: this.coverImage(metadata),
      type: metadata.type ?? null,
      rating: metadata.rating ?? null,
      bedrooms: metadata.bedrooms ?? null,
      distanceKm: this.distanceKm(dto.lat, dto.lng, metadata.lat, metadata.lng),
    };
  }

  private filterNearby(
    results: SearchResultItem[],
    lat?: number,
    lng?: number,
  ): SearchResultItem[] {
    if (lat === undefined || lng === undefined) {
      return results;
    }

    return results
      .filter(
        (result) =>
          result.distanceKm !== null && result.distanceKm <= NEARBY_RADIUS_KM,
      )
      .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
  }

  private distanceKm(
    fromLat?: number,
    fromLng?: number,
    toLat?: number,
    toLng?: number,
  ): number | null {
    if (
      fromLat === undefined ||
      fromLng === undefined ||
      toLat === undefined ||
      toLng === undefined
    ) {
      return null;
    }

    const earthRadiusKm = 6371;
    const deltaLat = this.toRadians(toLat - fromLat);
    const deltaLng = this.toRadians(toLng - fromLng);
    const a =
      Math.sin(deltaLat / 2) ** 2 +
      Math.cos(this.toRadians(fromLat)) *
        Math.cos(this.toRadians(toLat)) *
        Math.sin(deltaLng / 2) ** 2;

    return Math.round(2 * earthRadiusKm * Math.asin(Math.sqrt(a)) * 10) / 10;
  }

  private toRadians(value: number): number {
    return (value * Math.PI) / 180;
  }

  private async resolvePropertyLocation(
    dto: CreatePropertyDto | UpdatePropertyDto,
    existing: PropertyMetadata | null,
  ): Promise<PropertyLocationData> {
    const address = dto.address?.trim() ?? existing?.address ?? '';
    const city = dto.city?.trim() ?? existing?.city ?? '';
    const state = dto.state?.trim() ?? existing?.state ?? '';
    const country = dto.country?.trim() ?? existing?.country ?? '';
    const hasCoordinates =
      typeof dto.lat === 'number' && typeof dto.lng === 'number';
    const hasExistingCoordinates =
      typeof existing?.lat === 'number' && typeof existing?.lng === 'number';
    const shouldGeocode =
      !hasCoordinates &&
      !hasExistingCoordinates &&
      [address, city, state, country].some(Boolean);
    const geocoded = shouldGeocode
      ? await this.geocoding.geocode(address, city, state, country)
      : null;
    const labelParts = [address, city, state, country].filter(Boolean);

    const location =
      dto.formattedAddress?.trim() ||
      geocoded?.formattedAddress ||
      existing?.location ||
      (labelParts.length > 0 ? labelParts.join(', ') : undefined);
    const lat = dto.lat ?? geocoded?.latitude ?? existing?.lat;
    const lng = dto.lng ?? geocoded?.longitude ?? existing?.lng;

    return {
      ...(location !== undefined ? { location } : {}),
      ...(lat !== undefined ? { lat } : {}),
      ...(lng !== undefined ? { lng } : {}),
    };
  }

  private assertSaleDocuments(
    category: PropertyCategory,
    metadata: Prisma.InputJsonObject,
  ): void {
    if (category !== PropertyCategory.SALE) {
      return;
    }

    const kind = this.readPropertyKind(metadata['propertyKind']);
    if (!kind) {
      throw new DomainError(
        PropertyErrorCodes.VALIDATION_FAILED,
        'Choose whether this sale listing is land or a building.',
      );
    }

    const requiredTypes: readonly string[] =
      kind === 'LAND' ? LAND_DOCUMENT_TYPES : BUILDING_DOCUMENT_TYPES;
    const uploadedTypes = new Set(
      (this.readDocuments(metadata['documents']) ?? []).map((document) => document.type),
    );

    const missing = requiredTypes.filter((type) => !uploadedTypes.has(type));
    if (missing.length > 0) {
      throw new DomainError(
        PropertyErrorCodes.VALIDATION_FAILED,
        `Missing required documents for this ${kind.toLowerCase()} listing: ${missing
          .map((type) => PROPERTY_DOCUMENT_LABELS[type] ?? type)
          .join(', ')}.`,
      );
    }
  }

  private detailMetadata(
    dto: CreatePropertyDto | UpdatePropertyDto,
    location: PropertyLocationData,
  ): Prisma.InputJsonObject {
    return {
      ...(dto.description !== undefined ? { description: dto.description } : {}),
      ...(dto.images !== undefined
        ? { images: dto.images, imageUrl: dto.images[0] ?? null }
        : {}),
      ...(dto.amenities !== undefined ? { amenities: dto.amenities } : {}),
      ...(dto.type !== undefined ? { type: dto.type } : {}),
      ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
      ...(dto.bedrooms !== undefined ? { bedrooms: dto.bedrooms } : {}),
      ...(dto.bathrooms !== undefined ? { bathrooms: dto.bathrooms } : {}),
      ...(dto.minNights !== undefined ? { minNights: dto.minNights } : {}),
      ...(dto.maxNights !== undefined ? { maxNights: dto.maxNights } : {}),
      ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
      ...(dto.address !== undefined ? { address: dto.address } : {}),
      ...(dto.city !== undefined ? { city: dto.city } : {}),
      ...(dto.state !== undefined ? { state: dto.state } : {}),
      ...(dto.country !== undefined ? { country: dto.country } : {}),
      ...(dto.formattedAddress !== undefined ? { formattedAddress: dto.formattedAddress } : {}),
      ...(location.location !== undefined ? { location: location.location } : {}),
      ...(location.lat !== undefined ? { lat: location.lat } : {}),
      ...(location.lng !== undefined ? { lng: location.lng } : {}),
    };
  }

  private buildPropertyMetadata(
    dto: CreatePropertyDto,
    location: PropertyLocationData,
  ): Prisma.InputJsonObject {
    return {
      ...(dto.metadata ?? {}),
      ...this.detailMetadata(dto, location),
    };
  }

  private mergePropertyMetadata(
    existing: Prisma.JsonValue | null,
    dto: UpdatePropertyDto,
    location: PropertyLocationData,
  ): Prisma.InputJsonObject {
    const base: Prisma.InputJsonObject =
      typeof existing === 'object' &&
      existing !== null &&
      !Array.isArray(existing)
        ? (existing as Prisma.InputJsonObject)
        : {};

    return {
      ...base,
      ...(dto.metadata ?? {}),
      ...this.detailMetadata(dto, location),
    };
  }

  private readPropertyMetadata(value: Prisma.JsonValue | null): PropertyMetadata {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return {};
    }

    const record = value as Record<string, unknown>;

    return {
      location: this.readString(record['location']),
      imageUrl: this.readString(record['imageUrl']),
      type: this.readString(record['type']),
      rating: this.readNumber(record['rating']),
      bedrooms: this.readNumber(record['bedrooms']),
      lat: this.readNumber(record['lat']),
      lng: this.readNumber(record['lng']),
      address: this.readString(record['address']),
      city: this.readString(record['city']),
      state: this.readString(record['state']),
      country: this.readString(record['country']),
      formattedAddress: this.readString(record['formattedAddress']),
      currency: this.readString(record['currency']),
      description: this.readString(record['description']),
      images: this.readStringArray(record['images']),
      amenities: this.readStringArray(record['amenities']),
      bathrooms: this.readNumber(record['bathrooms']),
      reviews: this.readReviews(record['reviews']),
      minNights: this.readNumber(record['minNights']),
      maxNights: this.readNumber(record['maxNights']),
      propertyKind: this.readPropertyKind(record['propertyKind']),
      documents: this.readDocuments(record['documents']),
    };
  }

  private readPropertyKind(value: unknown): PropertyKind | undefined {
    return value === 'LAND' || value === 'BUILDING' ? value : undefined;
  }

  private readDocuments(value: unknown): PropertyDocument[] | undefined {
    if (!Array.isArray(value)) {
      return undefined;
    }

    const documents: PropertyDocument[] = [];

    for (const entry of value) {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        continue;
      }

      const record = entry as Record<string, unknown>;
      const type = this.readString(record['type']);
      const url = this.readString(record['url']);

      if (!type || !url) {
        continue;
      }

      const fileName = this.readString(record['fileName']);
      const mimeType = this.readString(record['mimeType']);
      const size = typeof record['size'] === 'number' ? record['size'] : undefined;

      documents.push({
        type,
        url,
        ...(fileName !== undefined ? { fileName } : {}),
        ...(mimeType !== undefined ? { mimeType } : {}),
        ...(size !== undefined ? { size } : {}),
      });
    }

    return documents;
  }

  private readString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value : undefined;
  }

  private readStringArray(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) {
      return undefined;
    }

    const items = value
      .filter(
        (entry): entry is string =>
          typeof entry === 'string' && entry.trim() !== '',
      )
      .map((entry) => entry.trim());

    return items.length > 0 ? items : undefined;
  }

  private readReviews(value: unknown): PropertyReview[] | undefined {
    if (!Array.isArray(value)) {
      return undefined;
    }

    const reviews = value
      .map((entry): PropertyReview | null => {
        if (
          typeof entry !== 'object' ||
          entry === null ||
          Array.isArray(entry)
        ) {
          return null;
        }

        const record = entry as Record<string, unknown>;
        const guestName = this.readString(record['guestName']);
        const comment = this.readString(record['comment']);
        const rating = this.readNumber(record['rating']);

        if (!guestName || !comment || rating === undefined) {
          return null;
        }

        return {
          guestName,
          guestLocation:
            this.readString(record['guestLocation']) ??
            this.readString(record['location']) ??
            null,
          rating,
          comment,
        };
      })
      .filter((review): review is PropertyReview => review !== null);

    return reviews.length > 0 ? reviews : undefined;
  }

  private readNumber(value: unknown): number | undefined {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : undefined;
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
  }
}
