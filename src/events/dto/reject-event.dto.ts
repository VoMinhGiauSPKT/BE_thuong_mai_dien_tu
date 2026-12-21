import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';
import { trimString } from '../../common/utils/transform.util.js';

export class RejectEventDto {
  @Transform(trimString)
  @IsString({ message: 'Lý do từ chối phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập lý do từ chối' })
  rejectionReason: string;
}
