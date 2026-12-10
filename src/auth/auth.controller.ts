import { Body, Controller, Post, HttpCode, HttpStatus, Res, Get, Req, UseGuards } from '@nestjs/common';
import { AuthService, type JwtPayload } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import type { Response, CookieOptions, Request } from 'express';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Roles } from './decorators/roles.decorator.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { UserRole } from '../users/user.entity.js';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) { }

    @Post('register')
    register(@Body() dto: RegisterDto) {
        return this.authService.register(dto);
    }

    @Post('login')
    @HttpCode(HttpStatus.OK)
    async login(
        @Body() dto: LoginDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        const { accessToken, refreshToken, user } =
            await this.authService.login(dto);

        // Gửi refreshToken qua HttpOnly Cookie, không lộ ra JSON body
        res.cookie('refreshToken', refreshToken, this.getRefreshCookieOptions());

        return {
            accessToken,
            user,
        };
    }

    @UseGuards(JwtAuthGuard)
    @Get('me')
    getMe(@CurrentUser() user: JwtPayload) {
        return this.authService.getMe(user.sub);
    }

    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(UserRole.ADMIN)
    @Get('admin-only')
    testAdminOnly(@CurrentUser() user: JwtPayload) {
        return {
            message: 'Chào mừng Admin!',
            user,
        };
    }

    @Post('refresh')
    @HttpCode(HttpStatus.OK)
    async refresh(
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ) {
        const incomingRefreshToken = req.cookies?.refreshToken as string | undefined;
        const { accessToken, refreshToken, user } =
            await this.authService.refresh(incomingRefreshToken);

        res.cookie('refreshToken', refreshToken, this.getRefreshCookieOptions());

        return { accessToken, user };
    }

    @Post('logout')
    @HttpCode(HttpStatus.OK)
    async logout(
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ) {
        const incomingRefreshToken = req.cookies?.refreshToken as string | undefined;
        const result = await this.authService.logout(incomingRefreshToken);

        const { maxAge: _maxAge, ...clearOptions } = this.getRefreshCookieOptions();
        res.clearCookie('refreshToken', clearOptions);

        return result;
    }

    private getRefreshCookieOptions(): CookieOptions {
        return {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/auth',
            maxAge: 7 * 24 * 60 * 60 * 1000,
        };
    }
}