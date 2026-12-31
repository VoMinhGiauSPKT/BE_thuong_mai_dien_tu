import { Transform } from 'class-transformer';
import { ValidateIf } from 'class-validator';
import { IsImageUrl } from '../../common/decorators/is-image-url.decorator.js';
import { trimToNull } from '../../common/utils/transform.util.js';

export class UpdateSeatMapDto {
  @Transform(trimToNull)
  @ValidateIf((dto: UpdateSeatMapDto) => dto.seatMapUrl !== null)
  @IsImageUrl({ label: 'seatMapUrl', transformNull: false })
  seatMapUrl: string | null;
}
