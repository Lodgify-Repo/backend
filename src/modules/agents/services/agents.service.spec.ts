import { Test, TestingModule } from '@nestjs/testing';
import { BookingStatus } from '@prisma/client';
import { AgentsService } from './agents.service';
import { PrismaService } from '@/infra/database/prisma.service';
import { AgentErrorCodes } from '../errors';

describe('AgentsService', () => {
  let service: AgentsService;

  const mockPrisma = {
    agentProfile: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    agentReview: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    booking: {
      findUnique: jest.fn(),
    },
    agentPropertyAuthorization: {
      findFirst: jest.fn(),
    },
    property: {
      findFirst: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AgentsService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<AgentsService>(AgentsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getDirectory', () => {
    it('returns agents with verified flags, specialties, and average ratings', async () => {
      mockPrisma.agentProfile.findMany.mockResolvedValue([
        {
          id: 'profile-1',
          agencyType: 'INDIVIDUAL',
          organizationName: null,
          isVerified: true,
          specialties: ['Land sales'],
          areasServed: ['Lekki'],
          user: {
            id: 'agent-1',
            firstName: 'Ted',
            lastName: 'Lasso',
            avatarUrl: null,
            city: 'Lagos',
            state: 'Lagos',
          },
          reviews: [{ rating: 5 }, { rating: 4 }],
        },
        {
          id: 'profile-2',
          agencyType: 'ORGANIZATION',
          organizationName: 'Lasso Partners',
          isVerified: false,
          specialties: [],
          areasServed: [],
          user: {
            id: 'agent-2',
            firstName: 'Roy',
            lastName: 'Kent',
            avatarUrl: null,
            city: null,
            state: null,
          },
          reviews: [],
        },
      ]);

      const result = await service.getDirectory();

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual(
        expect.objectContaining({
          id: 'profile-1',
          firstName: 'Ted',
          lastName: 'Lasso',
          isVerified: true,
          specialties: ['Land sales'],
          areasServed: ['Lekki'],
          rating: 4.5,
          reviewCount: 2,
        }),
      );
      expect(result[1]).toEqual(
        expect.objectContaining({
          id: 'profile-2',
          isVerified: false,
          rating: null,
          reviewCount: 0,
        }),
      );
    });
  });

  describe('getReviews', () => {
    it('throws when the agent profile does not exist', async () => {
      mockPrisma.agentProfile.findUnique.mockResolvedValue(null);

      await expect(service.getReviews('missing')).rejects.toMatchObject({
        code: AgentErrorCodes.AGENT_NOT_FOUND,
      });
    });

    it('maps reviewer names onto each review', async () => {
      mockPrisma.agentProfile.findUnique.mockResolvedValue({ id: 'profile-1' });
      mockPrisma.agentReview.findMany.mockResolvedValue([
        {
          id: 'review-1',
          rating: 5,
          comment: 'Smooth transaction',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          reviewer: { firstName: 'Jane', lastName: 'Doe', avatarUrl: null },
        },
      ]);

      const result = await service.getReviews('profile-1');

      expect(result).toEqual([
        expect.objectContaining({
          id: 'review-1',
          rating: 5,
          reviewerName: 'Jane Doe',
        }),
      ]);
    });
  });

  describe('createReview', () => {
    const completedBooking = {
      id: 'booking-1',
      guestId: 'guest-1',
      propertyId: 'property-1',
      status: BookingStatus.COMPLETED,
    };

    beforeEach(() => {
      mockPrisma.agentProfile.findUnique.mockResolvedValue({
        id: 'profile-1',
        userId: 'agent-1',
      });
      mockPrisma.booking.findUnique.mockResolvedValue(completedBooking);
      mockPrisma.agentReview.findUnique.mockResolvedValue(null);
      mockPrisma.agentPropertyAuthorization.findFirst.mockResolvedValue({ id: 'auth-1' });
      mockPrisma.property.findFirst.mockResolvedValue(null);
      mockPrisma.agentReview.create.mockResolvedValue({
        id: 'review-1',
        rating: 5,
        comment: 'Great agent',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        reviewer: { firstName: 'Jane', lastName: 'Doe', avatarUrl: null },
      });
    });

    it('rejects a review before the booking is completed', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({
        ...completedBooking,
        status: BookingStatus.CONFIRMED,
      });

      await expect(
        service.createReview('guest-1', 'profile-1', { bookingId: 'booking-1', rating: 5 }),
      ).rejects.toMatchObject({ code: AgentErrorCodes.REVIEW_NOT_ALLOWED });

      expect(mockPrisma.agentReview.create).not.toHaveBeenCalled();
    });

    it('rejects a review for an agent that is not linked to the property', async () => {
      mockPrisma.agentPropertyAuthorization.findFirst.mockResolvedValue(null);

      await expect(
        service.createReview('guest-1', 'profile-1', { bookingId: 'booking-1', rating: 5 }),
      ).rejects.toMatchObject({ code: AgentErrorCodes.REVIEW_NOT_ALLOWED });
    });

    it('rejects a second review for the same booking', async () => {
      mockPrisma.agentReview.findUnique.mockResolvedValue({ id: 'review-1' });

      await expect(
        service.createReview('guest-1', 'profile-1', { bookingId: 'booking-1', rating: 5 }),
      ).rejects.toMatchObject({ code: AgentErrorCodes.REVIEW_ALREADY_EXISTS });
    });

    it('rejects a booking that belongs to another guest', async () => {
      mockPrisma.booking.findUnique.mockResolvedValue({
        ...completedBooking,
        guestId: 'someone-else',
      });

      await expect(
        service.createReview('guest-1', 'profile-1', { bookingId: 'booking-1', rating: 5 }),
      ).rejects.toMatchObject({ code: AgentErrorCodes.BOOKING_NOT_FOUND });
    });

    it('creates the review when everything checks out', async () => {
      const result = await service.createReview('guest-1', 'profile-1', {
        bookingId: 'booking-1',
        rating: 5,
        comment: 'Great agent',
      });

      expect(result).toEqual(
        expect.objectContaining({
          id: 'review-1',
          rating: 5,
          reviewerName: 'Jane Doe',
        }),
      );
      expect(mockPrisma.agentReview.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            agentId: 'profile-1',
            reviewerId: 'guest-1',
            bookingId: 'booking-1',
            rating: 5,
          }),
        }),
      );
    });

    it('allows the property owner to review the agent', async () => {
      mockPrisma.agentPropertyAuthorization.findFirst.mockResolvedValue(null);
      mockPrisma.property.findFirst.mockResolvedValue({ id: 'property-1' });

      await expect(
        service.createReview('guest-1', 'profile-1', { bookingId: 'booking-1', rating: 4 }),
      ).resolves.toEqual(expect.objectContaining({ id: 'review-1' }));
    });
  });

  describe('getDirectory contact visibility', () => {
    const directoryProfile = {
      id: 'profile-1',
      agencyType: 'INDIVIDUAL',
      organizationName: null,
      isVerified: true,
      specialties: [],
      areasServed: [],
      user: {
        id: 'agent-1',
        firstName: 'Ted',
        lastName: 'Lasso',
        avatarUrl: null,
        city: 'Lagos',
        state: 'Lagos',
        email: 'ted@example.com',
      },
      reviews: [],
    };

    beforeEach(() => {
      mockPrisma.agentProfile.findMany.mockResolvedValue([directoryProfile]);
    });

    it('omits contact emails for anonymous visitors', async () => {
      const result = await service.getDirectory();

      expect(result[0].email).toBeNull();
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('includes contact emails for a signed-in owner', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ ownerProfile: { id: 'owner-1' } });

      const result = await service.getDirectory('owner-1');

      expect(result[0].email).toBe('ted@example.com');
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'owner-1' } }),
      );
    });

    it('omits contact emails for a signed-in non-owner', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ ownerProfile: null });

      const result = await service.getDirectory('customer-1');

      expect(result[0].email).toBeNull();
    });
  });
});
