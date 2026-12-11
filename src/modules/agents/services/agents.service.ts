import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '@/infra/database/prisma.service';
import { DomainError } from '@/common/domain/error';
import { AgentErrorCodes } from '../errors';
import { CreateAgentReviewDto } from '../dto/agents.dto';

@Injectable()
export class AgentsService {
  constructor(private readonly prisma: PrismaService) {}

  async getDirectory(requesterId?: string) {
    const includeContact =
      requesterId !== undefined && requesterId !== ''
        ? await this.hasOwnerCapability(requesterId)
        : false;

    const profiles = await this.prisma.agentProfile.findMany({
      select: {
        id: true,
        agencyType: true,
        organizationName: true,
        isVerified: true,
        specialties: true,
        areasServed: true,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            avatarUrl: true,
            city: true,
            state: true,
            ...(includeContact ? { email: true } : {}),
          },
        },
        reviews: { select: { rating: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return profiles.map((profile) => {
      const ratings = profile.reviews.map((review) => review.rating);
      const reviewCount = ratings.length;
      const rating =
        reviewCount > 0
          ? Math.round((ratings.reduce((sum, value) => sum + value, 0) / reviewCount) * 10) / 10
          : null;

      return {
        id: profile.id,
        firstName: profile.user.firstName,
        lastName: profile.user.lastName,
        avatarUrl: profile.user.avatarUrl,
        city: profile.user.city,
        state: profile.user.state,
        agencyType: profile.agencyType,
        organizationName: profile.organizationName,
        isVerified: profile.isVerified,
        specialties: profile.specialties,
        areasServed: profile.areasServed,
        rating,
        reviewCount,
        email: includeContact ? (profile.user.email ?? null) : null,
      };
    });
  }

  async getReviews(agentProfileId: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { id: agentProfileId },
      select: { id: true },
    });

    if (!profile) {
      throw new DomainError(AgentErrorCodes.AGENT_NOT_FOUND, 'Agent not found.');
    }

    const reviews = await this.prisma.agentReview.findMany({
      where: { agentId: agentProfileId },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        reviewer: { select: { firstName: true, lastName: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      reviewerName: `${review.reviewer.firstName} ${review.reviewer.lastName}`.trim(),
      reviewerAvatarUrl: review.reviewer.avatarUrl,
    }));
  }

  async createReview(reviewerId: string, agentProfileId: string, dto: CreateAgentReviewDto) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { id: agentProfileId },
      select: { id: true, userId: true },
    });

    if (!profile) {
      throw new DomainError(AgentErrorCodes.AGENT_NOT_FOUND, 'Agent not found.');
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: dto.bookingId },
      select: { id: true, guestId: true, propertyId: true, status: true },
    });

    if (!booking || booking.guestId !== reviewerId) {
      throw new DomainError(
        AgentErrorCodes.BOOKING_NOT_FOUND,
        'That booking could not be found on your account.',
      );
    }

    if (booking.status !== BookingStatus.COMPLETED) {
      throw new DomainError(
        AgentErrorCodes.REVIEW_NOT_ALLOWED,
        'You can only review an agent after a completed booking.',
      );
    }

    const existing = await this.prisma.agentReview.findUnique({
      where: { bookingId: booking.id },
      select: { id: true },
    });

    if (existing) {
      throw new DomainError(
        AgentErrorCodes.REVIEW_ALREADY_EXISTS,
        'You have already reviewed the agent for this booking.',
      );
    }

    const isLinked = await this.isAgentLinkedToProperty(profile.userId, booking.propertyId);
    if (!isLinked) {
      throw new DomainError(
        AgentErrorCodes.REVIEW_NOT_ALLOWED,
        'This agent is not linked to the property you booked.',
      );
    }

    const review = await this.prisma.agentReview.create({
      data: {
        agentId: profile.id,
        reviewerId,
        bookingId: booking.id,
        rating: dto.rating,
        comment: dto.comment?.trim() || null,
      },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        reviewer: { select: { firstName: true, lastName: true, avatarUrl: true } },
      },
    });

    return {
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      reviewerName: `${review.reviewer.firstName} ${review.reviewer.lastName}`.trim(),
      reviewerAvatarUrl: review.reviewer.avatarUrl,
    };
  }

  private async hasOwnerCapability(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { ownerProfile: { select: { id: true } } },
    });

    return Boolean(user?.ownerProfile);
  }

  private async isAgentLinkedToProperty(agentUserId: string, propertyId: string): Promise<boolean> {
    const authorization = await this.prisma.agentPropertyAuthorization.findFirst({
      where: {
        agentId: agentUserId,
        propertyId,
        status: { notIn: ['REVOKED', 'REJECTED'] },
      },
      select: { id: true },
    });

    if (authorization) {
      return true;
    }

    const ownedProperty = await this.prisma.property.findFirst({
      where: { id: propertyId, ownerId: agentUserId },
      select: { id: true },
    });

    return ownedProperty !== null;
  }
}
