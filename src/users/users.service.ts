import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { ApproveOrganizerDto } from './dto/approve-organizer.dto.js';
import { CreateStaffDto } from './dto/create-staff.dto.js';
import { RequestOrganizerDto } from './dto/request-organizer.dto.js';
import { OrganizerStatus, User, UserRole } from './user.entity.js';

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

        user.phone = dto.phone.trim();
        user.organizationName = dto.organizationName.trim();
        user.organizationBio = dto.organizationBio?.trim() || null;
        user.organizerStatus = OrganizerStatus.PENDING;
        user.organizerRejectionReason = null;

        const saved = await this.userRepo.save(user);

        return {
            message: 'Đã gửi yêu cầu trở thành Nhà tổ chức, vui lòng chờ Admin duyệt',
            user: saved,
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
            user.role = UserRole.CUSTOMER;
            user.organizerStatus = OrganizerStatus.REJECTED;
            user.organizerRejectionReason = dto.rejectionReason?.trim() || null;
        }

        const saved = await this.userRepo.save(user);

        return {
            message: dto.approved
                ? 'Đã phê duyệt tài khoản lên người tổ chức'
                : 'Đã từ chối yêu cầu nâng cấp người tổ chức',
            user: saved,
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

        return {
            id: saved.id,
            email: saved.email,
            fullName: saved.fullName,
            phone: saved.phone,
            role: saved.role,
            parentOrganizerId: saved.parentOrganizerId,
            isActive: saved.isActive,
            createdAt: saved.createdAt,
        };
    }

    // Lấy danh sách user đang chờ Admin duyệt lên Organizer
    getOrganizerRequests() {
        return this.userRepo.find({
            where: { organizerStatus: OrganizerStatus.PENDING },
            order: { updatedAt: 'DESC' },
        });
    }

    // Lấy danh sách STAFF thuộc về Organizer hiện tại
    getStaffByOrganizer(organizerId: number) {
        return this.userRepo.find({
            where: {
                role: UserRole.STAFF,
                parentOrganizerId: organizerId,
            },
            order: { createdAt: 'DESC' },
        });
    }
}