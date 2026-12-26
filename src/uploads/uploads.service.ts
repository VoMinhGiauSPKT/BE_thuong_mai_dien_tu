import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { createReadStream } from 'streamifier';
import type { UploadedImageFile } from './interfaces/uploaded-image-file.interface.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  CLOUDINARY_EVENT_FOLDER,
  MAX_IMAGE_FILE_SIZE,
} from './uploads.constants.js';

@Injectable()
export class UploadsService {
  private readonly isConfigured: boolean;

  constructor(private readonly configService: ConfigService) {
    const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.configService.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.configService.get<string>('CLOUDINARY_API_SECRET');

    this.isConfigured = Boolean(cloudName && apiKey && apiSecret);

    if (this.isConfigured) {
      cloudinary.config({
        cloud_name: cloudName,
        api_key: apiKey,
        api_secret: apiSecret,
      });
    }
  }

  async uploadImage(
    file?: UploadedImageFile,
    folder = CLOUDINARY_EVENT_FOLDER,
  ) {
    if (!this.isConfigured) {
      throw new InternalServerErrorException('Thiếu cấu hình Cloudinary');
    }

    if (!file || file.size === 0 || !file.buffer?.length) {
      throw new BadRequestException('Vui lòng chọn tệp ảnh hợp lệ để tải lên');
    }

    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(
        'Chỉ hỗ trợ định dạng ảnh JPG, PNG, WEBP hoặc GIF',
      );
    }

    if (file.size > MAX_IMAGE_FILE_SIZE) {
      const maxMb = Math.round(MAX_IMAGE_FILE_SIZE / (1024 * 1024));
      throw new BadRequestException(`Dung lượng ảnh tối đa là ${maxMb}MB`);
    }

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
        },
        (error, uploadResult) => {
          if (error || !uploadResult) {
            reject(
              new InternalServerErrorException(
                error?.message || 'Không thể tải ảnh lên Cloudinary',
              ),
            );
            return;
          }
          resolve(uploadResult);
        },
      );

      createReadStream(file.buffer).pipe(uploadStream);
    });

    return {
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
    };
  }
}
