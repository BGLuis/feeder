import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { AuthService } from './auth.service';
import { User } from './entities/user.entity';
import { UserCredential } from './entities/user-credential.entity';

const redisMock = {
  set: jest.fn(),
  get: jest.fn(),
  del: jest.fn(),
  quit: jest.fn(),
};
jest.mock('ioredis', () => jest.fn().mockImplementation(() => redisMock));

jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));

jest.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: jest.fn(),
  generateRegistrationOptions: jest.fn(),
  verifyAuthenticationResponse: jest.fn(),
  verifyRegistrationResponse: jest.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;
  let userRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
    update: jest.Mock;
    manager: { transaction: jest.Mock };
  };
  let credentialRepository: {
    find: jest.Mock;
    findOne: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
  };
  let jwtService: { sign: jest.Mock };

  beforeEach(async () => {
    userRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
      manager: { transaction: jest.fn() },
    };
    credentialRepository = {
      find: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
      delete: jest.fn(),
    };
    jwtService = { sign: jest.fn().mockReturnValue('token') };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: userRepository },
        {
          provide: getRepositoryToken(UserCredential),
          useValue: credentialRepository,
        },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    redisMock.get.mockReset();
  });

  describe('register', () => {
    it('rejects a duplicate email', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'a@b.com',
      });
      await expect(
        service.register('a@b.com', 'longpassword1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('hashes the password with cost 12 and normalizes the email', async () => {
      userRepository.findOne.mockResolvedValueOnce(null);
      (bcrypt.hash as jest.Mock).mockResolvedValueOnce('hashed');

      await service.register('  User@Example.COM ', 'longpassword1');

      expect(bcrypt.hash).toHaveBeenCalledWith('longpassword1', 12);
      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'user@example.com',
          password: 'hashed',
        }),
      );
    });
  });

  describe('login', () => {
    it('rejects an account that has no password (passkey-only) even with a matching dummy compare', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'p@b.com',
        password: null,
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(service.login('p@b.com', 'whatever')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('runs a bcrypt comparison even when the user does not exist', async () => {
      userRepository.findOne.mockResolvedValueOnce(null);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(service.login('missing@b.com', 'x')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(bcrypt.compare).toHaveBeenCalled();
    });

    it('rejects a wrong password', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'a@b.com',
        password: 'hash',
      });
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);
      await expect(service.login('a@b.com', 'nope')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('issues a token with sub/email/name/role on success', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'a@b.com',
        password: 'hash',
        name: 'A',
        role: 'user',
      });
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);

      const result = await service.login('A@B.com', 'right');

      expect(result.access_token).toBe('token');
      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: '1',
        email: 'a@b.com',
        name: 'A',
        role: 'user',
      });
    });
  });

  describe('generatePasskeyOptions', () => {
    beforeEach(() => {
      (generateAuthenticationOptions as jest.Mock).mockResolvedValue({
        challenge: 'login-challenge',
      });
    });

    it('offers only sign-in options for an existing account, never registration', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'victim@b.com',
        credentials: [{ credentialID: 'victim-cred' }],
      });

      await service.generatePasskeyOptions('victim@b.com');

      expect(generateRegistrationOptions).not.toHaveBeenCalled();
      expect(generateAuthenticationOptions).toHaveBeenCalledWith(
        expect.objectContaining({
          allowCredentials: [{ id: 'victim-cred' }],
        }),
      );
    });

    it('does not create an account for an unknown email', async () => {
      userRepository.findOne.mockResolvedValueOnce(null);

      await service.generatePasskeyOptions('nobody@b.com');

      expect(userRepository.save).not.toHaveBeenCalled();
      expect(generateRegistrationOptions).not.toHaveBeenCalled();
      expect(generateAuthenticationOptions).toHaveBeenCalledWith(
        expect.objectContaining({ allowCredentials: [] }),
      );
      expect(redisMock.set).toHaveBeenCalledWith(
        'webauthn_challenge:login-challenge',
        JSON.stringify({ email: 'nobody@b.com' }),
        'EX',
        300,
      );
    });

    it('generates discoverable options with empty allowCredentials when email is omitted', async () => {
      await service.generatePasskeyOptions();

      expect(userRepository.findOne).not.toHaveBeenCalled();
      expect(generateAuthenticationOptions).toHaveBeenCalledWith(
        expect.objectContaining({ allowCredentials: [] }),
      );
      expect(redisMock.set).toHaveBeenCalledWith(
        'webauthn_challenge:login-challenge',
        JSON.stringify({ email: null }),
        'EX',
        300,
      );
    });
  });

  describe('generatePasskeyRegistrationOptions', () => {
    beforeEach(() => {
      (generateRegistrationOptions as jest.Mock).mockResolvedValue({
        challenge: 'registration-challenge',
      });
    });

    it('builds options for the session user and excludes their existing passkeys', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: 'user-1',
        email: 'a@b.com',
        credentials: [{ credentialID: 'existing-cred' }],
      });

      await service.generatePasskeyRegistrationOptions('user-1');

      expect(userRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'user-1' } }),
      );
      expect(generateRegistrationOptions).toHaveBeenCalledWith(
        expect.objectContaining({
          userID: new Uint8Array(Buffer.from('user-1', 'utf8')),
          userName: 'a@b.com',
          excludeCredentials: [{ id: 'existing-cred' }],
          authenticatorSelection: expect.objectContaining({
            residentKey: 'required',
            userVerification: 'required',
          }),
        }),
      );
    });

    it('stores the challenge apart from sign-in challenges, keyed by user id', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: 'user-1',
        email: 'a@b.com',
        credentials: [],
      });

      await service.generatePasskeyRegistrationOptions('user-1');

      expect(redisMock.set).toHaveBeenCalledWith(
        'webauthn_registration_challenge:user-1',
        'registration-challenge',
        'EX',
        300,
      );
    });

    it('rejects a token whose user no longer exists', async () => {
      userRepository.findOne.mockResolvedValueOnce(null);

      await expect(
        service.generatePasskeyRegistrationOptions('gone'),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('verifyPasskeyRegistration', () => {
    const user = { id: 'user-1', email: 'a@b.com', credentials: [] };

    it('attaches a verified passkey to the session user without issuing a token', async () => {
      userRepository.findOne.mockResolvedValueOnce(user);
      redisMock.get.mockResolvedValueOnce('registration-challenge');
      (verifyRegistrationResponse as jest.Mock).mockResolvedValueOnce({
        verified: true,
        registrationInfo: {
          credential: {
            id: 'new-cred',
            publicKey: new Uint8Array([1, 2]),
            counter: 0,
            transports: ['internal', 'hybrid'],
          },
        },
      });

      const result = await service.verifyPasskeyRegistration('user-1', {
        response: { attestationObject: 'x' },
      });

      expect(redisMock.get).toHaveBeenCalledWith(
        'webauthn_registration_challenge:user-1',
      );
      expect(credentialRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          user,
          credentialID: 'new-cred',
          transports: ['internal', 'hybrid'],
          webAuthnUserID: 'user-1',
        }),
      );
      expect(result).toEqual({ verified: true });
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('stores nothing when the attestation does not verify, and consumes the challenge', async () => {
      userRepository.findOne.mockResolvedValueOnce(user);
      redisMock.get.mockResolvedValueOnce('registration-challenge');
      (verifyRegistrationResponse as jest.Mock).mockResolvedValueOnce({
        verified: false,
      });

      await expect(
        service.verifyPasskeyRegistration('user-1', {}),
      ).rejects.toThrow(BadRequestException);

      expect(credentialRepository.save).not.toHaveBeenCalled();
      expect(redisMock.del).toHaveBeenCalledWith(
        'webauthn_registration_challenge:user-1',
      );
    });

    it('answers a malformed attestation with 400, so the session is not dropped by a 401', async () => {
      userRepository.findOne.mockResolvedValueOnce(user);
      redisMock.get.mockResolvedValueOnce('registration-challenge');
      (verifyRegistrationResponse as jest.Mock).mockRejectedValueOnce(
        new Error('bad attestation'),
      );

      await expect(
        service.verifyPasskeyRegistration('user-1', {}),
      ).rejects.toThrow(BadRequestException);

      expect(credentialRepository.save).not.toHaveBeenCalled();
    });

    it('rejects when there is no stored registration challenge', async () => {
      userRepository.findOne.mockResolvedValueOnce(user);
      redisMock.get.mockResolvedValueOnce(null);

      await expect(
        service.verifyPasskeyRegistration('user-1', {}),
      ).rejects.toThrow(BadRequestException);

      expect(verifyRegistrationResponse).not.toHaveBeenCalled();
    });
  });

  describe('verifyPasskey', () => {
    const encodeClientData = (challenge: string) =>
      Buffer.from(JSON.stringify({ challenge })).toString('base64url');

    it('never registers a credential or issues a token from an attestation response', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'victim@b.com',
        credentials: [{ credentialID: 'victim-cred' }],
      });
      redisMock.get.mockResolvedValueOnce(
        JSON.stringify({ email: 'victim@b.com' }),
      );
      (verifyRegistrationResponse as jest.Mock).mockResolvedValue({
        verified: true,
        registrationInfo: {
          credential: {
            id: 'attacker-cred',
            publicKey: new Uint8Array([1]),
            counter: 0,
          },
        },
      });

      await expect(
        service.verifyPasskey('victim@b.com', {
          id: 'attacker-cred',
          response: {
            clientDataJSON: encodeClientData('challenge-abc'),
            attestationObject: 'x',
          },
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(verifyRegistrationResponse).not.toHaveBeenCalled();
      expect(credentialRepository.save).not.toHaveBeenCalled();
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('consumes the challenge even when verification is not possible', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'a@b.com',
        credentials: [],
      });
      redisMock.get.mockResolvedValueOnce(JSON.stringify({ email: 'a@b.com' }));

      await expect(
        service.verifyPasskey('a@b.com', {
          id: 'unknown-cred',
          response: { clientDataJSON: encodeClientData('challenge-abc') },
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(redisMock.del).toHaveBeenCalledWith(
        'webauthn_challenge:challenge-abc',
      );
    });

    it('rejects when there is no stored challenge', async () => {
      redisMock.get.mockResolvedValueOnce(null);

      await expect(
        service.verifyPasskey('a@b.com', {
          response: { clientDataJSON: encodeClientData('challenge-abc') },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects when clientDataJSON is missing', async () => {
      await expect(service.verifyPasskey(undefined, {})).rejects.toThrow(
        BadRequestException,
      );
      expect(redisMock.get).not.toHaveBeenCalled();
    });

    it('authenticates without email (usernameless) including legacy credentials without webAuthnUserID', async () => {
      const user = { id: 'u-1', email: 'a@b.com', role: 'user', name: 'A' };
      const credential = {
        credentialID: 'cred-1',
        credentialPublicKey: Buffer.from([1, 2]),
        counter: 1,
        transports: ['internal'],
        webAuthnUserID: null,
        user,
      };
      redisMock.get.mockResolvedValueOnce(JSON.stringify({ email: null }));
      credentialRepository.findOne.mockResolvedValueOnce(credential);
      (verifyAuthenticationResponse as jest.Mock).mockResolvedValueOnce({
        verified: true,
        authenticationInfo: { newCounter: 2 },
      });

      const result = await service.verifyPasskey(undefined, {
        id: 'cred-1',
        response: {
          clientDataJSON: encodeClientData('challenge-abc'),
          userHandle: Buffer.from('legacy-random-handle').toString('base64url'),
        },
      });

      expect(credentialRepository.findOne).toHaveBeenCalledWith({
        where: { credentialID: 'cred-1' },
        relations: { user: true },
      });
      expect(credential.counter).toBe(2);
      expect(credentialRepository.save).toHaveBeenCalledWith(credential);
      expect(result).toEqual({ access_token: 'token' });
    });

    it('rejects when userHandle mismatches stored webAuthnUserID', async () => {
      const user = { id: 'u-1', email: 'a@b.com', role: 'user' };
      credentialRepository.findOne.mockResolvedValueOnce({
        credentialID: 'cred-1',
        credentialPublicKey: Buffer.from([1, 2]),
        counter: 1,
        webAuthnUserID: 'u-1',
        user,
      });
      redisMock.get.mockResolvedValueOnce(JSON.stringify({ email: null }));

      await expect(
        service.verifyPasskey(undefined, {
          id: 'cred-1',
          response: {
            clientDataJSON: encodeClientData('challenge-abc'),
            userHandle: Buffer.from('other-user').toString('base64url'),
          },
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(verifyAuthenticationResponse).not.toHaveBeenCalled();
    });

    it('rejects when challenge email conflicts with verification email', async () => {
      redisMock.get.mockResolvedValueOnce(
        JSON.stringify({ email: 'first@b.com' }),
      );

      await expect(
        service.verifyPasskey('second@b.com', {
          id: 'cred-1',
          response: { clientDataJSON: encodeClientData('challenge-abc') },
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(redisMock.del).toHaveBeenCalledWith(
        'webauthn_challenge:challenge-abc',
      );
    });

    it('turns thrown verification errors into UnauthorizedException instead of 500', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: '1',
        email: 'a@b.com',
        credentials: [
          {
            credentialID: 'cred-1',
            credentialPublicKey: Buffer.from([1, 2]),
            counter: 0,
            transports: ['internal'],
          },
        ],
      });
      redisMock.get.mockResolvedValueOnce(JSON.stringify({ email: 'a@b.com' }));
      (verifyAuthenticationResponse as jest.Mock).mockRejectedValueOnce(
        new Error('malformed assertion'),
      );

      await expect(
        service.verifyPasskey('a@b.com', {
          id: 'cred-1',
          response: { clientDataJSON: encodeClientData('challenge-abc') },
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(redisMock.del).toHaveBeenCalledWith(
        'webauthn_challenge:challenge-abc',
      );
    });
  });

  describe('listPasskeys', () => {
    it('returns sanitized passkey metadata for the user without public keys', async () => {
      credentialRepository.find.mockResolvedValueOnce([
        {
          id: 'row-1',
          credentialID: 'cred-abc',
          transports: ['internal', 'hybrid'],
        },
        {
          id: 'row-2',
          credentialID: 'cred-xyz',
          transports: null,
        },
      ]);

      const result = await service.listPasskeys('user-1');

      expect(credentialRepository.find).toHaveBeenCalledWith({
        where: { user: { id: 'user-1' } },
        select: { id: true, credentialID: true, transports: true },
        order: { id: 'ASC' },
      });
      expect(result).toEqual([
        {
          id: 'row-1',
          credentialID: 'cred-abc',
          transports: ['internal', 'hybrid'],
        },
        { id: 'row-2', credentialID: 'cred-xyz', transports: [] },
      ]);
    });
  });

  describe('deletePasskey', () => {
    it('deletes a passkey scoped to the authenticated user', async () => {
      credentialRepository.delete.mockResolvedValueOnce({ affected: 1 });

      const result = await service.deletePasskey('user-1', 'row-1');

      expect(credentialRepository.delete).toHaveBeenCalledWith({
        id: 'row-1',
        user: { id: 'user-1' },
      });
      expect(result).toEqual({ deleted: true });
    });

    it('throws NotFoundException when passkey does not exist or belongs to another user', async () => {
      credentialRepository.delete.mockResolvedValueOnce({ affected: 0 });

      await expect(
        service.deletePasskey('user-1', 'other-row'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateProfile', () => {
    it('throws BadRequestException when user not found', async () => {
      userRepository.findOne.mockResolvedValueOnce(null);

      await expect(
        service.updateProfile('u-missing', 'New Name'),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when email is already in use by another user', async () => {
      userRepository.findOne
        .mockResolvedValueOnce({ id: 'u-1', email: 'current@example.com' })
        .mockResolvedValueOnce({ id: 'u-2', email: 'taken@example.com' });

      await expect(
        service.updateProfile('u-1', 'Name', 'taken@example.com'),
      ).rejects.toThrow(BadRequestException);
    });

    it('updates only name and email and returns access_token', async () => {
      const user = {
        id: 'u-1',
        name: 'Old',
        email: 'old@example.com',
        password: 'stale-hash',
      };
      userRepository.findOne
        .mockResolvedValueOnce(user)
        .mockResolvedValueOnce(null); // email not taken

      const result = await service.updateProfile(
        'u-1',
        'New',
        'new@example.com',
      );

      // Only the profile columns: the loaded hash may be out of date by now.
      expect(userRepository.update).toHaveBeenCalledWith('u-1', {
        name: 'New',
        email: 'new@example.com',
      });
      expect(userRepository.save).not.toHaveBeenCalled();
      expect(result.message).toBe('Profile updated successfully');
      expect(result.access_token).toBe('token');
    });
  });

  describe('getProfile', () => {
    it('tells whether the account has a password without exposing the hash', async () => {
      const account = {
        id: 'u-1',
        email: 'a@b.com',
        name: 'A',
        role: 'user',
        createdAt: new Date('2026-01-01'),
      };
      userRepository.findOne
        .mockResolvedValueOnce({ ...account, password: 'hash' })
        .mockResolvedValueOnce({ ...account, password: null });

      await expect(service.getProfile('u-1')).resolves.toEqual({
        ...account,
        hasPassword: true,
      });
      await expect(service.getProfile('u-1')).resolves.toEqual({
        ...account,
        hasPassword: false,
      });
    });
  });

  describe('changePassword', () => {
    it('answers a wrong current password with 401 and keeps the old hash', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: 'u-1',
        password: 'old-hash',
      });
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);

      await expect(
        service.changePassword('u-1', 'wrong', 'new-password-1'),
      ).rejects.toThrow(UnauthorizedException);

      expect(bcrypt.compare).toHaveBeenCalledWith('wrong', 'old-hash');
      expect(userRepository.update).not.toHaveBeenCalled();
      expect(userRepository.save).not.toHaveBeenCalled();
    });

    it('stores the new hash when the current password matches', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: 'u-1',
        password: 'old-hash',
      });
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(true);
      (bcrypt.hash as jest.Mock).mockResolvedValueOnce('new-hash');

      await service.changePassword('u-1', 'right', 'new-password-1');

      expect(bcrypt.hash).toHaveBeenCalledWith('new-password-1', 12);
      expect(userRepository.update).toHaveBeenCalledWith('u-1', {
        password: 'new-hash',
      });
    });

    it('does not let a session alone set a password on a passkey-only account', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: 'u-1',
        password: null,
      });
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(
        service.changePassword('u-1', 'anything', 'new-password-1'),
      ).rejects.toThrow(BadRequestException);

      expect(userRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('deleteAccount', () => {
    const encodeClientData = (challenge: string) =>
      Buffer.from(JSON.stringify({ challenge })).toString('base64url');
    const assertion = (id: string) => ({
      id,
      response: { clientDataJSON: encodeClientData('challenge-abc') },
    });
    const passkeyUser = {
      id: 'u-1',
      email: 'a@b.com',
      password: null,
      credentials: [
        {
          credentialID: 'own-cred',
          credentialPublicKey: Buffer.from([1, 2]),
          counter: 0,
        },
      ],
    };

    it('keeps the account when the password is wrong', async () => {
      userRepository.findOne.mockResolvedValueOnce({
        id: 'u-1',
        password: 'hash',
      });
      (bcrypt.compare as jest.Mock).mockResolvedValueOnce(false);

      await expect(
        service.deleteAccount('u-1', { password: 'wrong' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(userRepository.manager.transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['password account', { id: 'u-1', password: 'hash' }],
      ['passkey-only account', passkeyUser],
    ])('refuses a %s without re-authentication', async (_name, user) => {
      userRepository.findOne.mockResolvedValueOnce(user);

      await expect(service.deleteAccount('u-1', {})).rejects.toThrow(
        BadRequestException,
      );
      expect(userRepository.manager.transaction).not.toHaveBeenCalled();
    });

    it('deletes a passkey-only account after an assertion of its own passkey', async () => {
      userRepository.findOne.mockResolvedValue(passkeyUser);
      redisMock.get.mockResolvedValueOnce(JSON.stringify({ email: 'a@b.com' }));
      (verifyAuthenticationResponse as jest.Mock).mockResolvedValueOnce({
        verified: true,
        authenticationInfo: { newCounter: 1 },
      });

      await service.deleteAccount('u-1', {
        clientResponse: assertion('own-cred'),
      });

      expect(userRepository.manager.transaction).toHaveBeenCalledTimes(1);
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it("refuses another user's valid passkey", async () => {
      userRepository.findOne.mockResolvedValue(passkeyUser);
      redisMock.get.mockResolvedValueOnce(JSON.stringify({ email: null }));
      credentialRepository.findOne.mockResolvedValue({
        credentialID: 'other-cred',
        credentialPublicKey: Buffer.from([3]),
        counter: 0,
        user: { id: 'u-2', email: 'other@b.com' },
      });
      (verifyAuthenticationResponse as jest.Mock).mockResolvedValue({
        verified: true,
        authenticationInfo: { newCounter: 1 },
      });

      await expect(
        service.deleteAccount('u-1', {
          clientResponse: assertion('other-cred'),
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(userRepository.manager.transaction).not.toHaveBeenCalled();
    });
  });
});
