import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, IsUrl, MaxLength } from 'class-validator';
import { trimToUndefined } from '../../common/utils/transform.util.js';

export class CreatePayoutDto {
  @Transform(trimToUndefined)
  @IsString({ message: 'Mã giao dịch không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập mã giao dịch ngân hàng' })
  @MaxLength(100, { message: 'Mã giao dịch tối đa 100 ký tự' })
  transferRef: string;

  @Transform(trimToUndefined)
  @IsString({ message: 'Hình ảnh giao dịch không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng tải lên hình ảnh giao dịch' })
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Đường dẫn hình ảnh giao dịch không hợp lệ' },
  )
  @MaxLength(500, { message: 'Đường dẫn hình ảnh tối đa 500 ký tự' })
  proofImageUrl: string;
}
