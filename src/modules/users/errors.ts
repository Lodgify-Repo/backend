import { DomainErrorCode } from '@/common/domain/error';
import { HttpStatus } from '@nestjs/common';

export const UserErrorCodes = {
  ...DomainErrorCode,
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  INVALID_PROFILE_DATA: 'INVALID_PROFILE_DATA',
  PROFILE_ALREADY_EXISTS: 'PROFILE_ALREADY_EXISTS',
  ONBOARDING_ALREADY_COMPLETED: 'ONBOARDING_ALREADY_COMPLETED',
  LOCATION_NOT_FOUND: 'LOCATION_NOT_FOUND',
  LOCATION_MAP_UNAVAILABLE: 'LOCATION_MAP_UNAVAILABLE',
} as const;

export const UserErrorMap: Record<string, HttpStatus> = {
  [UserErrorCodes.USER_NOT_FOUND]: HttpStatus.NOT_FOUND,
  [UserErrorCodes.INVALID_PROFILE_DATA]: HttpStatus.BAD_REQUEST,
  [UserErrorCodes.PROFILE_ALREADY_EXISTS]: HttpStatus.CONFLICT,
  [UserErrorCodes.ONBOARDING_ALREADY_COMPLETED]: HttpStatus.CONFLICT,
  [UserErrorCodes.LOCATION_NOT_FOUND]: HttpStatus.NOT_FOUND,
  [UserErrorCodes.LOCATION_MAP_UNAVAILABLE]: HttpStatus.SERVICE_UNAVAILABLE,
};
