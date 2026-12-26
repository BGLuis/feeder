import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { EventEmitter } from 'events';

jest.mock('bullmq', () => {
  const actual = jest.requireActual('bullmq');
  return {
    ...actual,
    Queue: jest.fn().mockImplementation(() => ({
      add: jest.fn().mockResolvedValue({}),
      close: jest.fn().mockResolvedValue(undefined),
      on: jest.fn(),
      emit: jest.fn(),
      waitUntilReady: jest.fn().mockResolvedValue(undefined),
    })),
    Worker: jest.fn().mockImplementation(() => ({
      close: jest.fn().mockResolvedValue(undefined),
      on: jest.fn(),
    })),
  };
});

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => {
    const ee: any = new EventEmitter();
    ee.ping = jest.fn().mockResolvedValue('PONG');
    ee.quit = jest.fn().mockResolvedValue('OK');
    ee.disconnect = jest.fn();
    ee.get = jest.fn().mockResolvedValue(null);
    ee.set = jest.fn().mockResolvedValue('OK');
    ee.del = jest.fn().mockResolvedValue(1);
    return ee;
  });
});

import { AppModule } from './../src/app.module';
import { User } from './../src/auth/entities/user.entity';
import { setupApp } from './../src/setup-app';
import { JwtService } from '@nestjs/jwt';
import { AdminOverview, AdminService } from './../src/admin/admin.service';
import { UserRole } from './../src/auth/entities/user.entity';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  beforeAll(async () => {
    jest
      .spyOn(DataSource.prototype, 'initialize')
      .mockImplementation(async function (this: DataSource) {
        return this;
      });
    jest
      .spyOn(DataSource.prototype, 'destroy')
      .mockImplementation(async function () {});
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    jwtService = app.get(JwtService);
    // The token's user is loaded on every request, and there is no database here.
    jest
      .spyOn(app.get(getRepositoryToken(User)), 'findOne')
      .mockResolvedValue({ id: 'test-user-id', email: 'test@example.com' });
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/feeds (GET) without token returns 401 Unauthorized', () => {
    return request(app.getHttpServer()).get('/feeds').expect(401);
  });

  it('/feeds/subscribe (POST) with extra/unknown field returns 400 Bad Request', () => {
    const token = jwtService.sign({
      sub: 'test-user-id',
      email: 'test@example.com',
    });

    return request(app.getHttpServer())
      .post('/feeds/subscribe')
      .set('Authorization', `Bearer ${token}`)
      .send({
        url: 'https://example.com/feed.xml',
        name: 'Valid Name',
        unknownField: 'malicious-or-unexpected-payload',
      })
      .expect(400)
      .expect((res) => {
        expect(res.body.message).toEqual(
          expect.arrayContaining([expect.stringContaining('unknownField')]),
        );
      });
  });

  describe('admin routes', () => {
    const tokenFor = (role: UserRole) => {
      // #36 reads the role from the database instead of trusting the token.
      const user = { id: 'test-user-id', email: 'test@example.com', role };
      jest
        .spyOn(app.get(getRepositoryToken(User)), 'findOne')
        .mockResolvedValue(user);
      return jwtService.sign({ sub: user.id, email: user.email, role });
    };

    beforeAll(() => {
      const adminService = app.get(AdminService);
      jest
        .spyOn(adminService, 'getOverview')
        .mockResolvedValue({ totalSources: 7 } as AdminOverview);
      jest.spyOn(adminService, 'getFailingSources').mockResolvedValue([]);
    });

    it.each(['/admin/overview', '/admin/sources/failing'])(
      '%s (GET) is 401 without a token, 403 for a user and 200 for an admin',
      async (path) => {
        const server = app.getHttpServer();
        await request(server).get(path).expect(401);
        await request(server)
          .get(path)
          .set('Authorization', `Bearer ${tokenFor(UserRole.USER)}`)
          .expect(403);
        await request(server)
          .get(path)
          .set('Authorization', `Bearer ${tokenFor(UserRole.ADMIN)}`)
          .expect(200);
      },
    );
  });

  afterAll(async () => {
    await app?.close();
  });
});
