import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { trimString, trimToNull } from '../../common/utils/transform.util.js';
import { MaxWords } from '../../common/validators/max-words.validator.js';
import { MAX_ORGANIZATION_BIO_WORDS } from '../users.constants.js';

export class RequestOrganizerDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Tên đơn vị tổ chức không được để trống' })
  @MaxLength(200)
  organizationName: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxWords(MAX_ORGANIZATION_BIO_WORDS, {
    message: `Giới thiệu / Fanpage không được vượt quá ${MAX_ORGANIZATION_BIO_WORDS} từ`,
  })
  organizationBio?: string | null;
}
