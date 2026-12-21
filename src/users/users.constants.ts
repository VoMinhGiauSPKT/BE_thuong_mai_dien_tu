import { MAX_LONG_TEXT_WORDS } from '../common/constants/validation.constants.js';

export const MAX_ORGANIZATION_BIO_WORDS = MAX_LONG_TEXT_WORDS;

export const USER_SORT_COLUMNS: Record<string, string> = {
  id: 'user.id',
  fullName: 'user.fullName',
  email: 'user.email',
  phone: 'user.phone',
  role: 'user.role',
  organizerStatus: 'user.organizerStatus',
  organizationName: 'user.organizationName',
  isActive: 'user.isActive',
  createdAt: 'user.createdAt',
};
