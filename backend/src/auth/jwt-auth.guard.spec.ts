import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { User } from './entities/user.entity';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtStrategy } from './jwt.strategy';
import { Public } from './public.decorator';

const JWT_SECRET = 'test-secret-with-at-least-32-characters';

@UseGuards(JwtAuthGuard)
@Controller('guarded')
class GuardedController {
  @Get()
  read() {
    return { ok: true };
  }

  @Public()
  @Get('public')
  readPublic() {
    return { ok: true };
  }
}

// The app applies the guard globally and several controllers apply it again.
describe('JwtAuthGuard applied globally and on the controller', () => {
  let app: INestApplication<App>;
  let token: string;
  const findOne = jest.fn();

  const read = (bearer?: string) => {
    const req = request(app.getHttpServer()).get('/guarded');
    return bearer ? req.set('Authorization', `Bearer ${bearer}`) : req;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret: JWT_SECRET })],
      controllers: [GuardedController],
      providers: [
        JwtStrategy,
        { provide: getRepositoryToken(User), useValue: { findOne } },
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => JWT_SECRET },
        },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    token = moduleRef.get(JwtService).sign({ sub: 'u-1' });
  });

  beforeEach(() => {
    findOne.mockReset().mockResolvedValue({ id: 'u-1', email: 'a@b.com' });
  });
  afterAll(() => app.close());

  it('loads the user once per request, and again on the next request', async () => {
    await read(token).expect(200);
    expect(findOne).toHaveBeenCalledTimes(1);

    await read(token).expect(200);
    expect(findOne).toHaveBeenCalledTimes(2);
  });

  it('refuses a request without a token, even after an authenticated one', async () => {
    await read(token).expect(200);
    await read().expect(401);
  });

  it('refuses an invalid token', async () => {
    await read(`${token}x`).expect(401);
    expect(findOne).not.toHaveBeenCalled();
  });

  it('refuses the token of a deleted user', async () => {
    findOne.mockResolvedValue(null);
    await read(token).expect(401);
  });

  it('keeps a public route of a guarded controller open', async () => {
    await request(app.getHttpServer()).get('/guarded/public').expect(200);
  });
});
