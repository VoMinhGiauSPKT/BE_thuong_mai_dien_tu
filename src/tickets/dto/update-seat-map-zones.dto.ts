import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { parseOptionalNumber } from '../../common/utils/transform.util.js';
import type { SeatMapShape } from '../interfaces/seat-map-shape.interface.js';
import {
  MAX_TIERS_PER_EVENT,
  SEAT_MAP_MAX_GROUP_SHAPES,
  SEAT_MAP_MAX_POINTS,
  SEAT_MAP_MIN_POINTS,
} from '../tickets.constants.js';
import { isValidSeatMapShape } from '../utils/seat-map-shape.util.js';

@ValidatorConstraint({ name: 'isValidSeatMapShape', async: false })
export class IsValidSeatMapShapeConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown): boolean {
    return isValidSeatMapShape(value);
  }

  defaultMessage(): string {
    return `Hình dạng vùng sơ đồ không hợp lệ (hỗ trợ polygon ${SEAT_MAP_MIN_POINTS}–${SEAT_MAP_MAX_POINTS} đỉnh, rect, ellipse, hoặc group tối đa ${SEAT_MAP_MAX_GROUP_SHAPES} vùng con với tọa độ 0–100 và mã màu hex #RRGGBB)`;
  }
}

export class SeatMapZoneItemDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'ticketTierId phải là số nguyên' })
  @Min(1, { message: 'ticketTierId không hợp lệ' })
  ticketTierId: number;

  @ValidateIf((dto: SeatMapZoneItemDto) => dto.mapShape !== null)
  @Validate(IsValidSeatMapShapeConstraint)
  mapShape: SeatMapShape | null;
}

export class UpdateSeatMapZonesDto {
  @IsArray({ message: 'Danh sách vùng sơ đồ phải là mảng' })
  @ArrayMaxSize(MAX_TIERS_PER_EVENT, {
    message: `Tối đa ${MAX_TIERS_PER_EVENT} vùng sơ đồ mỗi sự kiện`,
  })
  @ValidateNested({ each: true })
  @Type(() => SeatMapZoneItemDto)
  zones: SeatMapZoneItemDto[];
}
