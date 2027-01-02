import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { MAIL_BRAND_PRIMARY } from '../mail.constants.js';
import {
  formatVnd,
  isSafeHttpUrl,
  renderHeroEmailShell,
} from '../utils/mail.util.js';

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
    const hasProof = isSafeHttpUrl(data.proofImageUrl);

    const noteBlock = data.note
      ? html`
          <div style="margin:14px 0 0 0;padding:12px 14px;border-radius:0;background:#f8fafc;border:1px solid #cbd5e1;border-left:4px solid ${MAIL_BRAND_PRIMARY};font-size:13px;line-height:1.55;color:#334155;">
            <strong style="color:#0f172a;">Ghi chú từ Ban quản trị:</strong> ${data.note}
          </div>
        `
      : '';

    const proofCell = hasProof
      ? html`
          <td style="border-radius:0;background:${MAIL_BRAND_PRIMARY};border-bottom:2px solid #0066cc;">
            <a
              href="${data.proofImageUrl!}"
              style="display:inline-block;padding:11px 20px;font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
            >
              Xem chứng từ
            </a>
          </td>
          <td style="width:10px;"></td>
        `
      : '';

    const body = html`
      <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#1e293b;">
        Kính gửi <strong>${data.organizerName}</strong>,
      </p>
      <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#1e293b;">
        DGT Events trân trọng thông báo đã hoàn tất chuyển khoản quyết toán &amp;
        giải ngân doanh thu cho sự kiện
        <strong style="color:${MAIL_BRAND_PRIMARY};">${data.eventTitle}</strong>.
      </p>

      <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1px solid #cbd5e1;">
        <thead>
          <tr style="background:#0b2447;color:#ffffff;">
            <th style="padding:9px 10px;border:1px solid #0b2447;font-size:11px;font-weight:700;letter-spacing:0.4px;text-align:left;text-transform:uppercase;">
              Hạng mục quyết toán
            </th>
            <th style="padding:9px 10px;border:1px solid #0b2447;width:44%;font-size:11px;font-weight:700;letter-spacing:0.4px;text-align:right;text-transform:uppercase;">
              Chi tiết
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;color:#475569;">
              Mã giao dịch
            </td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;font-family:monospace;font-weight:700;color:#0f172a;text-align:right;word-break:break-all;">
              ${data.transferRef}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;color:#475569;">
              Thời gian ghi nhận
            </td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;color:#0f172a;text-align:right;white-space:nowrap;">
              ${data.paidAtText}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;color:#475569;">
              Tổng doanh thu bán vé
            </td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#0f172a;text-align:right;white-space:nowrap;">
              ${formatVnd(data.grossRevenue)}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;color:#475569;">
              Phí nền tảng DGT Events
            </td>
            <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#dc2626;text-align:right;white-space:nowrap;">
              -${formatVnd(data.platformFee)}
            </td>
          </tr>
          <tr style="background:${MAIL_BRAND_PRIMARY};color:#ffffff;">
            <td style="padding:11px 10px;border:1px solid ${MAIL_BRAND_PRIMARY};font-size:12px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;">
              Số tiền thực nhận
            </td>
            <td style="padding:11px 10px;border:1px solid ${MAIL_BRAND_PRIMARY};font-size:15px;font-weight:800;text-align:right;white-space:nowrap;">
              ${formatVnd(data.amount)}
            </td>
          </tr>
        </tbody>
      </table>

      ${noteBlock}

      <table role="presentation" style="margin:20px 0 0 0;border-collapse:collapse;">
        <tbody>
          <tr>
            ${proofCell}
            <td style="border-radius:0;background:${hasProof ? '#ffffff' : MAIL_BRAND_PRIMARY};border:1px solid ${hasProof ? '#0b2447' : MAIL_BRAND_PRIMARY};">
              <a
                href="${data.organizerEventUrl}"
                style="display:inline-block;padding:10px 18px;font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:${hasProof ? '#0b2447' : '#ffffff'};text-decoration:none;"
              >
                Xem chi tiết sự kiện
              </a>
            </td>
          </tr>
        </tbody>
      </table>
    `;

    return {
      subject: `[DGT Events] Thông báo giải ngân ${formatVnd(data.amount)} - ${data.eventTitle}`,
      html: renderHeroEmailShell({
        heroBgStart: '#0b2447',
        heroBgEnd: MAIL_BRAND_PRIMARY,
        accentColor: MAIL_BRAND_PRIMARY,
        badgeText: 'Quyết toán & Giải ngân',
        heroTitle: 'Thông báo hoàn tất giải ngân',
        heroSubtitle: data.eventTitle,
        body,
        closingText:
          'Vui lòng kiểm tra tài khoản ngân hàng và lưu trữ mã giao dịch để phục vụ đối soát. Trân trọng cảm ơn sự đồng hành của Quý đối tác!',
      }),
    };
  }
}
