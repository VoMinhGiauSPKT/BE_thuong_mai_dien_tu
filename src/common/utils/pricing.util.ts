import { PLATFORM_FEE_RATE } from '../constants/platform.constants.js';

export function calculateIntegerFeeBreakdown(billableAmount: number): {
  platformFee: number;
  organizerNetAmount: number;
} {
  const normalizedBillable = Math.max(0, Math.round(billableAmount));
  const platformFee = Math.round(normalizedBillable * PLATFORM_FEE_RATE);
  const organizerNetAmount = normalizedBillable - platformFee;
  return { platformFee, organizerNetAmount };
}
