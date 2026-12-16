import type { User } from './user.entity.js';

export function serializeUser(user: User) {
    return {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        organizerStatus: user.organizerStatus,
        organizationName: user.organizationName,
        organizationBio: user.organizationBio,
        organizerRejectionReason: user.organizerRejectionReason,
        parentOrganizerId: user.parentOrganizerId,
        isActive: user.isActive,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
    };
}
