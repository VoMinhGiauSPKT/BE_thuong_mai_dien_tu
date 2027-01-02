import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('banner_slots')
export class BannerSlot {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'slot_number', type: 'int', unique: true })
  slotNumber: number;

  @Column({ type: 'varchar', length: 100 })
  label: string;

  @Column({
    name: 'price_per_week',
    type: 'decimal',
    precision: 12,
    scale: 2,
  })
  pricePerWeek: string;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
