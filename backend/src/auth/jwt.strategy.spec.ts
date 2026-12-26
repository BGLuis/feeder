import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let mockConfigService: { getOrThrow: jest.Mock };
  let userRepository: { findOne: jest.Mock };

  beforeEach(() => {
    mockConfigService = {
      getOrThrow: jest
        .fn()
        .mockReturnValue('test-jwt-secret-min-32-characters-long'),
    };
    userRepository = { findOne: jest.fn() };
    strategy = new JwtStrategy(
      mockConfigService as unknown as ConfigService,
      userRepository as unknown as Repository<User>,
    );
  });

  it('should be defined and initialized with secret from ConfigService', () => {
    expect(strategy).toBeDefined();
    expect(mockConfigService.getOrThrow).toHaveBeenCalledWith('JWT_SECRET');
  });

  it('takes the role from the database, so a demoted admin loses access before the token expires', async () => {
    userRepository.findOne.mockResolvedValueOnce({
      id: 'user-uuid-1234',
      email: 'current@example.com',
      role: 'user',
      name: 'Current Name',
    });

    const result = await strategy.validate({
      sub: 'user-uuid-1234',
      email: 'old@example.com',
      role: 'admin',
      name: 'Old Name',
    });

    expect(userRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-uuid-1234' } }),
    );
    expect(result).toEqual({
      id: 'user-uuid-1234',
      email: 'current@example.com',
      role: 'user',
      name: 'Current Name',
    });
  });

  it('rejects the token of an account that no longer exists', async () => {
    userRepository.findOne.mockResolvedValueOnce(null);

    await expect(strategy.validate({ sub: 'deleted-user' })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should throw UnauthorizedException when sub is missing', async () => {
    const invalidPayload = {
      email: 'user@example.com',
    };

    await expect(strategy.validate(invalidPayload)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(userRepository.findOne).not.toHaveBeenCalled();
  });
});
