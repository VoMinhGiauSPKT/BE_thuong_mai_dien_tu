import { InitCoreSchema1798100000000 } from './1798100000000-InitCoreSchema.js';
import { CreateComplaintsTables1798200000000 } from './1798200000000-CreateComplaintsTables.js';
import { RemoveOrganizerReplyColumns1798300000000 } from './1798300000000-RemoveOrganizerReplyColumns.js';
import { AddAdminIntakeReplyColumns1798400000000 } from './1798400000000-AddAdminIntakeReplyColumns.js';
import { RemoveResolutionTypeColumn1798500000000 } from './1798500000000-RemoveResolutionTypeColumn.js';
import { SplitComplaintTargetsAndOrganizerReply1798600000000 } from './1798600000000-SplitComplaintTargetsAndOrganizerReply.js';
import { SimplifyComplaintsToAdminOnly1798700000000 } from './1798700000000-SimplifyComplaintsToAdminOnly.js';
import { AddEventHotlineColumn1798800000000 } from './1798800000000-AddEventHotlineColumn.js';
import { CreateVouchersTablesAndOrderColumns1798900000000 } from './1798900000000-CreateVouchersTablesAndOrderColumns.js';
import { CreateEventPayoutsTable1799000000000 } from './1799000000000-CreateEventPayoutsTable.js';
import { AddPayoutProofImageAndDropNote1799100000000 } from './1799100000000-AddPayoutProofImageAndDropNote.js';
import { AddPayoutNoteColumn1799200000000 } from './1799200000000-AddPayoutNoteColumn.js';
import { CreateTrafficVisitsTable1799300000000 } from './1799300000000-CreateTrafficVisitsTable.js';
import { AddEventTrackingAndOrderAttribution1799400000000 } from './1799400000000-AddEventTrackingAndOrderAttribution.js';
import { AddTicketTierMapShapeColumn1799500000000 } from './1799500000000-AddTicketTierMapShapeColumn.js';
import { CreateStaffReportsTable1799600000000 } from './1799600000000-CreateStaffReportsTable.js';
import { AddStaffReportMultiOrdersAndAssignments1799700000000 } from './1799700000000-AddStaffReportMultiOrdersAndAssignments.js';
import { CreateBannerAdsTables1799800000000 } from './1799800000000-CreateBannerAdsTables.js';

export const DB_MIGRATIONS = [
  InitCoreSchema1798100000000,
  CreateComplaintsTables1798200000000,
  RemoveOrganizerReplyColumns1798300000000,
  AddAdminIntakeReplyColumns1798400000000,
  RemoveResolutionTypeColumn1798500000000,
  SplitComplaintTargetsAndOrganizerReply1798600000000,
  SimplifyComplaintsToAdminOnly1798700000000,
  AddEventHotlineColumn1798800000000,
  CreateVouchersTablesAndOrderColumns1798900000000,
  CreateEventPayoutsTable1799000000000,
  AddPayoutProofImageAndDropNote1799100000000,
  AddPayoutNoteColumn1799200000000,
  CreateTrafficVisitsTable1799300000000,
  AddEventTrackingAndOrderAttribution1799400000000,
  AddTicketTierMapShapeColumn1799500000000,
  CreateStaffReportsTable1799600000000,
  AddStaffReportMultiOrdersAndAssignments1799700000000,
  CreateBannerAdsTables1799800000000,
];
