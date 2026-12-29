import { randomBytes } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { VoucherDiscountType } from './enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from './enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from './enums/voucher-status.enum.js';
import { VoucherVisibility } from './enums/voucher-visibility.enum.js';
import { PLATFORM_FEE_RATE } from '../common/constants/platform.constants.js';
import {
  CODE_RANDOM_ALPHABET,
  CODE_RANDOM_LENGTH,
  MAX_ORGANIZER_DISCOUNT_PERCENT,
  MIN_VIETQR_AMOUNT,
} from './vouchers.constants.js';

export interface VoucherPricingInput {
  issuerType: VoucherIssuerType;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
}

export interface VoucherPricingResult {
  subtotalAmount: number;
  discountAmount: number;
  organizerDiscountAmount: number;
  platformDiscountAmount: number;
  billableAmount: number;
  platformFee: number;
  organizerNetAmount: number;
  totalAmount: number;
  isFreeOrder: boolean;
}

export function normalizeVoucherCode(code: string): string {
  return code.trim().toUpperCase();
}

function generateRandomSuffix(length = CODE_RANDOM_LENGTH): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_RANDOM_ALPHABET[bytes[i] % CODE_RANDOM_ALPHABET.length];
  }
  return out;
}

export function generateVoucherCodeStrings(
  prefix: string,
  count: number,
  options?: { forceSuffix?: boolean; existingCodes?: ReadonlySet<string> },
): string[] {
  const normalizedPrefix = normalizeVoucherCode(prefix);
  if (count <= 0) return [];

  const existing = options?.existingCodes ?? new Set<string>();
  const forceSuffix = options?.forceSuffix ?? false;

  if (count === 1 && !forceSuffix && !existing.has(normalizedPrefix)) {
    return [normalizedPrefix];
  }

  const generated = new Set<string>();
  const maxAttempts = count * 20;
  let attempts = 0;

  while (generated.size < count && attempts < maxAttempts) {
    attempts += 1;
    const candidate = `${normalizedPrefix}-${generateRandomSuffix()}`;
    if (!existing.has(candidate) && !generated.has(candidate)) {
      generated.add(candidate);
    }
  }

  return Array.from(generated);
}

export function resolveOrganizerVoucherStatusOnCreate(
  visibility: VoucherVisibility,
): VoucherStatus {
  return visibility === VoucherVisibility.PUBLIC
    ? VoucherStatus.PENDING_APPROVAL
    : VoucherStatus.ACTIVE;
}

export function resolveOrganizerVoucherStatusOnUpdate(params: {
  previousVisibility: VoucherVisibility;
  nextVisibility: VoucherVisibility;
  currentStatus: VoucherStatus;
}): VoucherStatus {
  if (
    params.previousVisibility === VoucherVisibility.PUBLIC ||
    params.nextVisibility === VoucherVisibility.PUBLIC
  ) {
    return VoucherStatus.PENDING_APPROVAL;
  }
  return params.currentStatus === VoucherStatus.PAUSED
    ? VoucherStatus.PAUSED
    : VoucherStatus.ACTIVE;
}

export function calculateEstimatedMaxBudget(input: {
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  usageLimit: number;
}): number {
  const perOrderMax =
    input.discountType === VoucherDiscountType.FIXED_AMOUNT
      ? Number(input.discountValue)
      : Number(input.maxDiscountAmount ?? 0);
  return Math.max(0, Math.round(perOrderMax) * input.usageLimit);
}

export function calculateIntegerFeeBreakdown(billableAmount: number): {
  platformFee: number;
  organizerNetAmount: number;
} {
  const normalizedBillable = Math.max(0, Math.round(billableAmount));
  const platformFee = Math.round(normalizedBillable * PLATFORM_FEE_RATE);
  const organizerNetAmount = normalizedBillable - platformFee;
  return { platformFee, organizerNetAmount };
}

export function calculateOrderVoucherPricing(
  subtotalAmount: number,
  voucher: VoucherPricingInput,
): VoucherPricingResult {
  const normalizedSubtotal = Math.max(0, Math.round(subtotalAmount));
  const minOrderAmount = Math.max(0, Math.round(Number(voucher.minOrderAmount)));

  if (normalizedSubtotal < minOrderAmount) {
    throw new BadRequestException(
      `Đơn hàng cần tối thiểu ${minOrderAmount.toLocaleString('vi-VN')} ₫ để áp dụng mã này`,
    );
  }

  let rawDiscount = 0;
  if (voucher.discountType === VoucherDiscountType.PERCENT) {
    rawDiscount = Math.floor(
      (normalizedSubtotal * Number(voucher.discountValue)) / 100,
    );
    if (voucher.maxDiscountAmount !== null) {
      rawDiscount = Math.min(
        rawDiscount,
        Math.floor(Number(voucher.maxDiscountAmount)),
      );
    }
  } else {
    rawDiscount = Math.floor(Number(voucher.discountValue));
  }

  let organizerDiscountAmount = 0;
  let platformDiscountAmount = 0;

  if (voucher.issuerType === VoucherIssuerType.ORGANIZER) {
    const organizerCap = Math.floor(
      (normalizedSubtotal * MAX_ORGANIZER_DISCOUNT_PERCENT) / 100,
    );
    organizerDiscountAmount = Math.max(
      0,
      Math.min(normalizedSubtotal, organizerCap, rawDiscount),
    );
  } else {
    platformDiscountAmount = Math.max(
      0,
      Math.min(normalizedSubtotal, rawDiscount),
    );
  }

  const discountAmount = organizerDiscountAmount + platformDiscountAmount;
  const billableAmount = normalizedSubtotal - organizerDiscountAmount;
  const { platformFee, organizerNetAmount } =
    calculateIntegerFeeBreakdown(billableAmount);
  const totalAmount = billableAmount - platformDiscountAmount;

  if (totalAmount > 0 && totalAmount < MIN_VIETQR_AMOUNT) {
    throw new BadRequestException(
      `Số tiền thanh toán chuyển khoản tối thiểu là ${MIN_VIETQR_AMOUNT.toLocaleString('vi-VN')} ₫ (hoặc giảm về 0 ₫ để nhận vé miễn phí)`,
    );
  }

  return {
    subtotalAmount: normalizedSubtotal,
    discountAmount,
    organizerDiscountAmount,
    platformDiscountAmount,
    billableAmount,
    platformFee,
    organizerNetAmount,
    totalAmount,
    isFreeOrder: totalAmount === 0,
  };
}
