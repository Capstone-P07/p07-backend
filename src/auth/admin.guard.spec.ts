import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminGuard } from './admin.guard';

function guardWith(adminEmails: string | undefined) {
  const config = { get: () => adminEmails } as unknown as ConfigService;
  return new AdminGuard(config);
}

function contextFor(user?: { email?: string }): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('AdminGuard', () => {
  it('ADMIN_EMAILS 에 있는 이메일이면 통과한다', () => {
    const guard = guardWith('a@riido.io, boss@riido.io ');
    expect(guard.canActivate(contextFor({ email: 'boss@riido.io' }))).toBe(
      true,
    );
  });

  it('목록에 없는 이메일이면 403', () => {
    const guard = guardWith('a@riido.io');
    expect(() =>
      guard.canActivate(contextFor({ email: 'b@riido.io' })),
    ).toThrow(ForbiddenException);
  });

  it('대소문자가 다르면 다른 계정으로 보고 403', () => {
    const guard = guardWith('admin@riido.io');
    expect(() =>
      guard.canActivate(contextFor({ email: 'Admin@riido.io' })),
    ).toThrow(ForbiddenException);
  });

  it.each([undefined, '', ' , '])(
    'ADMIN_EMAILS 가 비어 있으면(%p) 아무도 통과하지 못한다',
    (value) => {
      const guard = guardWith(value);
      expect(() =>
        guard.canActivate(contextFor({ email: 'admin@riido.io' })),
      ).toThrow(ForbiddenException);
    },
  );

  it('req.user 가 없으면 403', () => {
    expect(() => guardWith('a@riido.io').canActivate(contextFor())).toThrow(
      ForbiddenException,
    );
  });
});
