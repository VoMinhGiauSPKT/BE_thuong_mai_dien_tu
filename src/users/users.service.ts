import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { BCRYPT_SALT_ROUNDS } from '../common/constants/security.constants.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import { NotificationMailService } from '../mail/services/notification-mail.service.js';
import { ApproveOrganizerDto } from './dto/approve-organizer.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { GetUsersQueryDto } from './dto/get-users-query.dto.js';
import { RequestOrganizerDto } from './dto/request-organizer.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';
import { User } from './entities/user.entity.js';
import { OrganizerStatus } from './enums/organizer-status.enum.js';
import { serializeUser } from './users.serializer.js';
import { USER_SORT_COLUMNS } from './users.constants.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly notificationMailService: NotificationMailService,
  ) {}

  // API 3: CUSTOMER gửi yêu cầu nâng cấp lên ORGANIZER
  async requestOrganizer(userId: number, dto: RequestOrganizerDto) {
    const user = await this.userRepo.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    if (user.role !== UserRole.CUSTOMER) {
      throw new BadRequestException(
        'Chỉ tài khoản CUSTOMER mới có thể gửi yêu cầu làm Nhà tổ chức',
      );
    }

    if (user.organizerStatus === OrganizerStatus.PENDING) {
      throw new BadRequestException(
        'Yêu cầu nâng cấp của bạn đang chờ Admin phê duyệt',
      );
    }

    user.organizationName = dto.organizationName;
    user.organizationBio = dto.organizationBio ?? null;
    user.organizerStatus = OrganizerStatus.PENDING;
    user.organizerRejectionReason = null;

    const saved = await this.userRepo.save(user);

    return {
      message: 'Đã gửi yêu cầu trở thành Nhà tổ chức, vui lòng chờ Admin duyệt',
      user: serializeUser(saved),
    };
  }

  // API 4: ADMIN phê duyệt hoặc từ chối yêu cầu nâng cấp ORGANIZER
  async approveOrganizer(targetUserId: number, dto: ApproveOrganizerDto) {
    const saved = await this.userRepo.manager.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: targetUserId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        throw new NotFoundException('Không tìm thấy người dùng');
      }

      if (user.organizerStatus !== OrganizerStatus.PENDING) {
        throw new BadRequestException(
          'Người dùng này không ở trạng thái chờ duyệt Nhà tổ chức',
        );
      }

      if (dto.approved) {
        if (!user.isActive) {
          throw new BadRequestException(
            'Không thể phê duyệt tài khoản đang bị khóa',
          );
        }
        user.role = UserRole.ORGANIZER;
        user.organizerStatus = OrganizerStatus.APPROVED;
        user.organizerRejectionReason = null;
      } else {
        user.role = UserRole.CUSTOMER;
        user.organizerStatus = OrganizerStatus.REJECTED;
        user.organizerRejectionReason = dto.rejectionReason!.trim();
      }

      return manager.save(User, user);
    });

    void this.notificationMailService.sendOrganizerDecisionEmail(
      saved.id,
      dto.approved,
      saved.organizerRejectionReason,
    );

    return {
      message: dto.approved
        ? 'Đã phê duyệt tài khoản lên người tổ chức'
        : 'Đã từ chối yêu cầu nâng cấp người tổ chức',
      user: serializeUser(saved),
    };
  }

  // API 5: ORGANIZER tạo tài khoản nhân viên STAFF trực thuộc mình
  async createStaff(organizerId: number, dto: CreateStaffDto) {
    const email = dto.email.toLowerCase();

    const existing = await this.userRepo.findOneBy({ email });
    if (existing) {
      throw new ConflictException('Email nhân viên đã được sử dụng');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);

    const staff = this.userRepo.create({
      email,
      passwordHash,
      fullName: dto.fullName,
      phone: dto.phone ?? null,
      role: UserRole.STAFF,
      organizerStatus: OrganizerStatus.NONE,
      parentOrganizerId: organizerId,
    });

    try {
      const saved = await this.userRepo.save(staff);
      return {
        message: 'Tạo tài khoản nhân viên thành công',
        user: serializeUser(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException('Email nhân viên đã được sử dụng');
      }
      throw error;
    }
  }

  private async queryPaginatedUsers(
    qb: SelectQueryBuilder<User>,
    query: GetUsersQueryDto,
  ) {
    if (query.fullName) {
      qb.andWhere('user.fullName LIKE :fullName', {
        fullName: toLikePattern(query.fullName),
      });
    }

    if (query.email) {
      qb.andWhere('user.email LIKE :email', {
        email: toLikePattern(query.email),
      });
    }

    if (query.phone) {
      qb.andWhere('user.phone LIKE :phone', {
        phone: toLikePattern(query.phone),
      });
    }

    if (query.organizationName) {
      qb.andWhere('user.organizationName LIKE :organizationName', {
        organizationName: toLikePattern(query.organizationName),
      });
    }

    if (query.role?.length) {
      qb.andWhere('user.role IN (:...roles)', {
        roles: query.role,
      });
    }

    if (query.organizerStatus?.length) {
      qb.andWhere('user.organizerStatus IN (:...organizerStatuses)', {
        organizerStatuses: query.organizerStatus,
      });
    }

    if (query.isActive !== undefined) {
      qb.andWhere('user.isActive = :isActive', {
        isActive: query.isActive,
      });
    }

    const result = await paginateQuery(qb, query, USER_SORT_COLUMNS);
    return {
      data: result.data.map(serializeUser),
      meta: result.meta,
    };
  }

  private async applyUserActiveStatus(userId: number, isActive: boolean) {
    await this.userRepo.update(userId, {
      isActive,
      ...(isActive ? {} : { refreshTokenHash: null }),
    });

    const updatedUser = await this.userRepo.findOneByOrFail({ id: userId });

    return {
      message: isActive
        ? 'Đã mở khóa tài khoản thành công'
        : 'Đã khóa tài khoản thành công',
      user: serializeUser(updatedUser),
    };
  }

  // Lấy danh sách user cho Admin (tìm kiếm, lọc, sắp xếp và phân trang)
  getUsers(query: GetUsersQueryDto) {
    const qb = this.userRepo.createQueryBuilder('user');

    // Không hiển thị tài khoản ADMIN và STAFF trong bảng quản lý sàn
    qb.andWhere('user.role NOT IN (:...excludedRoles)', {
      excludedRoles: [UserRole.ADMIN, UserRole.STAFF],
    });

    return this.queryPaginatedUsers(qb, query);
  }

  // Lấy chi tiết 1 người dùng theo ID cho Admin
  async getUserById(userId: number) {
    const user = await this.userRepo.findOneBy({ id: userId });
    if (!user || user.role === UserRole.ADMIN || user.role === UserRole.STAFF) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }
    return serializeUser(user);
  }

  // Khóa hoặc mở khóa tài khoản người dùng (Admin)
  async updateUserStatus(
    targetUserId: number,
    adminId: number,
    dto: UpdateUserStatusDto,
  ) {
    const user = await this.userRepo.findOneBy({ id: targetUserId });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    if (user.id === adminId) {
      throw new BadRequestException(
        'Không thể tự khóa tài khoản của chính mình',
      );
    }

    if (user.role === UserRole.ADMIN || user.role === UserRole.STAFF) {
      throw new BadRequestException(
        'Không thể thay đổi trạng thái tài khoản quản trị viên hoặc nhân viên tại đây',
      );
    }

    return this.applyUserActiveStatus(user.id, dto.isActive);
  }

  // Khóa hoặc mở khóa tài khoản STAFF thuộc về Organizer hiện tại
  async updateStaffStatus(
    staffId: number,
    organizerId: number,
    dto: UpdateUserStatusDto,
  ) {
    const staff = await this.userRepo.findOneBy({ id: staffId });
    if (!staff) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }

    if (
      staff.role !== UserRole.STAFF ||
      staff.parentOrganizerId !== organizerId
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền thay đổi trạng thái nhân viên này',
      );
    }

    return this.applyUserActiveStatus(staff.id, dto.isActive);
  }

  // Lấy danh sách user đang chờ Admin duyệt lên Organizer
  async getOrganizerRequests() {
    const users = await this.userRepo.find({
      where: { organizerStatus: OrganizerStatus.PENDING },
      order: { updatedAt: 'DESC' },
    });
    return users.map(serializeUser);
  }

  // Lấy danh sách STAFF thuộc về Organizer hiện tại (lọc, sắp xếp, phân trang)
  getStaffByOrganizer(organizerId: number, query: GetUsersQueryDto) {
    const qb = this.userRepo.createQueryBuilder('user');
    qb.where('user.role = :role', { role: UserRole.STAFF }).andWhere(
      'user.parentOrganizerId = :organizerId',
      { organizerId },
    );

    return this.queryPaginatedUsers(qb, query);
  }
}
