import type { StaffReport } from './entities/staff-report.entity.js';

export function serializeStaffReport(report: StaffReport) {
  const reportOrders = report.reportOrders ?? [];

  const orders = reportOrders.map((link) => ({
    id: link.orderId,
    orderCode: link.order?.orderCode ?? link.orderCodeSnapshot,
    status: link.order?.status ?? null,
    totalAmount: link.order?.totalAmount ?? null,
    paidAt: link.order?.paidAt ?? null,
    buyerName: link.order?.user?.fullName ?? null,
  }));

  return {
    id: report.id,
    organizerId: report.organizerId,
    staffId: report.staffId,
    eventId: report.eventId,
    orderCodes: orders.map((item) => item.orderCode),
    orders,
    note: report.note,
    imageUrl: report.imageUrl,
    status: report.status,
    organizerNote: report.organizerNote,
    handledBy: report.handledBy,
    handledAt: report.handledAt,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    staff: report.staff
      ? {
          id: report.staff.id,
          fullName: report.staff.fullName,
          email: report.staff.email,
        }
      : null,
    event: report.event
      ? {
          id: report.event.id,
          title: report.event.title,
          slug: report.event.slug,
          bannerUrl: report.event.bannerUrl,
          startTime: report.event.startTime,
          endTime: report.event.endTime,
          venueName: report.event.venueName,
          city: report.event.city,
          status: report.event.status,
        }
      : null,
    handler: report.handler
      ? {
          id: report.handler.id,
          fullName: report.handler.fullName,
        }
      : null,
  };
}
