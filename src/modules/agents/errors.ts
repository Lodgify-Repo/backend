import { DomainErrorCode } from '@/common/domain/error';
import { HttpStatus } from '@nestjs/common';

export const AgentErrorCodes = {
  ...DomainErrorCode,
  AGENT_NOT_FOUND: 'AGENT_NOT_FOUND',
  AGENT_PROFILE_REQUIRED: 'AGENT_PROFILE_REQUIRED',
  BOOKING_NOT_FOUND: 'BOOKING_NOT_FOUND',
  REVIEW_NOT_ALLOWED: 'REVIEW_NOT_ALLOWED',
  REVIEW_ALREADY_EXISTS: 'REVIEW_ALREADY_EXISTS',
} as const;

export const AgentErrorMap: Record<string, HttpStatus> = {
  [AgentErrorCodes.AGENT_NOT_FOUND]: HttpStatus.NOT_FOUND,
  [AgentErrorCodes.AGENT_PROFILE_REQUIRED]: HttpStatus.BAD_REQUEST,
  [AgentErrorCodes.BOOKING_NOT_FOUND]: HttpStatus.NOT_FOUND,
  [AgentErrorCodes.REVIEW_NOT_ALLOWED]: HttpStatus.FORBIDDEN,
  [AgentErrorCodes.REVIEW_ALREADY_EXISTS]: HttpStatus.CONFLICT,
};
