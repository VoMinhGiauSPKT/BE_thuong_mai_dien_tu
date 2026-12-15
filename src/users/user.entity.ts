import {
    Column,
    CreateDateColumn,
    Entity,
    JoinColumn,
    ManyToOne,
    OneToMany,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
    type Relation,
} from 'typeorm';

export enum UserRole {
    ADMIN = 'ADMIN',
    ORGANIZER = 'ORGANIZER',
    STAFF = 'STAFF',
    CUSTOMER = 'CUSTOMER',
}

export enum OrganizerStatus {
    NONE = 'NONE',
    PENDING = 'PENDING',
    APPROVED = 'APPROVED',
    REJECTED = 'REJECTED',
}

@Entity('users')
export class User {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ type: 'varchar', length: 255, unique: true })
    email: string;

    @Column({
        name: 'password_hash',
        type: 'varchar',
        length: 255,
        select: false,
    })
    passwordHash: string;

    @Column({ name: 'full_name', type: 'varchar', length: 150 })
    fullName: string;

    @Column({ type: 'varchar', length: 20, nullable: true })
    phone: string | null;

    @Column({
        type: 'enum',
        enum: UserRole,
        default: UserRole.CUSTOMER,
    })
    role: UserRole;

    @Column({
        name: 'organizer_status',
        type: 'enum',
        enum: OrganizerStatus,
        default: OrganizerStatus.NONE,
    })
    organizerStatus: OrganizerStatus;

    @Column({
        name: 'organization_name',
        type: 'varchar',
        length: 200,
        nullable: true,
    })
    organizationName: string | null;

    @Column({ name: 'organization_bio', type: 'text', nullable: true })
    organizationBio: string | null;

    @Column({
        name: 'organizer_rejection_reason',
        type: 'text',
        nullable: true,
    })
    organizerRejectionReason: string | null;

    @Column({ name: 'parent_organizer_id', type: 'int', nullable: true })
    parentOrganizerId: number | null;

    @ManyToOne(() => User, (user) => user.staffMembers, {
        nullable: true,
        onDelete: 'SET NULL',
    })
    @JoinColumn({ name: 'parent_organizer_id' })
    parentOrganizer: Relation<User | null>;

    @OneToMany(() => User, (user) => user.parentOrganizer)
    staffMembers: Relation<User[]>;

    @Column({ name: 'is_active', type: 'boolean', default: true })
    isActive: boolean;

    @Column({
        name: 'refresh_token_hash',
        type: 'varchar',
        length: 255,
        nullable: true,
        select: false,
    })
    refreshTokenHash: string | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}