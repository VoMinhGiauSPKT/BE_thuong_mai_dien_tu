import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { VoucherDiscountType } from './enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from './enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from './enums/voucher-status.enum.js';
import { VoucherVisibility } from './enums/voucher-visibility.enum.js';
import {
  calculateEstimatedMaxBudget,
  calculateIntegerFeeBreakdown,
  calculateOrderVoucherPricing,
  generateVoucherCodeStrings,
  resolveOrganizerVoucherStatusOnCreate,
  resolveOrganizerVoucherStatusOnUpdate,
} from './vouchers.pricing.js';

describe('Vouchers pricing & accounting rules', () => {
  it('enforces integer VND accounting invariant on odd amounts (150,010đ)', () => {
    const { platformFee, organizerNetAmount } =
      calculateIntegerFeeBreakdown(150010);

    expect(Number.isInteger(platformFee)).toBe(true);
    expect(Number.isInteger(organizerNetAmount)).toBe(true);
    expect(platformFee).toBe(7501);
    expect(organizerNetAmount).toBe(142509);
    expect(platformFee + organizerNetAmount).toBe(150010);
  });

  it('caps organizer voucher at 50% of subtotal and deducts from organizer billable amount', () => {
    const result = calculateOrderVoucherPricing(1_000_000, {
      issuerType: VoucherIssuerType.ORGANIZER,
      discountType: VoucherDiscountType.FIXED_AMOUNT,
      discountValue: 800_000,
      maxDiscountAmount: null,
      minOrderAmount: 0,
    });

    expect(result.organizerDiscountAmount).toBe(500_000);
    expect(result.platformDiscountAmount).toBe(0);
    expect(result.billableAmount).toBe(500_000);
    expect(result.platformFee).toBe(25_000);
    expect(result.organizerNetAmount).toBe(475_000);
    expect(result.totalAmount).toBe(500_000);
    expect(result.isFreeOrder).toBe(false);
  });

  it('keeps organizer net payout untouched when platform voucher subsidizes order', () => {
    const result = calculateOrderVoucherPricing(1_000_000, {
      issuerType: VoucherIssuerType.PLATFORM,
      discountType: VoucherDiscountType.FIXED_AMOUNT,
      discountValue: 100_000,
      maxDiscountAmount: null,
      minOrderAmount: 200_000,
    });

    expect(result.organizerDiscountAmount).toBe(0);
    expect(result.platformDiscountAmount).toBe(100_000);
    expect(result.billableAmount).toBe(1_000_000);
    expect(result.platformFee).toBe(50_000);
    expect(result.organizerNetAmount).toBe(950_000);
    expect(result.totalAmount).toBe(900_000);
  });

  it('caps platform discount at subtotal and marks 0đ order as free', () => {
    const result = calculateOrderVoucherPricing(100_000, {
      issuerType: VoucherIssuerType.PLATFORM,
      discountType: VoucherDiscountType.FIXED_AMOUNT,
      discountValue: 150_000,
      maxDiscountAmount: null,
      minOrderAmount: 0,
    });

    expect(result.platformDiscountAmount).toBe(100_000);
    expect(result.totalAmount).toBe(0);
    expect(result.isFreeOrder).toBe(true);
    expect(result.platformFee + result.organizerNetAmount).toBe(100_000);
  });

  it('rejects orders with remaining payable amount between 1đ and 1,999đ (VietQR minimum)', () => {
    expect(() =>
      calculateOrderVoucherPricing(101_000, {
        issuerType: VoucherIssuerType.PLATFORM,
        discountType: VoucherDiscountType.FIXED_AMOUNT,
        discountValue: 100_000,
        maxDiscountAmount: null,
        minOrderAmount: 0,
      }),
    ).toThrow(BadRequestException);
  });

  it('computes estimatedMaxBudget cleanly for both FIXED_AMOUNT and PERCENT', () => {
    expect(
      calculateEstimatedMaxBudget({
        discountType: VoucherDiscountType.FIXED_AMOUNT,
        discountValue: 50_000,
        maxDiscountAmount: null,
        usageLimit: 100,
      }),
    ).toBe(5_000_000);

    expect(
      calculateEstimatedMaxBudget({
        discountType: VoucherDiscountType.PERCENT,
        discountValue: 20,
        maxDiscountAmount: 100_000,
        usageLimit: 50,
      }),
    ).toBe(5_000_000);
  });

  it('requires admin approval for PUBLIC organizer vouchers on create and update, auto-activates PRIVATE', () => {
    expect(resolveOrganizerVoucherStatusOnCreate(VoucherVisibility.PUBLIC)).toBe(
      VoucherStatus.PENDING_APPROVAL,
    );
    expect(
      resolveOrganizerVoucherStatusOnCreate(VoucherVisibility.PRIVATE),
    ).toBe(VoucherStatus.ACTIVE);

    expect(
      resolveOrganizerVoucherStatusOnUpdate({
        previousVisibility: VoucherVisibility.PUBLIC,
        nextVisibility: VoucherVisibility.PUBLIC,
        currentStatus: VoucherStatus.ACTIVE,
      }),
    ).toBe(VoucherStatus.PENDING_APPROVAL);

    expect(
      resolveOrganizerVoucherStatusOnUpdate({
        previousVisibility: VoucherVisibility.PRIVATE,
        nextVisibility: VoucherVisibility.PUBLIC,
        currentStatus: VoucherStatus.ACTIVE,
      }),
    ).toBe(VoucherStatus.PENDING_APPROVAL);

    expect(
      resolveOrganizerVoucherStatusOnUpdate({
        previousVisibility: VoucherVisibility.PRIVATE,
        nextVisibility: VoucherVisibility.PRIVATE,
        currentStatus: VoucherStatus.ACTIVE,
      }),
    ).toBe(VoucherStatus.ACTIVE);
  });

  it('keeps exact code when count is 1 and generates N unique prefixed codes for batch', () => {
    expect(generateVoucherCodeStrings('dgt50k', 1)).toEqual(['DGT50K']);

    const batch = generateVoucherCodeStrings('early20', 25);
    expect(batch).toHaveLength(25);
    expect(new Set(batch).size).toBe(25);
    for (const code of batch) {
      expect(code).toMatch(/^EARLY20-[A-Z2-9]{6}$/);
    }
  });
});
