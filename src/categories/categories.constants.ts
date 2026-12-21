import { MAX_LONG_TEXT_WORDS } from '../common/constants/validation.constants.js';

export const MAX_CATEGORY_DESCRIPTION_WORDS = MAX_LONG_TEXT_WORDS;

export const CATEGORY_SORT_COLUMNS: Record<string, string> = {
  id: 'category.id',
  name: 'category.name',
  slug: 'category.slug',
  isActive: 'category.isActive',
  createdAt: 'category.createdAt',
  updatedAt: 'category.updatedAt',
};
