import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  parseOptionalBoolean,
  trimString,
  trimToNull,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { MaxWords } from '../../common/validators/max-words.validator.js';
import { MAX_CATEGORY_DESCRIPTION_WORDS } from '../categories.constants.js';

export class UpdateCategoryDto {
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Tên danh mục phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tên danh mục không được để trống' })
  @MaxLength(100, { message: 'Tên danh mục tối đa 100 ký tự' })
  name?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString({ message: 'Slug phải là chuỗi ký tự' })
  @MaxLength(120, { message: 'Slug tối đa 120 ký tự' })
  slug?: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Mô tả phải là chuỗi ký tự' })
  @MaxWords(MAX_CATEGORY_DESCRIPTION_WORDS, {
    message: `Mô tả danh mục không được vượt quá ${MAX_CATEGORY_DESCRIPTION_WORDS} từ`,
  })
  description?: string | null;

  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  isActive?: boolean;
}
