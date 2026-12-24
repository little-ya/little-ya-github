import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { setRequestUserId } from '../common/logging/request-context.js';
import { AuthService } from './auth.service.js';
import { readJwtConfig } from './jwt-config.js';
import type {
  AuthenticatedUser,
  JwtPayload,
} from './types/auth-user.interface.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly authService: AuthService,
  ) {
    const { secret } = readJwtConfig(config);
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (typeof payload?.sub !== 'number') {
      throw new UnauthorizedException('无效的访问令牌');
    }

    const activeUser = await this.authService.validateActiveUser(payload.sub);
    if (!activeUser) {
      throw new UnauthorizedException('用户不存在或已被禁用');
    }
    setRequestUserId(activeUser.userId);
    return activeUser;
  }
}
