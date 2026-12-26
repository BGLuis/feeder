import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';

jest.mock('bullmq', () => ({
  ...jest.requireActual('bullmq'),
  Queue: jest.fn().mockImplementation(() => ({
    add: jest.fn().mockResolvedValue({}),
    close: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
  })),
  Worker: jest.fn().mockImplementation(() => ({
    close: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(),
  })),
}));

jest.mock('ioredis', () =>
  jest.fn().mockImplementation(() =>
    Object.assign(new EventEmitter(), {
      quit: jest.fn().mockResolvedValue('OK'),
      disconnect: jest.fn(),
    }),
  ),
);

// ConfigModule reads the environment while app.module is being imported.
const dbName = `feeder_e2e_${randomBytes(4).toString('hex')}`;
process.env.DB_NAME = dbName;

import { AppModule } from '../src/app.module';
import { Source } from '../src/feeds/entities/source.entity';
import { Subscription } from '../src/feeds/entities/subscription.entity';
import { setupApp } from '../src/setup-app';

// Runs against a real MySQL (same requirements as pipeline.e2e-spec.ts): what
// an account deletion takes with it is decided by the foreign keys.
jest.setTimeout(60_000);

const PASSWORD = 'correct-horse-1';

describe('Account management against MySQL (e2e)', () => {
  let admin: DataSource;
  let app: INestApplication<App>;
  let ds: DataSource;

  beforeAll(async () => {
    admin = await new DataSource({
      type: 'mysql',
      host: process.env.DB_HOST ?? 'localhost',
      port: Number(process.env.DB_PORT ?? 3306),
      username: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'rootpassword',
    }).initialize();
    await admin.query(`CREATE DATABASE \`${dbName}\``);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    await app?.close();
    await admin?.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await admin?.destroy();
  });

  const register = async (email: string) => {
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    return { Authorization: `Bearer ${res.body.access_token}` };
  };

  const subscribe = (auth: { Authorization: string }, body: object) =>
    request(app.getHttpServer())
      .post('/feeds/subscribe')
      .set(auth)
      .send(body)
      .expect(201);

  it('deleting an account ends its session and removes only what belonged to it', async () => {
    const server = app.getHttpServer();
    const leaving = await register('leaving@example.com');
    const staying = await register('staying@example.com');

    const shared = { url: 'https://shared.example/feed.xml', name: 'Shared' };
    await subscribe(leaving, shared);
    await subscribe(staying, shared);
    await subscribe(leaving, {
      url: 'https://leaving.example/private.xml',
      name: 'Leaving private',
      isPrivate: true,
    });
    await subscribe(staying, {
      url: 'https://staying.example/private.xml',
      name: 'Staying private',
      isPrivate: true,
    });
    await subscribe(leaving, {
      url: 'https://public.example/feed.xml',
      name: 'Public, one reader',
    });
    // A private source with two owners: the API does not create one, but the
    // subscription code still allows for it.
    await subscribe(leaving, {
      url: 'https://co-owned.example/private.xml',
      name: 'Co-owned private',
      isPrivate: true,
    });
    await ds.query(
      `INSERT INTO subscription (id, userId, sourceId)
       SELECT UUID(), u.id, s.id FROM user u, source s
       WHERE u.email = 'staying@example.com' AND s.name = 'Co-owned private'`,
    );

    await request(server)
      .delete('/auth/me')
      .set(leaving)
      .send({ password: 'not-the-password' })
      .expect(401);
    await request(server).get('/feeds').set(leaving).expect(200);

    await request(server)
      .delete('/auth/me')
      .set(leaving)
      .send({ password: PASSWORD })
      .expect(200);

    await request(server).get('/feeds').set(leaving).expect(401);

    const sources = await ds.getRepository(Source).find();
    expect(sources.map((s) => s.name).sort()).toEqual([
      'Co-owned private',
      'Public, one reader',
      'Shared',
      'Staying private',
    ]);
    expect(await ds.getRepository(Subscription).count()).toBe(3);
    const feeds = await request(server).get('/feeds').set(staying).expect(200);
    expect(feeds.body).toHaveLength(3);
  });

  it('GET /auth/me describes the account without the password hash', async () => {
    const auth = await register('profile@example.com');

    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set(auth)
      .expect(200);

    expect(res.body).toEqual({
      id: expect.any(String),
      email: 'profile@example.com',
      name: null,
      role: 'user',
      createdAt: expect.any(String),
      hasPassword: true,
    });
  });

  it('a changed password replaces the old one at sign-in', async () => {
    const server = app.getHttpServer();
    const auth = await register('changing@example.com');
    const next = 'battery-staple-2';

    await request(server)
      .post('/auth/password')
      .set(auth)
      .send({ current: PASSWORD, next: 'too-short' })
      .expect(400);
    await request(server)
      .post('/auth/password')
      .set(auth)
      .send({ current: PASSWORD, next })
      .expect(201);

    const signIn = (password: string) =>
      request(server)
        .post('/auth/login')
        .send({ email: 'changing@example.com', password });
    await signIn(PASSWORD).expect(401);
    await signIn(next).expect(201);
  });

  it('limits guesses of the current password on both routes that check it', async () => {
    const server = app.getHttpServer();
    const auth = await register('guessed@example.com');

    for (const guess of [
      () =>
        request(server)
          .post('/auth/password')
          .set(auth)
          .send({ current: 'a-wrong-guess', next: PASSWORD }),
      () =>
        request(server)
          .delete('/auth/me')
          .set(auth)
          .send({ password: 'a-wrong-guess' }),
    ]) {
      let status = 0;
      for (let attempt = 0; attempt < 6; attempt++) {
        status = (await guess()).status;
      }
      expect(status).toBe(429);
    }
  });
});
