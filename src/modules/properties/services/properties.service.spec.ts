import { Test, TestingModule } from '@nestjs/testing';
import { PropertiesService } from './properties.service';
import { PrismaService } from '@/infra/database/prisma.service';
import { GeocodingService } from '@/infra/geocoding/geocoding.service';
import { CommissionType, Prisma, PropertyAssignmentRole, PropertyCategory, PropertyStatus } from '@prisma/client';
import { PropertyErrorCodes } from '../errors';

describe('PropertiesService', () => {
  let service: PropertiesService;

  const mockPrisma = {
    ownerProfile: {
      findUnique: jest.fn(),
    },
    agentProfile: {
      findUnique: jest.fn(),
    },
    property: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    referralLead: {
      create: jest.fn(),
      groupBy: jest.fn(),
    },
    propertyAssignment: {
      upsert: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      delete: jest.fn(),
    },
    agentPropertyAuthorization: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockGeocoding = {
    geocode: jest.fn(),
    autocomplete: jest.fn(),
    getStaticMap: jest.fn(),
  };

  beforeEach(async () => {
    mockGeocoding.geocode.mockResolvedValue(null);
    mockGeocoding.getStaticMap.mockResolvedValue(null);
    mockPrisma.propertyAssignment.findMany.mockResolvedValue([]);
    mockPrisma.agentPropertyAuthorization.findMany.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PropertiesService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: GeocodingService, useValue: mockGeocoding },
      ],
    }).compile();

    service = module.get<PropertiesService>(PropertiesService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createProperty', () => {
    it('should create property when owner profile exists', async () => {
      mockPrisma.ownerProfile.findUnique.mockResolvedValue({ id: 'owner-prof-1' });
      mockPrisma.property.create.mockResolvedValue({ id: 'prop-1', title: 'Hotel Grand' });

      const result = await service.createProperty('owner-1', {
        title: 'Hotel Grand',
        category: PropertyCategory.HOTEL,
        price: 500,
      });

      expect(result.id).toBe('prop-1');
      expect(mockPrisma.property.create).toHaveBeenCalled();
    });

    it('geocodes the property location into metadata', async () => {
      mockPrisma.ownerProfile.findUnique.mockResolvedValue({ id: 'owner-prof-1' });
      mockPrisma.property.create.mockResolvedValue({ id: 'prop-1' });
      mockGeocoding.geocode.mockResolvedValue({
        latitude: 6.4281,
        longitude: 3.4219,
        formattedAddress: 'Victoria Island, Lagos, Nigeria',
      });

      await service.createProperty('owner-1', {
        title: 'Harbour View',
        category: PropertyCategory.SHORTLET,
        price: 500,
        address: '12 Admiralty Way',
        city: 'Lagos',
        state: 'Lagos',
        country: 'Nigeria',
      });

      expect(mockGeocoding.geocode).toHaveBeenCalledWith(
        '12 Admiralty Way',
        'Lagos',
        'Lagos',
        'Nigeria',
      );
      expect(mockPrisma.property.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: expect.objectContaining({
              address: '12 Admiralty Way',
              location: 'Victoria Island, Lagos, Nigeria',
              lat: 6.4281,
              lng: 3.4219,
            }),
          }),
        }),
      );
    });

    it('should throw DomainError when owner profile does not exist', async () => {
      mockPrisma.ownerProfile.findUnique.mockResolvedValue(null);

      await expect(
        service.createProperty('owner-1', {
          title: 'Hotel Grand',
          category: PropertyCategory.HOTEL,
          price: 500,
        }),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.OWNER_PROFILE_REQUIRED,
      });
    });
  });

  describe('sale listing documents', () => {
    const landTypes = [
      'C_OF_O',
      'DEED_OF_ASSIGNMENT',
      'SURVEY_PLAN',
      'GOVERNORS_CONSENT',
      'EXCISION_GAZETTE',
      'DEED_OF_CONVEYANCE',
      'TAX_CLEARANCE_CERTIFICATE',
    ];

    const documentsFor = (types: readonly string[]) =>
      types.map((type) => ({ type, url: `https://cdn.example.com/${type}.pdf` }));

    beforeEach(() => {
      mockPrisma.ownerProfile.findUnique.mockResolvedValue({ id: 'owner-prof-1' });
      mockPrisma.property.create.mockResolvedValue({ id: 'prop-sale' });
    });

    it('rejects a sale listing without a land or building choice', async () => {
      await expect(
        service.createProperty('owner-1', {
          title: 'Empty Lagoon Plot',
          category: PropertyCategory.SALE,
          price: 25_000_000,
        }),
      ).rejects.toMatchObject({ code: PropertyErrorCodes.VALIDATION_FAILED });

      expect(mockPrisma.property.create).not.toHaveBeenCalled();
    });

    it('rejects a land listing that is missing required documents', async () => {
      await expect(
        service.createProperty('owner-1', {
          title: 'Lekki Phase 1 Plot',
          category: PropertyCategory.SALE,
          price: 40_000_000,
          metadata: {
            propertyKind: 'LAND',
            documents: documentsFor(['C_OF_O']),
          },
        }),
      ).rejects.toMatchObject({ code: PropertyErrorCodes.VALIDATION_FAILED });

      expect(mockPrisma.property.create).not.toHaveBeenCalled();
    });

    it('creates a land listing once all seven documents are uploaded', async () => {
      await service.createProperty('owner-1', {
        title: 'Lekki Phase 1 Plot',
        category: PropertyCategory.SALE,
        price: 40_000_000,
        metadata: {
          propertyKind: 'LAND',
          documents: documentsFor(landTypes),
        },
      });

      expect(mockPrisma.property.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: expect.objectContaining({
              propertyKind: 'LAND',
              documents: expect.any(Array),
            }),
          }),
        }),
      );
    });

    it('requires the approved building plan for a building listing', async () => {
      await expect(
        service.createProperty('owner-1', {
          title: 'Ikoyi Duplex',
          category: PropertyCategory.SALE,
          price: 180_000_000,
          metadata: {
            propertyKind: 'BUILDING',
            documents: documentsFor(landTypes),
          },
        }),
      ).rejects.toMatchObject({ code: PropertyErrorCodes.VALIDATION_FAILED });

      expect(mockPrisma.property.create).not.toHaveBeenCalled();
    });

    it('rejects an update that drops the required sale documents', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-sale',
        ownerId: 'owner-1',
        category: PropertyCategory.SALE,
        status: PropertyStatus.AVAILABLE,
        metadata: null,
      });

      await expect(
        service.updateProperty('owner-1', 'prop-sale', {
          metadata: { propertyKind: 'LAND', documents: [] },
        }),
      ).rejects.toMatchObject({ code: PropertyErrorCodes.VALIDATION_FAILED });

      expect(mockPrisma.property.update).not.toHaveBeenCalled();
    });
  });

  describe('recordReferralLead', () => {
    it('records a lead when the referrer is an agent', async () => {
      mockPrisma.property.findUnique.mockResolvedValue({ id: 'prop-1' });
      mockPrisma.user.findFirst.mockResolvedValue({ id: 'agent-1' });
      mockPrisma.referralLead.create.mockResolvedValue({ id: 'lead-1' });

      const result = await service.recordReferralLead('prop-1', {
        ref: 'agent-1',
        visitorKey: 'visitor-abc-123',
      });

      expect(result).toEqual({ recorded: true });
      expect(mockPrisma.referralLead.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          propertyId: 'prop-1',
          agentId: 'agent-1',
          visitorKey: 'visitor-abc-123',
          visitDay: expect.any(Date),
        }),
      });
    });

    it('does not double count the same visitor on the same day', async () => {
      mockPrisma.property.findUnique.mockResolvedValue({ id: 'prop-1' });
      mockPrisma.user.findFirst.mockResolvedValue({ id: 'agent-1' });
      mockPrisma.referralLead.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint', {
          code: 'P1002',
          clientVersion: '6.4.1',
        }),
      );

      const result = await service.recordReferralLead('prop-1', {
        ref: 'agent-1',
        visitorKey: 'visitor-abc-123',
      });

      expect(result).toEqual({ recorded: false });
    });

    it('rejects a referral link that does not belong to an agent', async () => {
      mockPrisma.property.findUnique.mockResolvedValue({ id: 'prop-1' });
      mockPrisma.user.findFirst.mockResolvedValue(null);

      await expect(
        service.recordReferralLead('prop-1', {
          ref: 'not-an-agent',
          visitorKey: 'visitor-abc-123',
        }),
      ).rejects.toMatchObject({ code: PropertyErrorCodes.VALIDATION_FAILED });

      expect(mockPrisma.referralLead.create).not.toHaveBeenCalled();
    });
  });

  describe('getAgentReferralLeads', () => {
    it('returns lead counts grouped by property', async () => {
      mockPrisma.referralLead.groupBy.mockResolvedValue([
        { propertyId: 'prop-1', _count: { _all: 4 } },
        { propertyId: 'prop-2', _count: { _all: 1 } },
      ]);

      const result = await service.getAgentReferralLeads('agent-1');

      expect(result).toEqual([
        { propertyId: 'prop-1', leads: 4 },
        { propertyId: 'prop-2', leads: 1 },
      ]);
      expect(mockPrisma.referralLead.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { agentId: 'agent-1' } }),
      );
    });
  });

  describe('assignStaff', () => {
    it('should assign a branch manager to a property', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.HOTEL,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'mgr-1',
        email: 'mgr@hotel.com',
        parentId: 'owner-1',
      });
      mockPrisma.propertyAssignment.upsert.mockResolvedValue({
        id: 'assign-1',
        propertyId: 'prop-1',
        userId: 'mgr-1',
        role: PropertyAssignmentRole.MANAGER,
      });

      const result = await service.assignStaff('owner-1', 'prop-1', {
        userId: 'mgr-1',
        role: PropertyAssignmentRole.MANAGER,
        permissions: ['MANAGE_OPERATIONS'],
      });

      expect(result.id).toBe('assign-1');
      expect(mockPrisma.propertyAssignment.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            propertyId_userId_role: {
              propertyId: 'prop-1',
              userId: 'mgr-1',
              role: PropertyAssignmentRole.MANAGER,
            },
          },
        }),
      );
    });

    it('should assign a team member with agent access to the same property', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.HOTEL,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'agent-1',
        email: 'agent@broker.com',
        parentId: 'owner-1',
        agentProfile: { id: 'ap-1' },
      });
      mockPrisma.propertyAssignment.upsert.mockResolvedValue({
        id: 'assign-2',
        propertyId: 'prop-1',
        userId: 'agent-1',
        role: PropertyAssignmentRole.AGENT,
      });

      const result = await service.assignStaff('owner-1', 'prop-1', {
        email: 'agent@broker.com',
        role: PropertyAssignmentRole.AGENT,
      });

      expect(result.id).toBe('assign-2');
    });

    it('should throw DomainError if property not owned by user', async () => {
      mockPrisma.property.findFirst.mockResolvedValue(null);

      await expect(
        service.assignStaff('owner-1', 'prop-1', {
          userId: 'mgr-1',
          role: PropertyAssignmentRole.MANAGER,
        }),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.PROPERTY_NOT_FOUND,
      });
    });

    it('should reject staff assignment for a user who is not a team member', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.HOTEL,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'external-agent-1',
        email: 'agent@broker.com',
        parentId: null,
        agentProfile: { id: 'ap-1' },
      });

      await expect(
        service.assignStaff('owner-1', 'prop-1', {
          email: 'agent@broker.com',
          role: PropertyAssignmentRole.AGENT,
        }),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.NOT_TEAM_MEMBER,
      });
      expect(mockPrisma.propertyAssignment.upsert).not.toHaveBeenCalled();
    });

    it('should reject a second operator on a non-hotel property', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.SHORTLET,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'agent-1',
        email: 'agent@broker.com',
        parentId: 'owner-1',
        agentProfile: { id: 'ap-1' },
      });
      mockPrisma.propertyAssignment.findMany.mockResolvedValue([{ userId: 'mgr-1', role: 'MANAGER' }]);

      await expect(
        service.assignStaff('owner-1', 'prop-1', {
          userId: 'agent-1',
          role: PropertyAssignmentRole.AGENT,
        }),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.SINGLE_OPERATOR_LIMIT,
      });
      expect(mockPrisma.propertyAssignment.upsert).not.toHaveBeenCalled();
    });

    it('should allow multiple operators on a hotel property', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.HOTEL,
      });
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'agent-1',
        email: 'agent@broker.com',
        parentId: 'owner-1',
        agentProfile: { id: 'ap-1' },
      });
      mockPrisma.propertyAssignment.findMany.mockResolvedValue([{ userId: 'mgr-1', role: 'MANAGER' }]);
      mockPrisma.propertyAssignment.upsert.mockResolvedValue({
        id: 'assign-2',
        propertyId: 'prop-1',
        userId: 'agent-1',
        role: PropertyAssignmentRole.AGENT,
      });

      const result = await service.assignStaff('owner-1', 'prop-1', {
        userId: 'agent-1',
        role: PropertyAssignmentRole.AGENT,
      });

      expect(result.id).toBe('assign-2');
      expect(mockPrisma.propertyAssignment.upsert).toHaveBeenCalled();
    });
  });

  describe('authorizeAgent', () => {
    it('should reject a second operator on a non-hotel property', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.RENTAL,
      });
      mockPrisma.agentProfile.findUnique.mockResolvedValue({ id: 'ap-1' });
      mockPrisma.propertyAssignment.findMany.mockResolvedValue([{ userId: 'mgr-1', role: 'MANAGER' }]);

      await expect(
        service.authorizeAgent('owner-1', 'prop-1', {
          agentId: 'agent-1',
          commissionType: CommissionType.PERCENTAGE,
          commissionValue: 10,
        }),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.SINGLE_OPERATOR_LIMIT,
      });
      expect(mockPrisma.agentPropertyAuthorization.create).not.toHaveBeenCalled();
    });

    it('should allow multiple external agents on a hotel property', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.HOTEL,
      });
      mockPrisma.agentProfile.findUnique.mockResolvedValue({ id: 'ap-1' });
      mockPrisma.agentPropertyAuthorization.findMany.mockResolvedValue([{ agentId: 'agent-1' }]);
      mockPrisma.agentPropertyAuthorization.create.mockResolvedValue({
        id: 'auth-2',
        propertyId: 'prop-1',
        agentId: 'agent-2',
      });

      const result = await service.authorizeAgent('owner-1', 'prop-1', {
        agentId: 'agent-2',
        commissionType: CommissionType.PERCENTAGE,
        commissionValue: 10,
      });

      expect(result.id).toBe('auth-2');
      expect(mockPrisma.agentPropertyAuthorization.create).toHaveBeenCalled();
    });
  });

  describe('unassignStaff', () => {
    it('should delete assignment when owned by user', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        category: PropertyCategory.HOTEL,
      });
      mockPrisma.propertyAssignment.findFirst.mockResolvedValue({ id: 'assign-1' });
      mockPrisma.propertyAssignment.delete.mockResolvedValue({ id: 'assign-1' });

      const result = await service.unassignStaff('owner-1', 'prop-1', 'assign-1');
      expect(result.success).toBe(true);
      expect(mockPrisma.propertyAssignment.delete).toHaveBeenCalledWith({ where: { id: 'assign-1' } });
    });
  });

  describe('getStaffAssignments', () => {
    it('should return properties assigned to a manager or agent', async () => {
      mockPrisma.propertyAssignment.findMany.mockResolvedValue([
        { id: 'assign-1', property: { id: 'prop-1', title: 'Hotel Grand' } },
      ]);

      const result = await service.getStaffAssignments('user-1');
      expect(result).toHaveLength(1);
      expect(result[0].property.title).toBe('Hotel Grand');
    });
  });

  describe('getPropertyDetails', () => {
    it('should return per-property description, images, amenities and reviews', async () => {
      mockPrisma.property.findUnique.mockResolvedValue({
        id: 'prop-1',
        title: 'Metropolitan Haven',
        category: PropertyCategory.HOTEL,
        status: PropertyStatus.AVAILABLE,
        price: 280,
        metadata: {
          location: 'Bali, Indonesia',
          description: 'A serene escape surrounded by rice terraces.',
          images: ['https://example.com/one.jpg', 'https://example.com/two.jpg'],
          amenities: ['2 Bedrooms', 'Wi-Fi', 'City View'],
          bathrooms: 1,
          rating: 4.8,
          minNights: 2,
          maxNights: 14,
          reviews: [
            {
              guestName: 'Emma J.',
              guestLocation: 'Sydney, Australia',
              rating: 5,
              comment: 'A perfect getaway.',
            },
          ],
        },
      });

      const result = await service.getPropertyDetails('prop-1');

      expect(result.title).toBe('Metropolitan Haven');
      expect(result.description).toBe('A serene escape surrounded by rice terraces.');
      expect(result.images).toEqual([
        'https://example.com/one.jpg',
        'https://example.com/two.jpg',
      ]);
      expect(result.amenities).toEqual(['2 Bedrooms', 'Wi-Fi', 'City View']);
      expect(result.reviews).toHaveLength(1);
      expect(result.minNights).toBe(2);
      expect(result.maxNights).toBe(14);
    });

    it('should fall back to the cover image when no gallery is configured', async () => {
      mockPrisma.property.findUnique.mockResolvedValue({
        id: 'prop-2',
        title: 'Lakeside Cabin',
        category: PropertyCategory.SHORTLET,
        status: PropertyStatus.AVAILABLE,
        price: 150,
        metadata: {
          imageUrl: 'https://example.com/cover.jpg',
        },
      });

      const result = await service.getPropertyDetails('prop-2');

      expect(result.images).toEqual(['https://example.com/cover.jpg']);
      expect(result.imageUrl).toBe('https://example.com/cover.jpg');
      expect(result.description).toBeNull();
      expect(result.reviews).toEqual([]);
    });

    it('should throw DomainError when the property does not exist', async () => {
      mockPrisma.property.findUnique.mockResolvedValue(null);

      await expect(
        service.getPropertyDetails('missing'),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.PROPERTY_NOT_FOUND,
      });
    });
  });

  describe('getPropertyMapImage', () => {
    it('returns the static map for a located property', async () => {
      const image = Buffer.from('property-map');
      mockPrisma.property.findUnique.mockResolvedValue({
        metadata: { location: 'Victoria Island, Lagos', lat: 6.4281, lng: 3.4219 },
      });
      mockGeocoding.getStaticMap.mockResolvedValue(image);

      await expect(service.getPropertyMapImage('prop-1')).resolves.toEqual(image);
      expect(mockGeocoding.getStaticMap).toHaveBeenCalledWith(6.4281, 3.4219);
    });

    it('rejects when the property has no mapped coordinates', async () => {
      mockPrisma.property.findUnique.mockResolvedValue({
        metadata: { location: 'Lagos' },
      });

      await expect(service.getPropertyMapImage('prop-1')).rejects.toMatchObject({
        code: PropertyErrorCodes.PROPERTY_LOCATION_NOT_FOUND,
      });
    });
  });

  describe('searchProperties', () => {
    it('returns the first gallery image when no cover image is stored', async () => {
      mockPrisma.property.findMany.mockResolvedValue([
        {
          id: 'prop-1',
          title: 'Adolf Hitler Memorial Guest House',
          category: PropertyCategory.HOTEL,
          status: PropertyStatus.AVAILABLE,
          price: 450,
          metadata: {
            location: 'Port Harcourt, Rivers',
            images: [
              'https://example.com/one.jpg',
              'https://example.com/two.jpg',
            ],
          },
        },
      ]);

      const result = await service.searchProperties({});

      expect(result.total).toBe(1);
      expect(result.results[0]?.imageUrl).toBe('https://example.com/one.jpg');
    });

    it('prefers the stored cover image over the gallery', async () => {
      mockPrisma.property.findMany.mockResolvedValue([
        {
          id: 'prop-2',
          title: 'Lakeside Cabin',
          category: PropertyCategory.SHORTLET,
          status: PropertyStatus.AVAILABLE,
          price: 150,
          metadata: {
            imageUrl: 'https://example.com/cover.jpg',
            images: ['https://example.com/one.jpg'],
          },
        },
      ]);

      const result = await service.searchProperties({});

      expect(result.results[0]?.imageUrl).toBe('https://example.com/cover.jpg');
    });

    it('returns a null cover image when the property has no images', async () => {
      mockPrisma.property.findMany.mockResolvedValue([
        {
          id: 'prop-3',
          title: 'Bare Listing',
          category: PropertyCategory.RENTAL,
          status: PropertyStatus.AVAILABLE,
          price: 90,
          metadata: { location: 'Lagos' },
        },
      ]);

      const result = await service.searchProperties({});

      expect(result.results[0]?.imageUrl).toBeNull();
    });
  });

  describe('updateProperty', () => {
    it('should merge details-page fields into existing metadata', async () => {
      mockPrisma.property.findFirst.mockResolvedValue({
        id: 'prop-1',
        ownerId: 'owner-1',
        metadata: {
          location: 'Lekki Phase 1, Lagos',
          imageUrl: 'https://example.com/cover.jpg',
          type: 'house',
        },
      });
      mockPrisma.property.update.mockResolvedValue({ id: 'prop-1' });

      await service.updateProperty('owner-1', 'prop-1', {
        description: 'A bright family home with a private garden.',
        images: [
          'https://example.com/living-room.jpg',
          'https://example.com/garden.jpg',
        ],
        amenities: ['Wi-Fi', 'Parking', 'Garden'],
      });

      expect(mockPrisma.property.update).toHaveBeenCalledWith({
        where: { id: 'prop-1' },
        data: {
          metadata: {
            location: 'Lekki Phase 1, Lagos',
            imageUrl: 'https://example.com/living-room.jpg',
            type: 'house',
            description: 'A bright family home with a private garden.',
            images: [
              'https://example.com/living-room.jpg',
              'https://example.com/garden.jpg',
            ],
            amenities: ['Wi-Fi', 'Parking', 'Garden'],
          },
        },
      });
    });

    it('should reject updates for properties the user does not own', async () => {
      mockPrisma.property.findFirst.mockResolvedValue(null);

      await expect(
        service.updateProperty('owner-1', 'prop-1', { price: 100 }),
      ).rejects.toMatchObject({
        code: PropertyErrorCodes.PROPERTY_NOT_FOUND,
      });
    });
  });
});
