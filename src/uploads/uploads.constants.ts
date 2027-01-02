export const MAX_IMAGE_FILE_SIZE = 5 * 1024 * 1024; // 5MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const CLOUDINARY_EVENT_FOLDER = 'eventhub/events';
export const CLOUDINARY_COMPLAINT_FOLDER = 'eventhub/complaints';
export const CLOUDINARY_STAFF_REPORT_FOLDER = 'eventhub/staff-reports';
