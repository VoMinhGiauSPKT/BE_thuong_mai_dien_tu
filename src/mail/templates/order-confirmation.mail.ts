import { Injectable } from '@nestjs/common';
import {
  html,
  type Mailable,
  type MailContent,
  type SafeHtml,
} from '@nestjs/mail';
import { formatVnd, renderEmailShell } from '../utils/mail.util.js';

export interface OrderConfirmationTicketItem {
  id: number;
  ticketCode: string;
  tierName: string;
  qrCid: string;
  qrPngBuffer: Buffer;
}

export interface OrderConfirmationOrderItem {
  tierName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface OrderConfirmationMailData {
  customerName: string;
  orderCode: string;
  eventTitle: string;
  startTimeText: string;
  endTimeText: string;
  venueName: string;
  address: string;
  city: string;
  supportHotline: string | null;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  voucherCode: string | null;
  paymentMethod: string;
  ticketPageUrl: string;
  items: OrderConfirmationOrderItem[];
  tickets: OrderConfirmationTicketItem[];
}

@Injectable()
export class OrderConfirmationMail
  implements Mailable<OrderConfirmationMailData>
{
  render(data: OrderConfirmationMailData): MailContent {
    const itemRows: SafeHtml[] = data.items.map(
      (item) => html`
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;">
            ${item.tierName} &times; ${item.quantity}
          </td>
          <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;text-align:right;white-space:nowrap;">
            ${formatVnd(item.subtotal)}
          </td>
        </tr>
      `,
    );

    const ticketCards: SafeHtml[] = data.tickets.map(
      (ticket) => html`
        <div style="margin-top:12px;padding:14px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;text-align:center;">
          <p style="margin:0 0 4px 0;font-size:13px;font-weight:600;color:#334155;">
            ${ticket.tierName}
          </p>
          <img
            src="cid:${ticket.qrCid}"
            alt="QR ${ticket.ticketCode}"
            width="160"
            height="160"
            style="display:block;margin:8px auto;border:4px solid #ffffff;border-radius:8px;"
          />
          <p style="margin:6px 0 0 0;font-family:monospace;font-size:14px;font-weight:700;letter-spacing:1px;color:#0f172a;">
            ${ticket.ticketCode}
          </p>
        </div>
      `,
    );

    const discountRow =
      data.discountAmount > 0
        ? html`
            <tr>
              <td style="padding:6px 0;color:#059669;font-size:14px;">
                Giảm giá ${data.voucherCode ? `(${data.voucherCode})` : ''}
              </td>
              <td style="padding:6px 0;color:#059669;font-size:14px;text-align:right;white-space:nowrap;">
                -${formatVnd(data.discountAmount)}
              </td>
            </tr>
          `
        : '';

    const hotlineLine = data.supportHotline
      ? html`
          <p style="margin:4px 0 0 0;font-size:13px;color:#475569;">
            <strong>Hotline BTC:</strong> ${data.supportHotline}
          </p>
        `
      : '';

    const body = html`
      <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">
        Xin chào <strong>${data.customerName}</strong>, đơn hàng
        <strong>${data.orderCode}</strong> của bạn đã được thanh toán hoàn tất.
      </p>

      <div style="padding:14px 16px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">
        <h2 style="margin:0 0 8px 0;font-size:16px;color:#0f172a;">
          ${data.eventTitle}
        </h2>
        <p style="margin:4px 0;font-size:13px;color:#475569;">
          <strong>Thời gian:</strong> ${data.startTimeText} – ${data.endTimeText}
        </p>
        <p style="margin:4px 0;font-size:13px;color:#475569;">
          <strong>Địa điểm:</strong> ${data.venueName}, ${data.address}, ${data.city}
        </p>
        ${hotlineLine}
      </div>

      <h3 style="margin:20px 0 8px 0;font-size:15px;color:#0f172a;">
        Chi tiết đơn hàng
      </h3>
      <table style="width:100%;border-collapse:collapse;">
        <tbody>
          ${itemRows}
          <tr>
            <td style="padding:6px 0;color:#475569;font-size:14px;">Tạm tính</td>
            <td style="padding:6px 0;color:#475569;font-size:14px;text-align:right;white-space:nowrap;">
              ${formatVnd(data.subtotalAmount)}
            </td>
          </tr>
          ${discountRow}
          <tr>
            <td style="padding:10px 0 0 0;font-size:15px;font-weight:700;color:#0f172a;">
              Tổng thanh toán (${data.paymentMethod})
            </td>
            <td style="padding:10px 0 0 0;font-size:16px;font-weight:700;color:#0068ff;text-align:right;white-space:nowrap;">
              ${formatVnd(data.totalAmount)}
            </td>
          </tr>
        </tbody>
      </table>

      <h3 style="margin:22px 0 4px 0;font-size:15px;color:#0f172a;">
        Vé điện tử &amp; Mã QR check-in (${data.tickets.length} vé)
      </h3>
      <p style="margin:0 0 6px 0;font-size:12px;color:#64748b;">
        Xuất trình mã QR bên dưới tại cổng check-in của sự kiện.
      </p>
      ${ticketCards}

      <div style="margin-top:22px;text-align:center;">
        <a
          href="${data.ticketPageUrl}"
          style="display:inline-block;padding:11px 22px;background:#0068ff;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
        >
          Xem vé của tôi trên web
        </a>
      </div>
    `;

    return {
      subject: `[DGT Events] Xác nhận vé ${data.orderCode} - ${data.eventTitle}`,
      html: renderEmailShell({
        accentColor: '#0068ff',
        eyebrow: 'DGT Events · Xác nhận đặt vé',
        heading: 'Đặt vé thành công!',
        body,
        footerNote:
          'Email được gửi tự động từ hệ thống DGT Events. Vui lòng không chia sẻ mã QR công khai.',
      }),
      attachments: data.tickets.map((ticket) => ({
        filename: `${ticket.ticketCode}.png`,
        content: ticket.qrPngBuffer,
        contentType: 'image/png',
        cid: ticket.qrCid,
      })),
    };
  }
}
