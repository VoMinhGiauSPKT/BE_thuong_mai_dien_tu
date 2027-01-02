import { Injectable } from '@nestjs/common';
import {
  html,
  type Mailable,
  type MailContent,
  type SafeHtml,
} from '@nestjs/mail';
import { MAIL_BRAND_PRIMARY } from '../mail.constants.js';
import { formatNumberVnd, renderEmailShell } from '../utils/mail.util.js';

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
  totalTickets: number;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  voucherCode: string | null;
  paymentMethod: string;
  ticketPageUrl: string;
  items: OrderConfirmationOrderItem[];
}

@Injectable()
export class OrderConfirmationMail
  implements Mailable<OrderConfirmationMailData>
{
  render(data: OrderConfirmationMailData): MailContent {
    const itemRows: SafeHtml[] = data.items.map(
      (item, index) => html`
        <tr>
          <td style="padding:8px;border:1px solid #e2e8f0;font-size:13px;color:#0f172a;vertical-align:top;word-break:break-word;overflow-wrap:anywhere;">
            <span style="font-weight:600;">${index + 1}. ${item.tierName}</span>
            <br />
            <span style="font-size:11px;color:#64748b;">
              Đơn giá: ${formatNumberVnd(item.unitPrice)} đ
            </span>
          </td>
          <td style="padding:8px 4px;border:1px solid #e2e8f0;text-align:center;font-size:13px;color:#334155;vertical-align:top;white-space:nowrap;">
            ${item.quantity}
          </td>
          <td style="padding:8px;border:1px solid #e2e8f0;text-align:right;font-size:13px;color:#0f172a;font-weight:600;vertical-align:top;white-space:nowrap;">
            ${formatNumberVnd(item.subtotal)}
          </td>
        </tr>
      `,
    );

    const discountRow =
      data.discountAmount > 0
        ? html`
            <tr>
              <td colspan="2" style="padding:7px 8px;border:1px solid #e2e8f0;text-align:right;font-size:12px;color:#059669;word-break:break-word;">
                GIẢM GIÁ ${data.voucherCode ? `(${data.voucherCode})` : ''}
              </td>
              <td style="padding:7px 8px;border:1px solid #e2e8f0;text-align:right;font-size:12px;color:#059669;font-weight:600;white-space:nowrap;">
                -${formatNumberVnd(data.discountAmount)}
              </td>
            </tr>
          `
        : '';

    const hotlineRow = data.supportHotline
      ? html`
          <tr>
            <td style="padding:3px 6px 3px 0;width:88px;font-size:11px;font-weight:700;color:#64748b;vertical-align:top;white-space:nowrap;">
              HOTLINE
            </td>
            <td style="padding:3px 0;font-size:13px;color:#0f172a;word-break:break-word;">
              : ${data.supportHotline}
            </td>
          </tr>
        `
      : '';

    const body = html`
      <table role="presentation" style="width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:14px;">
        <tbody>
          <tr>
            <td style="padding:3px 6px 3px 0;width:88px;font-size:11px;font-weight:700;color:#64748b;vertical-align:top;white-space:nowrap;">
              SỰ KIỆN
            </td>
            <td style="padding:3px 0;font-size:13px;font-weight:700;color:#0f172a;word-break:break-word;overflow-wrap:anywhere;">
              : ${data.eventTitle}
            </td>
          </tr>
          <tr>
            <td style="padding:3px 6px 3px 0;width:88px;font-size:11px;font-weight:700;color:#64748b;vertical-align:top;white-space:nowrap;">
              KHÁCH HÀNG
            </td>
            <td style="padding:3px 0;font-size:13px;color:#0f172a;word-break:break-word;overflow-wrap:anywhere;">
              : ${data.customerName}
            </td>
          </tr>
          <tr>
            <td style="padding:3px 6px 3px 0;width:88px;font-size:11px;font-weight:700;color:#64748b;vertical-align:top;white-space:nowrap;">
              THỜI GIAN
            </td>
            <td style="padding:3px 0;font-size:13px;color:#0f172a;word-break:break-word;">
              : ${data.startTimeText} – ${data.endTimeText}
            </td>
          </tr>
          <tr>
            <td style="padding:3px 6px 3px 0;width:88px;font-size:11px;font-weight:700;color:#64748b;vertical-align:top;white-space:nowrap;">
              ĐỊA ĐIỂM
            </td>
            <td style="padding:3px 0;font-size:13px;color:#0f172a;word-break:break-word;overflow-wrap:anywhere;">
              : ${data.venueName}, ${data.address}, ${data.city}
            </td>
          </tr>
          <tr>
            <td style="padding:3px 6px 3px 0;width:88px;font-size:11px;font-weight:700;color:#64748b;vertical-align:top;white-space:nowrap;">
              SỐ VÉ
            </td>
            <td style="padding:3px 0;font-size:13px;color:#0f172a;">
              : ${data.totalTickets}
            </td>
          </tr>
          ${hotlineRow}
        </tbody>
      </table>

      <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
        <thead>
          <tr style="background:${MAIL_BRAND_PRIMARY};color:#ffffff;">
            <th style="padding:8px;border:1px solid ${MAIL_BRAND_PRIMARY};font-size:11px;font-weight:700;text-align:left;">
              HẠNG VÉ
            </th>
            <th style="padding:8px 4px;border:1px solid ${MAIL_BRAND_PRIMARY};width:40px;font-size:11px;font-weight:700;text-align:center;">
              SL
            </th>
            <th style="padding:8px;border:1px solid ${MAIL_BRAND_PRIMARY};width:96px;font-size:11px;font-weight:700;text-align:right;white-space:nowrap;">
              TIỀN (VNĐ)
            </th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
          ${discountRow}
          <tr style="background:${MAIL_BRAND_PRIMARY};color:#ffffff;">
            <td colspan="2" style="padding:9px 8px;border:1px solid ${MAIL_BRAND_PRIMARY};font-size:12px;font-weight:700;">
              TỔNG TIỀN (VNĐ)
            </td>
            <td style="padding:9px 8px;border:1px solid ${MAIL_BRAND_PRIMARY};font-size:13px;font-weight:800;text-align:right;white-space:nowrap;">
              ${formatNumberVnd(data.totalAmount)}
            </td>
          </tr>
        </tbody>
      </table>

      <div style="margin-top:14px;font-size:13px;line-height:1.5;color:#334155;">
        <p style="margin:0 0 10px 0;">
          Vui lòng truy cập mục <strong>Vé của tôi</strong> trên website để xem
          mã QR check-in khi tham dự sự kiện.
        </p>
        <a
          href="${data.ticketPageUrl}"
          style="display:inline-block;padding:9px 18px;background:${MAIL_BRAND_PRIMARY};color:#ffffff;text-decoration:none;border-radius:0;font-size:13px;font-weight:600;"
        >
          Xem vé của tôi
        </a>
      </div>
    `;

    return {
      subject: `[DGT Events] Xác nhận đặt vé - Mã đơn hàng ${data.orderCode}`,
      html: renderEmailShell({
        accentColor: MAIL_BRAND_PRIMARY,
        eyebrow: 'XÁC NHẬN ĐẶT VÉ THÀNH CÔNG',
        heading: `MÃ ĐƠN HÀNG: ${data.orderCode}`,
        subtitle: `${data.venueName} (${data.city})`,
        body,
        footerNote:
          'Cảm ơn Quý khách đã đặt vé tại DGT Events. Chúc Quý khách có một trải nghiệm sự kiện thật vui vẻ!',
      }),
    };
  }
}
