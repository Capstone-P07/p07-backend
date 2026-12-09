import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  createJwtTestApp,
  JwtTestApp,
  TEST_USER_EMAIL,
} from '../auth/testing/jwt-test-app';
import { DocsController } from './docs.controller';
import { DocsService } from './docs.service';

describe('DocsController (auth)', () => {
  let ctx: JwtTestApp;
  let app: INestApplication;
  let docsService: Record<string, jest.Mock>;

  beforeAll(async () => {
    docsService = {
      create: jest.fn().mockResolvedValue({ docId: 1, indexStatus: 'indexed' }),
      findAll: jest.fn().mockResolvedValue({ docs: [] }),
      findOne: jest.fn().mockResolvedValue({ docId: 1 }),
      findChunks: jest.fn().mockResolvedValue({ chunks: [] }),
      update: jest.fn().mockResolvedValue({ docId: 1, indexStatus: 'indexed' }),
      remove: jest.fn().mockResolvedValue({ docId: 1, deletedChunks: 3 }),
      reindex: jest
        .fn()
        .mockResolvedValue({ docId: 1, indexStatus: 'indexed' }),
    };
    ctx = await createJwtTestApp(DocsController, [
      { provide: DocsService, useValue: docsService },
    ]);
    app = ctx.app;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    Object.values(docsService).forEach((fn) => fn.mockClear());
  });

  const mutations: Array<{
    name: string;
    method: 'post' | 'put' | 'delete';
    path: string;
    service: string;
  }> = [
    { name: 'POST /docs', method: 'post', path: '/docs', service: 'create' },
    {
      name: 'PUT /docs/:id',
      method: 'put',
      path: '/docs/1',
      service: 'update',
    },
    {
      name: 'DELETE /docs/:id',
      method: 'delete',
      path: '/docs/1',
      service: 'remove',
    },
    {
      name: 'POST /docs/:id/reindex',
      method: 'post',
      path: '/docs/1/reindex',
      service: 'reindex',
    },
  ];

  describe.each(mutations)('$name', ({ method, path, service }) => {
    it('토큰이 없으면 401을 반환하고 서비스를 호출하지 않는다', async () => {
      await request(app.getHttpServer())[method](path).expect(401);
      expect(docsService[service]).not.toHaveBeenCalled();
    });

    it('잘못된 토큰이면 401을 반환한다', async () => {
      await request(app.getHttpServer())
        [method](path)
        .set('Authorization', 'Bearer not-a-valid-jwt')
        .expect(401);
      expect(docsService[service]).not.toHaveBeenCalled();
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
      expect(docsService[service]).not.toHaveBeenCalled();
    });

    it('관리자 토큰이면 서비스를 호출한다', async () => {
      const res = await request(app.getHttpServer())
        [method](path)
        .set('Authorization', `Bearer ${ctx.signToken()}`);
      expect(res.status).toBeLessThan(300);
      expect(res.body).toMatchObject({ success: true, error: null });
      expect(docsService[service]).toHaveBeenCalledTimes(1);
    });
  });

  it('비인증 업로드는 파일 파싱 전에 거절된다', async () => {
    await request(app.getHttpServer())
      .post('/docs')
      .field('source', 'file')
      .field('category', '작업 관리')
      .attach('file', Buffer.from('# 제목\n\n본문'), 'doc.md')
      .expect(401);
    expect(docsService.create).not.toHaveBeenCalled();
  });

  it.each([
    ['GET /docs', '/docs', 'findAll'],
    ['GET /docs/:id', '/docs/1', 'findOne'],
    ['GET /docs/:id/chunks', '/docs/1/chunks', 'findChunks'],
  ])(
    '%s 는 공개 조회로 토큰 없이 200을 반환한다',
    async (_name, path, service) => {
      await request(app.getHttpServer()).get(path).expect(200);
      expect(docsService[service]).toHaveBeenCalledTimes(1);
    },
  );

  it('Swagger 문서에서 변경 엔드포인트에만 bearer 보안이 표시된다', () => {
    const { paths } = ctx.createSwaggerDocument();
    const bearer = [{ bearer: [] }];

    expect(paths['/docs'].post?.security).toEqual(bearer);
    expect(paths['/docs/{id}'].put?.security).toEqual(bearer);
    expect(paths['/docs/{id}'].delete?.security).toEqual(bearer);
    expect(paths['/docs/{id}/reindex'].post?.security).toEqual(bearer);

    expect(paths['/docs'].get?.security).toBeUndefined();
    expect(paths['/docs/{id}'].get?.security).toBeUndefined();
  });
});
