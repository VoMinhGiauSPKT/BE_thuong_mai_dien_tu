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
import { UserRole } from '../common/enums/user-role.enum.js';
import {
    escapeLikePattern,
    paginateQuery,
} from '../common/utils/query.util.js';
import { countWords } from '../common/utils/string.util.js';
import { ApproveOrganizerDto } from './dto/approve-organizer.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { GetUsersQueryDto } from './dto/get-users-query.dto.js';
import { RequestOrganizerDto } from './dto/request-organizer.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';
import { OrganizerStatus, User } from './user.entity.js';
import { serializeUser } from './user.serializer.js';
import {
    MAX_ORGANIZATION_BIO_WORDS,
    USER_SORT_COLUMNS,
} from './users.constants.js';

@Injectable()
export class UsersService {
    constructor(
        @InjectRepository(User)
        private readonly userRepo: Repository<User>,
    ) { }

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

        const trimmedBio = dto.organizationBio?.trim() || null;
        if (trimmedBio && countWords(trimmedBio) > MAX_ORGANIZATION_BIO_WORDS) {
            throw new BadRequestException(
                `Giới thiệu / Fanpage không được vượt quá ${MAX_ORGANIZATION_BIO_WORDS} từ`,
            );
        }

        user.organizationName = dto.organizationName.trim();
        user.organizationBio = trimmedBio;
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
        const user = await this.userRepo.findOneBy({ id: targetUserId });
        if (!user) {
            throw new NotFoundException('Không tìm thấy người dùng');
        }

        if (user.organizerStatus !== OrganizerStatus.PENDING) {
            throw new BadRequestException(
                'Người dùng này không ở trạng thái chờ duyệt Nhà tổ chức',
            );
        }

        if (dto.approved) {
            user.role = UserRole.ORGANIZER;
            user.organizerStatus = OrganizerStatus.APPROVED;
            user.organizerRejectionReason = null;
        } else {
            const reason = dto.rejectionReason?.trim();
            if (!reason) {
                throw new BadRequestException('Vui lòng nhập lý do từ chối');
            }
            user.role = UserRole.CUSTOMER;
            user.organizerStatus = OrganizerStatus.REJECTED;
            user.organizerRejectionReason = reason;
        }

        const saved = await this.userRepo.save(user);

        return {
            message: dto.approved
                ? 'Đã phê duyệt tài khoản lên người tổ chức'
                : 'Đã từ chối yêu cầu nâng cấp người tổ chức',
            user: serializeUser(saved),
        };
    }

    // API 5: ORGANIZER tạo tài khoản nhân viên STAFF trực thuộc mình
    async createStaff(organizerId: number, dto: CreateStaffDto) {
        const email = dto.email.trim().toLowerCase();

        const existing = await this.userRepo.findOneBy({ email });
        if (existing) {
            throw new ConflictException('Email nhân viên đã được sử dụng');
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);

        const staff = this.userRepo.create({
            email,
            passwordHash,
            fullName: dto.fullName.trim(),
            phone: dto.phone?.trim() || null,
            role: UserRole.STAFF,
            organizerStatus: OrganizerStatus.NONE,
            parentOrganizerId: organizerId,
        });

        const saved = await this.userRepo.save(staff);

        return serializeUser(saved);
    }

    private async queryPaginatedUsers(
        qb: SelectQueryBuilder<User>,
        query: GetUsersQueryDto,
    ) {
        if (query.fullName) {
            qb.andWhere('user.fullName LIKE :fullName', {
                fullName: `%${escapeLikePattern(query.fullName)}%`,
            });
        }

        if (query.email) {
            qb.andWhere('user.email LIKE :email', {
                email: `%${escapeLikePattern(query.email)}%`,
            });
        }

        if (query.phone) {
            qb.andWhere('user.phone LIKE :phone', {
                phone: `%${escapeLikePattern(query.phone)}%`,
            });
        }

        if (query.organizationName) {
            qb.andWhere('user.organizationName LIKE :organizationName', {
                organizationName: `%${escapeLikePattern(query.organizationName)}%`,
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
        if (!user) {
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

        if (user.role === UserRole.ADMIN) {
            throw new BadRequestException(
                'Không thể thay đổi trạng thái tài khoản quản trị viên',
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