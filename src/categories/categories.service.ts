import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import { slugify } from '../common/utils/string.util.js';
import { CATEGORY_SORT_COLUMNS } from './categories.constants.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { GetCategoriesQueryDto } from './dto/get-categories-query.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { Category } from './entities/category.entity.js';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
  ) {}

  getPublicCategories() {
    return this.categoryRepo.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
  }

  async getPublicCategoryBySlug(slug: string) {
    // Cho phép truy cập trang danh mục kể cả khi đã tạm ngừng để không gãy link cũ
    const category = await this.categoryRepo.findOne({
      where: { slug: slug.trim().toLowerCase() },
    });
    if (!category) {
      throw new NotFoundException('Không tìm thấy danh mục');
    }
    return category;
  }

  getAdminCategories(query: GetCategoriesQueryDto) {
    const qb = this.categoryRepo.createQueryBuilder('category');

    if (query.search) {
      qb.andWhere(
        '(category.name LIKE :searchPattern OR category.slug LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.name) {
      qb.andWhere('category.name LIKE :name', {
        name: toLikePattern(query.name),
      });
    }

    if (query.slug) {
      qb.andWhere('category.slug LIKE :slug', {
        slug: toLikePattern(query.slug),
      });
    }

    if (query.isActive !== undefined) {
      qb.andWhere('category.isActive = :isActive', {
        isActive: query.isActive,
      });
    }

    return paginateQuery(
      qb,
      query,
      CATEGORY_SORT_COLUMNS,
      'category.createdAt',
      'DESC',
    );
  }

  async getAdminCategoryById(id: number) {
    const category = await this.categoryRepo.findOneBy({ id });
    if (!category) {
      throw new NotFoundException('Không tìm thấy danh mục');
    }
    return category;
  }

  async createCategory(dto: CreateCategoryDto) {
    const normalizedSlug = slugify(dto.slug ?? dto.name).slice(0, 120);
    if (!normalizedSlug) {
      throw new BadRequestException('Tên hoặc slug danh mục không hợp lệ');
    }

    const existing = await this.categoryRepo.findOneBy({
      slug: normalizedSlug,
    });
    if (existing) {
      throw new ConflictException('Danh mục hoặc slug danh mục đã tồn tại');
    }

    const category = this.categoryRepo.create({
      name: dto.name,
      slug: normalizedSlug,
      description: dto.description ?? null,
      isActive: dto.isActive ?? true,
    });

    try {
      const saved = await this.categoryRepo.save(category);
      return {
        message: 'Tạo danh mục thành công',
        category: saved,
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException('Danh mục hoặc slug danh mục đã tồn tại');
      }
      throw error;
    }
  }

  async updateCategory(id: number, dto: UpdateCategoryDto) {
    const category = await this.categoryRepo.findOneBy({ id });
    if (!category) {
      throw new NotFoundException('Không tìm thấy danh mục');
    }

    if (dto.slug !== undefined) {
      const normalizedSlug = slugify(dto.slug).slice(0, 120);
      if (!normalizedSlug) {
        throw new BadRequestException('Slug danh mục không hợp lệ');
      }
      const duplicate = await this.categoryRepo.findOne({
        where: { slug: normalizedSlug, id: Not(id) },
      });
      if (duplicate) {
        throw new ConflictException('Danh mục hoặc slug danh mục đã tồn tại');
      }
      category.slug = normalizedSlug;
    }

    if (dto.name !== undefined) {
      category.name = dto.name;
    }

    if (dto.description !== undefined) {
      category.description = dto.description;
    }

    if (dto.isActive !== undefined) {
      category.isActive = dto.isActive;
    }

    try {
      const saved = await this.categoryRepo.save(category);
      return {
        message: 'Cập nhật danh mục thành công',
        category: saved,
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException('Danh mục hoặc slug danh mục đã tồn tại');
      }
      throw error;
    }
  }
}
