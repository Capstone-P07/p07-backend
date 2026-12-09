import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 관리자 전용 가드. 반드시 JwtAuthGuard 뒤에 둔다: `@UseGuards(JwtAuthGuard, AdminGuard)`.
 *
 * 관리자 = 환경변수 `ADMIN_EMAILS`(쉼표 구분)에 등록된 이메일로 로그인한 사용자.
 * - 이메일은 대소문자까지 정확히 비교한다. 회원가입이 이메일 대소문자를 구분해 저장하므로
 *   (`Admin@x.com` 과 `admin@x.com` 은 다른 계정) 대소문자 무시 비교는 권한 상승 구멍이 된다.
 * - `ADMIN_EMAILS` 가 비어 있으면 아무도 통과하지 못한다 (fail closed).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ user?: { email?: string } }>();
    const email = req.user?.email;

    if (email && this.adminEmails().has(email)) {
      return true;
    }
    throw new ForbiddenException('관리자 권한이 필요합니다.');
  }

  private adminEmails(): Set<string> {
    const raw = this.config.get<string>('ADMIN_EMAILS') ?? '';
    return new Set(
      raw
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean),
    );
  }
}
