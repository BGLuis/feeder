import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from './public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    // The guard is global and also set on most controllers. Only Passport sets
    // request.user, after a valid token, so there is no need to run it (and load
    // the user) again for the same request.
    const { user } = context.switchToHttp().getRequest<{ user?: unknown }>();
    if (user) return true;
    return super.canActivate(context);
  }
}
