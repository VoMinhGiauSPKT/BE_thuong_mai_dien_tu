import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { JwtPayload } from '../auth.service.js';

export interface AuthenticatedRequest extends Request {
    user?: JwtPayload;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
    constructor(
        private readonly jwtService: JwtService,
        private readonly configService: ConfigService,
    ) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
        const token = this.extractTokenFromHeader(request);

        if (!token) {
            throw new UnauthorizedException('Thiếu Access Token');
        }

        try {
            const secret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
            const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
                secret,
            });
            // Gắn payload vào request để Controller / @CurrentUser() đọc lại
            request.user = payload;
        } catch {
            throw new UnauthorizedException(
                'Access Token không hợp lệ hoặc đã hết hạn',
            );
        }

        return true;
    }

    private extractTokenFromHeader(request: Request): string | undefined {
        const [type, token] = request.headers.authorization?.split(' ') ?? [];
        return type === 'Bearer' ? token : undefined;
    }
}