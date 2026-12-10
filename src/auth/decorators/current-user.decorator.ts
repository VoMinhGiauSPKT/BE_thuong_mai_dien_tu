import {
    createParamDecorator,
    ExecutionContext,
    UnauthorizedException,
} from '@nestjs/common';
import type { JwtPayload } from '../auth.service.js';
import type { AuthenticatedRequest } from '../guards/jwt-auth.guard.js';

export const CurrentUser = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext): JwtPayload => {
        const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
        if (!request.user) {
            throw new UnauthorizedException('Chưa xác thực người dùng');
        }
        return request.user;
    },
);