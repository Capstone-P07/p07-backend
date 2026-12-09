import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  createJwtTestApp,
  JwtTestApp,
  TEST_USER_EMAIL,
} from '../auth/testing/jwt-test-app';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

describe('AdminController (auth)', () => {
  let ctx: JwtTestApp;
  let app: INestApplication;
  let adminService: Record<string, jest.Mock>;

  beforeAll(async () => {
    adminService = {
      getOverview: jest.fn().mockResolvedValue({}),
      getTopQueries: jest.fn().mockResolvedValue([]),
      getSatisfactionStats: jest.fn().mockResolvedValue({}),
      getUnansweredStats: jest.fn().mockResolvedValue({}),
      getDocumentStats: jest.fn().mockResolvedValue([]),
      getUnansweredList: jest.fn().mockResolvedValue({ items: [] }),
      updateUnansweredStatus: jest
        .fn()
        .mockResolvedValue({ id: 1, status: 'resolved' }),
      getDailyStats: jest.fn().mockResolvedValue([]),
    };
    ctx = await createJwtTestApp(AdminController, [
      { provide: AdminService, useValue: adminService },
    ]);
    app = ctx.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    Object.values(adminService).forEach((fn) => fn.mockClear());
  });

  const endpoints: Array<{
    name: string;
    method: 'get' | 'patch';
    path: string;
    service: string;
  }> = [
    {
      name: 'GET /admin/stats/overview',
      method: 'get',
      path: '/admin/stats/overview?period=7d',
      service: 'getOverview',
    },
    {
      name: 'GET /admin/stats/top-queries',
      method: 'get',
      path: '/admin/stats/top-queries?limit=5',
      service: 'getTopQueries',
    },
    {
      name: 'GET /admin/stats/satisfaction',
      method: 'get',
      path: '/admin/stats/satisfaction',
      service: 'getSatisfactionStats',
    },
    {
      name: 'GET /admin/stats/unanswered',
      method: 'get',
      path: '/admin/stats/unanswered',
      service: 'getUnansweredStats',
    },
    {
      name: 'GET /admin/stats/documents',
      method: 'get',
      path: '/admin/stats/documents',
      service: 'getDocumentStats',
    },
    {
      name: 'GET /admin/stats/daily',
      method: 'get',
      path: '/admin/stats/daily',
      service: 'getDailyStats',
    },
    {
      name: 'GET /admin/unanswered',
      method: 'get',
      path: '/admin/unanswered',
      service: 'getUnansweredList',
    },
    {
      name: 'PATCH /admin/unanswered/:id',
      method: 'patch',
      path: '/admin/unanswered/1',
      service: 'updateUnansweredStatus',
    },
  ];

  describe.each(endpoints)('$name', ({ method, path, service }) => {
    it('토큰이 없으면 401을 반환하고 서비스를 호출하지 않는다', async () => {
      await request(app.getHttpServer())[method](path).expect(401);
      expect(adminService[service]).not.toHaveBeenCalled();
    });

    it('만료된 토큰이면 401을 반환한다', async () => {
      const expired = ctx.signToken({
        sub: 'user-uuid',
        email: 'admin@example.com',
        exp: Math.floor(Date.now() / 1000) - 60,
      });
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${expired}`)
        .expect(401);
      expect(adminService[service]).not.toHaveBeenCalled();
    });

    it('로그인했지만 관리자가 아니면 403을 반환하고 서비스를 호출하지 않는다', async () => {
      const userToken = ctx.signToken({
        sub: 'user-uuid',
        email: TEST_USER_EMAIL,
      });
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${userToken}`)
        .expect(403);
      expect(adminService[service]).not.toHaveBeenCalled();
    });

    it('관리자 토큰이면 200과 envelope 을 반환한다', async () => {
      const res = await request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${ctx.signToken()}`)
        .send(method === 'patch' ? { status: 'resolved' } : undefined)
        .expect(200);
      expect(res.body).toMatchObject({ success: true, error: null });
      expect(adminService[service]).toHaveBeenCalledTimes(1);
    });
  });

  it('Swagger 문서에서 모든 admin 엔드포인트에 bearer 보안이 표시된다', () => {
    const { paths } = ctx.createSwaggerDocument();
    const adminOps = Object.entries(paths)
      .filter(([p]) => p.startsWith('/admin'))
      .flatMap(([, item]) => [item.get, item.patch].filter(Boolean));

    expect(adminOps).toHaveLength(endpoints.length);
    adminOps.forEach((op) => expect(op?.security).toEqual([{ bearer: [] }]));
  });
});
