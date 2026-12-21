import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { CategoriesService } from './categories.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { GetCategoriesQueryDto } from './dto/get-categories-query.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Public()
  @Get()
  getPublicCategories() {
    return this.categoriesService.getPublicCategories();
  }

  @Public()
  @Get(':slug')
  getPublicCategoryBySlug(@Param('slug') slug: string) {
    return this.categoriesService.getPublicCategoryBySlug(slug);
  }
}

@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Roles(UserRole.ADMIN)
  @Get()
  getAdminCategories(@Query() query: GetCategoriesQueryDto) {
    return this.categoriesService.getAdminCategories(query);
  }

  @Roles(UserRole.ADMIN)
  @Get(':id')
  getAdminCategoryById(@Param('id', ParseIntPipe) id: number) {
    return this.categoriesService.getAdminCategoryById(id);
  }

  @Roles(UserRole.ADMIN)
  @Post()
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.categoriesService.createCategory(dto);
  }

  @Roles(UserRole.ADMIN)
  @Patch(':id')
  updateCategory(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.updateCategory(id, dto);
  }
}
