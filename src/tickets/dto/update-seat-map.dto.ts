import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import {
  IMAGE_URL_REGEX,
  MAX_IMAGE_URL_LENGTH,
} from '../../common/constants/validation.constants.js';
import { trimToNull } from '../../common/utils/transform.util.js';

export class UpdateSeatMapDto {
  @Transform(trimToNull)
  @ValidateIf((dto: UpdateSeatMapDto) => dto.seatMapUrl !== null)
  @IsString({ message: 'seatMapUrl phải là chuỗi ký tự' })
  @MaxLength(MAX_IMAGE_URL_LENGTH, {
    message: `seatMapUrl tối đa ${MAX_IMAGE_URL_LENGTH} ký tự`,
  })
  @Matches(IMAGE_URL_REGEX, {
    message: 'seatMapUrl phải là URL http(s):// hoặc đường dẫn / hợp lệ',
  })
  seatMapUrl: string | null;
}
