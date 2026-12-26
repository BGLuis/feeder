import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { User } from './entities/user.entity';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtStrategy } from './jwt.strategy';

const JWT_SECRET = 'test-secret-with-at-least-32-characters';

describe('AuthController passkey routes', () => {
  let app: INestApplication<App>;
  let token: string;
  const authService = {
    generatePasskeyOptions: jest.fn().mockResolvedValue({ challenge: 'c' }),
    verifyPasskey: jest.fn().mockResolvedValue({ access_token: 't' }),
    generatePasskeyRegistrationOptions: jest
      .fn()
      .mockResolvedValue({ challenge: 'c' }),
    verifyPasskeyRegistration: jest.fn().mockResolvedValue({ verified: true }),
    listPasskeys: jest
      .fn()
      .mockResolvedValue([{ id: 'p-1', credentialID: 'c-1', transports: [] }]),
    deletePasskey: jest.fn().mockResolvedValue({ deleted: true }),
    changePassword: jest.fn().mockResolvedValue({ message: 'ok' }),
    deleteAccount: jest.fn().mockResolvedValue({ deleted: true }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret: JWT_SECRET })],
      controllers: [AuthController],
      providers: [
        JwtStrategy,
        { provide: AuthService, useValue: authService },
        {
          provide: getRepositoryToken(User),
          useValue: {
            findOne: () =>
              Promise.resolve({ id: 'session-user', email: 'session@b.com' }),
          },
        },
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => JWT_SECRET, get: () => JWT_SECRET },
        },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    // Same options as main.ts: an unknown body field is a 400.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    token = moduleRef
      .get(JwtService)
      .sign({ sub: 'session-user', email: 'session@b.com' });
  });

  afterAll(() => app.close());
  afterEach(() => jest.clearAllMocks());

  it('refuses an anonymous request for registration options', async () => {
    await request(app.getHttpServer())
      .post('/auth/passkey/register/options')
      .expect(401);
    expect(
      authService.generatePasskeyRegistrationOptions,
    ).not.toHaveBeenCalled();
  });

  it('refuses an anonymous registration verification', async () => {
    await request(app.getHttpServer())
      .post('/auth/passkey/register/verify')
      .send({ clientResponse: { id: 'x' } })
      .expect(401);
    expect(authService.verifyPasskeyRegistration).not.toHaveBeenCalled();
  });

  it('takes the user from the token on both registration routes', async () => {
    const server = app.getHttpServer();
    const auth = { Authorization: `Bearer ${token}` };

    await request(server)
      .post('/auth/passkey/register/options')
      .set(auth)
      .expect(201);
    await request(server)
      .post('/auth/passkey/register/verify')
      .set(auth)
      .send({ clientResponse: { id: 'x' } })
      .expect(201);

    expect(authService.generatePasskeyRegistrationOptions).toHaveBeenCalledWith(
      'session-user',
    );
    expect(authService.verifyPasskeyRegistration).toHaveBeenCalledWith(
      'session-user',
      { id: 'x' },
    );
  });

  it('refuses to let the request body choose the registration target', async () => {
    await request(app.getHttpServer())
      .post('/auth/passkey/register/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'victim@b.com', clientResponse: { id: 'x' } })
      .expect(400);
    expect(authService.verifyPasskeyRegistration).not.toHaveBeenCalled();
  });

  it('rejects the old public registration action', async () => {
    await request(app.getHttpServer())
      .post('/auth/passkey/options')
      .send({ email: 'victim@b.com', action: 'register' })
      .expect(400);
    expect(authService.generatePasskeyOptions).not.toHaveBeenCalled();
  });

  it('keeps passkey sign-in public', async () => {
    const server = app.getHttpServer();

    await request(server)
      .post('/auth/passkey/options')
      .send({ email: 'a@b.com' })
      .expect(201);
    await request(server)
      .post('/auth/passkey/verify')
      .send({ email: 'a@b.com', clientResponse: { id: 'x' } })
      .expect(201);

    expect(authService.generatePasskeyOptions).toHaveBeenCalledWith('a@b.com');
    expect(authService.verifyPasskey).toHaveBeenCalledWith('a@b.com', {
      id: 'x',
    });
  });

  it('allows public passkey sign-in without email (usernameless)', async () => {
    const server = app.getHttpServer();

    await request(server).post('/auth/passkey/options').send({}).expect(201);
    await request(server)
      .post('/auth/passkey/verify')
      .send({ clientResponse: { id: 'x' } })
      .expect(201);

    expect(authService.generatePasskeyOptions).toHaveBeenCalledWith(undefined);
    expect(authService.verifyPasskey).toHaveBeenCalledWith(undefined, {
      id: 'x',
    });
  });

  it('requires authentication to list or delete passkeys', async () => {
    const server = app.getHttpServer();

    await request(server).get('/auth/passkeys').expect(401);
    await request(server)
      .delete('/auth/passkeys/11111111-1111-4111-8111-111111111111')
      .expect(401);

    expect(authService.listPasskeys).not.toHaveBeenCalled();
    expect(authService.deletePasskey).not.toHaveBeenCalled();
  });

  it('lists and deletes passkeys scoped to the token user and validates UUID id', async () => {
    const server = app.getHttpServer();
    const auth = { Authorization: `Bearer ${token}` };
    const passkeyId = '11111111-1111-4111-8111-111111111111';

    await request(server).get('/auth/passkeys').set(auth).expect(200);
    await request(server)
      .delete('/auth/passkeys/not-a-uuid')
      .set(auth)
      .expect(400);
    await request(server)
      .delete(`/auth/passkeys/${passkeyId}`)
      .set(auth)
      .expect(200);

    expect(authService.listPasskeys).toHaveBeenCalledWith('session-user');
    expect(authService.deletePasskey).toHaveBeenCalledTimes(1);
    expect(authService.deletePasskey).toHaveBeenCalledWith(
      'session-user',
      passkeyId,
    );
  });

  it('holds a new password to the register rules', async () => {
    const change = (body: object) =>
      request(app.getHttpServer())
        .post('/auth/password')
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    await change({ current: 'old-password' }).expect(400);
    await change({ current: 'old-password', next: 'a'.repeat(9) }).expect(400);
    await change({ current: 'old-password', next: 'a'.repeat(129) }).expect(
      400,
    );
    expect(authService.changePassword).not.toHaveBeenCalled();

    await change({ current: 'old-password', next: 'a'.repeat(10) }).expect(201);
    expect(authService.changePassword).toHaveBeenCalledWith(
      'session-user',
      'old-password',
      'a'.repeat(10),
    );
  });
});
