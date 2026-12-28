import { InitCoreSchema1798100000000 } from './1798100000000-InitCoreSchema.js';
import { CreateComplaintsTables1798200000000 } from './1798200000000-CreateComplaintsTables.js';
import { RemoveOrganizerReplyColumns1798300000000 } from './1798300000000-RemoveOrganizerReplyColumns.js';
import { AddAdminIntakeReplyColumns1798400000000 } from './1798400000000-AddAdminIntakeReplyColumns.js';
import { RemoveResolutionTypeColumn1798500000000 } from './1798500000000-RemoveResolutionTypeColumn.js';
import { SplitComplaintTargetsAndOrganizerReply1798600000000 } from './1798600000000-SplitComplaintTargetsAndOrganizerReply.js';

export const DB_MIGRATIONS = [
  InitCoreSchema1798100000000,
  CreateComplaintsTables1798200000000,
  RemoveOrganizerReplyColumns1798300000000,
  AddAdminIntakeReplyColumns1798400000000,
  RemoveResolutionTypeColumn1798500000000,
  SplitComplaintTargetsAndOrganizerReply1798600000000,
];
