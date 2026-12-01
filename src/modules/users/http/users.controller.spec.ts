import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from '../services/users.service';
import { Role } from '@prisma/client';

import { PrismaService } from '@/infra/database/prisma.service';

describe('UsersController', () => {
  let controller: UsersController;
  let usersService: UsersService;

  const mockUsersService = {
    getProfile: jest.fn(),
    getLocationMap: jest.fn(),
    autocompleteLocation: jest.fn(),
    updateProfile: jest.fn(),
    uploadAvatar: jest.fn(),
    deleteAccount: jest.fn(),
    inviteSubAccount: jest.fn(),
    getSubAccounts: jest.fn(),
    setSubAccountStatus: jest.fn(),
    removeSubAccount: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: UsersService, useValue: mockUsersService },
        { provide: PrismaService, useValue: {} },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
    usersService = module.get<UsersService>(UsersService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getProfile', () => {
    it('should return user profile', async () => {
      const req = { user: { id: '1' } };
      mockUsersService.getProfile.mockResolvedValue({ id: '1', email: 'test@test.com' });

      const result = await controller.getProfile(req);
      expect(result.id).toBe('1');
    });
  });

  describe('updateProfile', () => {
    it('should update and return user profile', async () => {
      const req = { user: { id: '1' } };
      const dto = { phone: '+2348012345678' };
      mockUsersService.updateProfile.mockResolvedValue({ id: '1', ...dto });

      const result = await controller.updateProfile(req, dto);
      expect(result.phone).toBe('+2348012345678');
    });
  });

  describe('deleteAccount', () => {
    it('should call usersService.deleteAccount', async () => {
      const req = { user: { id: '1' } };
      mockUsersService.deleteAccount.mockResolvedValue({ success: true });

      const result = await controller.deleteAccount(req);
      expect(result).toEqual({ success: true });
    });
  });

  describe('uploadAvatar', () => {
    it('should upload the avatar for the current user', async () => {
      const req = { user: { id: '1' } };
      const file = {
        buffer: Buffer.from('avatar'),
        mimetype: 'image/png',
        size: 6,
      };
      const avatarUrl =
        'https://res.cloudinary.com/test-cloud/image/upload/v1712345678/lodgify/avatars/avatar.png';

      mockUsersService.uploadAvatar.mockResolvedValue({
        id: '1',
        avatarUrl,
      });

      const result = await controller.uploadAvatar(req, file);

      expect(result.avatarUrl).toBe(avatarUrl);
      expect(mockUsersService.uploadAvatar).toHaveBeenCalledWith('1', file);
    });

    it('should reject a missing avatar', async () => {
      const req = { user: { id: '1' } };

      await expect(controller.uploadAvatar(req)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('inviteSubAccount', () => {
    it('should call usersService.inviteSubAccount', async () => {
      const req = { user: { id: 'parent-1' } };
      const dto = { email: 'staff@test.com', role: Role.MANAGER };
      mockUsersService.inviteSubAccount.mockResolvedValue({ id: 'inv-1' });

      const result = await controller.inviteSubAccount(req, dto);
      expect(result.id).toBe('inv-1');
    });
  });

  describe('getSubAccounts', () => {
    it('should return list of sub-accounts', async () => {
      const req = { user: { id: 'parent-1' } };
      mockUsersService.getSubAccounts.mockResolvedValue([{ id: '2' }]);

      const result = await controller.getSubAccounts(req);
      expect(result).toHaveLength(1);
    });
  });

  describe('setSubAccountStatus', () => {
    it('should update status', async () => {
      const req = { user: { id: 'parent-1' } };
      mockUsersService.setSubAccountStatus.mockResolvedValue({ id: '2', isActive: false });

      const result = await controller.setSubAccountStatus(req, '2', false);
      expect(result.isActive).toBe(false);
    });
  });

  describe('removeSubAccount', () => {
    it('should remove sub-account', async () => {
      const req = { user: { id: 'parent-1' } };
      mockUsersService.removeSubAccount.mockResolvedValue({ id: '2', parentId: null });

      const result = await controller.removeSubAccount(req, '2');
      expect(result.parentId).toBeNull();
    });
  });
});
