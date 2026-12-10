import { createHash } from 'node:crypto';
import {
    ConflictException,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { User, UserRole } from '../users/user.entity.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';

export interface JwtPayload {
    sub: number;
    email: string;
    role: UserRole;
}

@Injectable()
export class AuthService {
    constructor(
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
        private readonly jwtService: JwtService,
        private readonly configService: ConfigService,
    ) { }

    async register(dto: RegisterDto) {
        // 1. Chuẩn hóa email về chữ thường để tránh trùng lặp kiểu Test@mail.com vs test@mail.com
        const email = dto.email.trim().toLowerCase();

        // 2. Kiểm tra email đã tồn tại chưa -> Nếu có ném lỗi 409 Conflict
        const existing = await this.userRepo.findOneBy({ email });
        if (existing) {
            throw new ConflictException('Email đã được sử dụng');
        }

        // 3. Băm mật khẩu bằng bcrypt (cost factor = 10 là mức cân bằng tốt giữa bảo mật và tốc độ)
        const passwordHash = await bcrypt.hash(dto.password, 10);

        // 4. Tạo instance và lưu xuống MySQL
        const user = this.userRepo.create({
            email,
            passwordHash,
            fullName: dto.fullName.trim(),
            phone: dto.phone?.trim() || null,
            role: dto.role ?? UserRole.CUSTOMER,
        });

        const saved = await this.userRepo.save(user);

        // 5. Chỉ trả về thông tin an toàn (tuyệt đối không trả passwordHash / refreshTokenHash)
        return {
            id: saved.id,
            email: saved.email,
            fullName: saved.fullName,
            phone: saved.phone,
            role: saved.role,
            isActive: saved.isActive,
            createdAt: saved.createdAt,
        };
    }

    async login(dto: LoginDto) {
        const email = dto.email.trim().toLowerCase();

        // 1. Lấy user kèm passwordHash (vì mặc định cột này có select: false)
        const user = await this.userRepo
            .createQueryBuilder('user')
            .addSelect('user.passwordHash')
            .where('user.email = :email', { email })
            .getOne();

        if (!user) {
            throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
        }

        // 2. So sánh mật khẩu thô với bản hash trong DB
        const isPasswordValid = await bcrypt.compare(dto.password, user.passwordHash);
        if (!isPasswordValid) {
            throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
        }

        // 3. Kiểm tra tài khoản có bị khóa không
        if (!user.isActive) {
            throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa');
        }

        // 4. Ký cặp Access Token & Refresh Token
        const tokens = await this.generateTokens(user);

        // 5. Băm Refresh Token bằng SHA-256 và lưu vào DB để phục vụ Refresh & Logout
        await this.userRepo.update(user.id, {
            refreshTokenHash: this.hashToken(tokens.refreshToken),
        });

        return {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            user: {
                id: user.id,
                email: user.email,
                fullName: user.fullName,
                role: user.role,
            },
        };
    }

    async getMe(userId: number) {
        // Vì passwordHash & refreshTokenHash đều có select: false nên findOneBy chỉ trả các cột an toàn
        const user = await this.userRepo.findOneBy({ id: userId });
        if (!user || !user.isActive) {
            throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị khóa');
        }
        return user;
    }

    async refresh(refreshToken?: string) {
        if (!refreshToken) {
            throw new UnauthorizedException('Không tìm thấy Refresh Token');
        }

        let payload: JwtPayload;
        try {
            const refreshSecret = this.configService.getOrThrow<string>(
                'JWT_REFRESH_SECRET',
            );
            payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
                secret: refreshSecret,
            });
        } catch {
            throw new UnauthorizedException(
                'Refresh Token không hợp lệ hoặc đã hết hạn',
            );
        }

        const user = await this.userRepo
            .createQueryBuilder('user')
            .addSelect('user.refreshTokenHash')
            .where('user.id = :id', { id: payload.sub })
            .getOne();

        if (!user || !user.isActive || !user.refreshTokenHash) {
            throw new UnauthorizedException('Phiên đăng nhập không còn hiệu lực');
        }

        const incomingHash = this.hashToken(refreshToken);
        if (incomingHash !== user.refreshTokenHash) {
            // Phát hiện token cũ bị dùng lại -> thu hồi luôn phiên trong DB
            await this.userRepo.update(user.id, { refreshTokenHash: null });
            throw new UnauthorizedException('Refresh Token đã bị thu hồi');
        }

        // Xoay vòng token: cấp cặp mới và ghi đè hash mới
        const tokens = await this.generateTokens(user);
        await this.userRepo.update(user.id, {
            refreshTokenHash: this.hashToken(tokens.refreshToken),
        });

        return {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            user: {
                id: user.id,
                email: user.email,
                fullName: user.fullName,
                role: user.role,
            },
        };
    }

    async logout(refreshToken?: string) {
        if (refreshToken) {
            try {
                const refreshSecret = this.configService.getOrThrow<string>(
                    'JWT_REFRESH_SECRET',
                );
                const payload = await this.jwtService.verifyAsync<JwtPayload>(
                    refreshToken,
                    { secret: refreshSecret },
                );
                await this.userRepo.update(payload.sub, { refreshTokenHash: null });
            } catch {
                // Token hết hạn/lỗi thì vẫn cho dọn cookie ở controller bình thường
            }
        }

        return { message: 'Đăng xuất thành công' };
    }

    // Tách helper dùng chung cho cả login và refresh ở Bước 1.4
    private async generateTokens(user: User) {
        // sub (Subject) là chuẩn JWT đại diện cho ID người dùng
        const payload: JwtPayload = {
            sub: user.id,
            email: user.email,
            role: user.role,
        };

        const accessSecret = this.configService.getOrThrow<string>(
            'JWT_ACCESS_SECRET',
        );
        const accessExpiresIn = this.configService.get(
            'JWT_ACCESS_EXPIRES_IN',
            '15m',
        ) as JwtSignOptions['expiresIn'];

        const refreshSecret = this.configService.getOrThrow<string>(
            'JWT_REFRESH_SECRET',
        );
        const refreshExpiresIn = this.configService.get(
            'JWT_REFRESH_EXPIRES_IN',
            '7d',
        ) as JwtSignOptions['expiresIn'];

        const [accessToken, refreshToken] = await Promise.all([
            this.jwtService.signAsync(payload, {
                secret: accessSecret,
                expiresIn: accessExpiresIn,
            }),
            this.jwtService.signAsync(payload, {
                secret: refreshSecret,
                expiresIn: refreshExpiresIn,
            }),
        ]);

        return { accessToken, refreshToken };
    }

    private hashToken(token: string): string {
        return createHash('sha256').update(token).digest('hex');
    }
}