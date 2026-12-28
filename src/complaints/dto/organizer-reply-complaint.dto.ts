import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { trimString } from '../../common/utils/transform.util.js';
import { MAX_ORGANIZER_REPLY_LENGTH } from '../complaints.constants.js';

export class OrganizerReplyComplaintDto {
  @Transform(trimString)
  @IsString({ message: 'Nội dung phản hồi phải là chuỗi ký tự' })
  @MinLength(1, { message: 'Vui lòng nhập nội dung phản hồi cho khách hàng' })
  @MaxLength(MAX_ORGANIZER_REPLY_LENGTH, {
    message: `Nội dung phản hồi tối đa ${MAX_ORGANIZER_REPLY_LENGTH} ký tự`,
  })
  reply: string;
}
