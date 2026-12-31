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
import { BCRYPT_SALT_ROUNDS } from '../common/constants/security.constants.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../security-logs/enums/security-event-type.enum.js';
import { SecurityLogService } from '../security-logs/security-log.service.js';
import { User } from '../users/entities/user.entity.js';
import { OrganizerStatus } from '../users/enums/organizer-status.enum.js';
import { serializeUser } from '../users/users.serializer.js';
import {
  DEFAULT_JWT_ACCESS_EXPIRES_IN,
  DEFAULT_JWT_REFRESH_EXPIRES_IN,
} from './auth.constants.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly securityLogService: SecurityLogService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase();

    const existing = await this.userRepo.findOneBy({ email });
    if (existing) {
      throw new ConflictException('Email đã được sử dụng');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);

    const user = this.userRepo.create({
      email,
      passwordHash,
      fullName: dto.fullName,
      phone: dto.phone ?? null,
      role: UserRole.CUSTOMER,
      organizerStatus: OrganizerStatus.NONE,
    });

    try {
      const saved = await this.userRepo.save(user);
      return {
        message: 'Đăng ký tài khoản thành công',
        user: serializeUser(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException('Email đã được sử dụng');
      }
      throw error;
    }
  }

  private logLoginFailure(
    email: string,
    detail: string,
    severity: SecurityLogSeverity,
    userId?: number,
  ): void {
    void this.securityLogService.logEvent({
      eventType: SecurityEventType.LOGIN_FAILED,
      severity,
      userId,
      actorEmail: email,
      detail,
    });
  }

  async login(dto: LoginDto) {
    const email = dto.email.toLowerCase();

    const user = await this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();

    if (!user) {
      this.logLoginFailure(
        email,
        `Đăng nhập thất bại: không tìm thấy tài khoản ${email}`,
        SecurityLogSeverity.WARNING,
      );
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }

    const isPasswordValid = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      this.logLoginFailure(
        email,
        `Đăng nhập thất bại: sai mật khẩu cho tài khoản ${email}`,
        SecurityLogSeverity.WARNING,
        user.id,
      );
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }

    if (!user.isActive) {
      this.logLoginFailure(
        email,
        `Tài khoản bị khóa ${email} cố gắng đăng nhập`,
        SecurityLogSeverity.CRITICAL,
        user.id,
      );
      throw new UnauthorizedException('Tài khoản đã bị vô hiệu hóa');
    }

    return this.issueTokensForUser(user);
  }

  async getMe(userId: number) {
    const user = await this.userRepo.findOneBy({ id: userId });
    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Tài khoản không tồn tại hoặc đã bị khóa',
      );
    }
    return serializeUser(user);
  }

  async refresh(refreshToken?: string) {
    if (!refreshToken) {
      throw new UnauthorizedException('Không tìm thấy Refresh Token');
    }

    let payload: JwtPayload;
    try {
      payload = await this.verifyRefreshToken(refreshToken);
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

    if (this.hashToken(refreshToken) !== user.refreshTokenHash) {
      await this.userRepo.update(user.id, { refreshTokenHash: null });
      throw new UnauthorizedException('Refresh Token đã bị thu hồi');
    }

    return this.issueTokensForUser(user);
  }

  async logout(refreshToken?: string) {
    if (refreshToken) {
      try {
        const payload = await this.verifyRefreshToken(refreshToken);
        await this.userRepo.update(payload.sub, { refreshTokenHash: null });
      } catch {
        // Token hết hạn hoặc không hợp lệ thì vẫn cho xóa cookie ở controller
      }
    }

    return { message: 'Đăng xuất thành công' };
  }

  // Gộp chung bước ký cặp token + lưu hash refresh token + format user trả về
  private async issueTokensForUser(user: User) {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };

    const accessSecret =
      this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const accessExpiresIn = this.configService.get(
      'JWT_ACCESS_EXPIRES_IN',
      DEFAULT_JWT_ACCESS_EXPIRES_IN,
    ) as JwtSignOptions['expiresIn'];

    const refreshSecret =
      this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');
    const refreshExpiresIn = this.configService.get(
      'JWT_REFRESH_EXPIRES_IN',
      DEFAULT_JWT_REFRESH_EXPIRES_IN,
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

    await this.userRepo.update(user.id, {
      refreshTokenHash: this.hashToken(refreshToken),
    });

    return {
      accessToken,
      refreshToken,
      user: serializeUser(user),
    };
  }

  private verifyRefreshToken(token: string): Promise<JwtPayload> {
    const refreshSecret =
      this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');
    return this.jwtService.verifyAsync<JwtPayload>(token, {
      secret: refreshSecret,
    });
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
