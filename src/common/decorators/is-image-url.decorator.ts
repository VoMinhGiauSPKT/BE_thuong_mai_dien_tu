import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength } from 'class-validator';
import {
  IMAGE_URL_REGEX,
  MAX_IMAGE_URL_LENGTH,
} from '../constants/validation.constants.js';
import { trimToNull } from '../utils/transform.util.js';

export interface IsImageUrlOptions {
  label?: string;
  transformNull?: boolean;
}

export function IsImageUrl(options: IsImageUrlOptions = {}) {
  const label = options.label ?? 'URL ảnh';
  const decorators = [
    IsString({ message: `${label} phải là chuỗi` }),
    MaxLength(MAX_IMAGE_URL_LENGTH, {
      message: `${label} tối đa ${MAX_IMAGE_URL_LENGTH} ký tự`,
    }),
    Matches(IMAGE_URL_REGEX, {
      message: `${label} không đúng định dạng`,
    }),
  ];

  if (options.transformNull !== false) {
    decorators.unshift(Transform(trimToNull));
  }

  return applyDecorators(...decorators);
}
