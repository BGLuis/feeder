import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { UserRole } from '../auth/entities/user.entity';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

describe('AdminController', () => {
  let app: INestApplication;
  let adminService: any;
  let currentUserRole: UserRole;

  beforeEach(async () => {
    currentUserRole = UserRole.ADMIN;
    adminService = {
      getOverview: jest.fn().mockResolvedValue({
        db: { status: 'up', latencyMs: 1 },
        redis: { status: 'up' },
        totalArticles: 0,
        totalSources: 0,
        activeSourcesCount: 0,
        dormantSourcesCount: 0,
        queues: {
          scraper: {
            waiting: 0,
            active: 0,
            completed: 0,
            failed: 0,
            delayed: 0,
          },
          webhooks: {
            waiting: 0,
            active: 0,
            completed: 0,
            failed: 0,
            delayed: 0,
          },
          intelligence: {
            waiting: 0,
            active: 0,
            completed: 0,
            failed: 0,
            delayed: 0,
          },
        },
        recentLogs: [],
      }),
      getFailingSources: jest.fn().mockResolvedValue([]),
      fetchAllActiveSources: jest.fn().mockResolvedValue({ queuedCount: 3 }),
      pruneDormantSources: jest.fn().mockResolvedValue({ deletedCount: 2 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        { provide: AdminService, useValue: adminService },
        Reflector,
        RolesGuard,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          ctx.switchToHttp().getRequest().user = {
            id: 'u1',
            role: currentUserRole,
          };
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('forbids non-admin users with 403', async () => {
    currentUserRole = UserRole.USER;
    await request(app.getHttpServer()).get('/admin/overview').expect(403);
    await request(app.getHttpServer())
      .get('/admin/sources/failing')
      .expect(403);
    await request(app.getHttpServer()).post('/admin/fetch-all').expect(403);
    await request(app.getHttpServer())
      .delete('/admin/dormant-sources')
      .expect(403);
  });

  it('allows admin users on overview, fetch-all, and dormant-sources', async () => {
    currentUserRole = UserRole.ADMIN;
    await request(app.getHttpServer()).get('/admin/overview').expect(200);
    await request(app.getHttpServer())
      .post('/admin/fetch-all')
      .expect(201)
      .expect({ queuedCount: 3 });
    await request(app.getHttpServer())
      .delete('/admin/dormant-sources')
      .expect(200)
      .expect({ deletedCount: 2 });
  });
});
