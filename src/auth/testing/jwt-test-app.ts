import { INestApplication, Provider, Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { SwaggerModule } from '@nestjs/swagger';
import { createSwaggerDocumentConfig } from '../../swagger/swagger.config';
import { AdminGuard } from '../admin.guard';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { JwtStrategy } from '../jwt.strategy';

const TEST_JWT_SECRET = 'controller-spec-secret';
export const TEST_ADMIN_EMAIL = 'admin@example.com';
export const TEST_USER_EMAIL = 'user@example.com';

export interface JwtTestApp {
  app: INestApplication;
  /** 실제 JwtStrategy 가 검증할 수 있는 유효 토큰을 발급한다. 기본은 관리자(ADMIN_EMAILS 등록) 토큰. */
  signToken: (payload?: Record<string, unknown>) => string;
  /** 테스트 앱 기준으로 생성한 Swagger 문서 (paths/security 검증용). */
  createSwaggerDocument: () => ReturnType<typeof SwaggerModule.createDocument>;
}

/**
 * 컨트롤러 하나를 실제 JwtAuthGuard + JwtStrategy 와 함께 띄우는 테스트 헬퍼.
 * 서비스는 provider 로 목을 주입한다. DB/Redis 의존성 없이 HTTP 레벨에서 401/200 을 검증한다.
 */
export async function createJwtTestApp(
  controller: Type<unknown>,
  providers: Provider[],
): Promise<JwtTestApp> {
  const moduleRef = await Test.createTestingModule({
    imports: [PassportModule, JwtModule.register({ secret: TEST_JWT_SECRET })],
    controllers: [controller],
    providers: [
      ...providers,
      JwtStrategy,
      JwtAuthGuard,
      AdminGuard,
      {
        provide: ConfigService,
        useValue: {
          get: (key: string): string | undefined =>
            (
              ({
                JWT_SECRET: TEST_JWT_SECRET,
                ADMIN_EMAILS: TEST_ADMIN_EMAIL,
              }) as Record<string, string>
            )[key],
        },
      },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();

  const jwtService = moduleRef.get(JwtService);

  return {
    app,
    signToken: (payload = { sub: 'admin-uuid', email: TEST_ADMIN_EMAIL }) =>
      jwtService.sign(payload),
    createSwaggerDocument: () =>
      SwaggerModule.createDocument(app, createSwaggerDocumentConfig()),
  };
}
