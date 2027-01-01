import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { formatVnd, isSafeHttpUrl, renderEmailShell } from '../utils/mail.util.js';

export interface PayoutCompletedMailData {
  organizerName: string;
  eventTitle: string;
  transferRef: string;
  paidAtText: string;
  grossRevenue: number;
  platformFee: number;
  amount: number;
  note: string | null;
  proofImageUrl: string | null;
  organizerEventUrl: string;
}

@Injectable()
export class PayoutCompletedMail
  implements Mailable<PayoutCompletedMailData>
{
  render(data: PayoutCompletedMailData): MailContent {
    const noteBlock = data.note
      ? html`
          <div style="margin-top:14px;padding:12px 14px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;line-height:1.5;color:#334155;">
            <strong>Ghi chú từ Admin:</strong> ${data.note}
          </div>
        `
      : '';

    const proofBtn = isSafeHttpUrl(data.proofImageUrl)
      ? html`
          <a
            href="${data.proofImageUrl}"
            style="display:inline-block;margin:6px 6px 0 6px;padding:11px 20px;background:#0068ff;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
          >
            Xem chứng từ chuyển khoản
          </a>
        `
      : '';

    const body = html`
      <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">
        Xin chào <strong>${data.organizerName}</strong>,
      </p>
      <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">
        DGT Events đã hoàn tất <strong style="color:#059669;">giải ngân doanh thu</strong>
        cho sự kiện <strong>${data.eventTitle}</strong>.
      </p>

      <div style="padding:14px 16px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">
        <p style="margin:0 0 6px 0;font-size:13px;color:#475569;">
          <strong>Mã giao dịch:</strong>
          <span style="font-family:monospace;color:#0f172a;">${data.transferRef}</span>
        </p>
        <p style="margin:4px 0 0 0;font-size:13px;color:#475569;">
          <strong>Thời gian ghi nhận:</strong> ${data.paidAtText}
        </p>
      </div>

      <table style="width:100%;margin-top:16px;border-collapse:collapse;">
        <tbody>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-size:14px;">
              Tổng doanh thu bán vé
            </td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;text-align:right;white-space:nowrap;">
              ${formatVnd(data.grossRevenue)}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569;font-size:14px;">
              Phí nền tảng DGT Events
            </td>
            <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#dc2626;font-size:14px;text-align:right;white-space:nowrap;">
              -${formatVnd(data.platformFee)}
            </td>
          </tr>
          <tr>
            <td style="padding:12px 0 0 0;font-size:15px;font-weight:700;color:#0f172a;">
              Thực nhận giải ngân
            </td>
            <td style="padding:12px 0 0 0;font-size:17px;font-weight:700;color:#059669;text-align:right;white-space:nowrap;">
              ${formatVnd(data.amount)}
            </td>
          </tr>
        </tbody>
      </table>

      ${noteBlock}

      <div style="margin-top:22px;text-align:center;">
        ${proofBtn}
        <a
          href="${data.organizerEventUrl}"
          style="display:inline-block;margin:6px 6px 0 6px;padding:11px 20px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
        >
          Xem chi tiết sự kiện
        </a>
      </div>
    `;

    return {
      subject: `[DGT Events] Đã giải ngân ${formatVnd(data.amount)} - ${data.eventTitle}`,
      html: renderEmailShell({
        accentColor: '#059669',
        eyebrow: 'DGT Events · Thanh toán & Giải ngân',
        heading: 'Giải ngân doanh thu thành công!',
        body,
        footerNote:
          'Vui lòng kiểm tra tài khoản ngân hàng và lưu lại mã giao dịch để đối soát khi cần.',
      }),
    };
  }
}
