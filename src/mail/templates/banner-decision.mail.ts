import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { MAIL_BRAND_PRIMARY } from '../mail.constants.js';
import { formatVnd, renderHeroEmailShell } from '../utils/mail.util.js';

export interface BannerDecisionMailData {
  organizerName: string;
  eventTitle: string;
  bookingCode: string;
  slotNumber: number;
  startAtText: string;
  endAtText: string;
  amount: number;
  paymentDeadlineText: string | null;
  approved: boolean;
  rejectionReason: string | null;
  actionUrl: string;
}

@Injectable()
export class BannerDecisionMail implements Mailable<BannerDecisionMailData> {
  render(data: BannerDecisionMailData): MailContent {
    const body = data.approved
      ? html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Xin chào <strong>${data.organizerName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Yêu cầu quảng cáo banner trang chủ cho sự kiện
            <strong style="color:${MAIL_BRAND_PRIMARY};">${data.eventTitle}</strong>
            đã được Admin <strong>phê duyệt</strong>. Vui lòng hoàn tất thanh toán để kích hoạt suất hiển thị.
          </p>

          <table role="presentation" style="width:100%;margin:14px 0 18px 0;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;color:#1e293b;">
            <tbody>
              <tr>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#64748b;">Mã đăng ký</td>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;font-weight:700;text-align:right;">${data.bookingCode}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#64748b;">Vị trí banner</td>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;font-weight:700;text-align:right;">Vị trí ${data.slotNumber}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#64748b;">Thời gian hiển thị</td>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;">${data.startAtText} – ${data.endAtText}</td>
              </tr>
              <tr>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#64748b;">Số tiền thanh toán</td>
                <td style="padding:10px 14px;border-bottom:1px solid #e2e8f0;font-weight:700;color:${MAIL_BRAND_PRIMARY};text-align:right;">${formatVnd(data.amount)}</td>
              </tr>
              ${
                data.paymentDeadlineText
                  ? html`
                      <tr>
                        <td style="padding:10px 14px;color:#64748b;">Hạn thanh toán</td>
                        <td style="padding:10px 14px;font-weight:700;color:#c2410c;text-align:right;">${data.paymentDeadlineText}</td>
                      </tr>
                    `
                  : html``
              }
            </tbody>
          </table>

          <table role="presentation" style="margin:4px 0 0 0;border-collapse:collapse;">
            <tbody>
              <tr>
                <td style="border-radius:0;background:#e65c1c;border-bottom:2px solid #c94a10;">
                  <a
                    href="${data.actionUrl}"
                    style="display:inline-block;padding:11px 24px;font-size:13px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
                  >
                    Thanh toán VietQR ngay
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        `
      : html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Xin chào <strong>${data.organizerName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Yêu cầu đăng ký banner <strong>Vị trí ${data.slotNumber}</strong>
            (mã <strong>${data.bookingCode}</strong>) cho sự kiện
            <strong>${data.eventTitle}</strong> hiện chưa được phê duyệt.
          </p>

          <div style="margin:14px 0;padding:14px 16px;border-radius:0;background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;font-size:13px;line-height:1.6;color:#991b1b;word-break:break-word;">
            <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:#b91c1c;">
              Lý do từ chối
            </p>
            <p style="margin:0;">
              ${data.rejectionReason || 'Yêu cầu chưa đáp ứng điều kiện hiển thị banner trang chủ.'}
            </p>
          </div>

          <table role="presentation" style="margin:4px 0 0 0;border-collapse:collapse;">
            <tbody>
              <tr>
                <td style="border-radius:0;background:${MAIL_BRAND_PRIMARY};border-bottom:2px solid #0066cc;">
                  <a
                    href="${data.actionUrl}"
                    style="display:inline-block;padding:11px 24px;font-size:13px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
                  >
                    Xem danh sách Banner
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        `;

    return {
      subject: data.approved
        ? `[DGT Events] Banner Vị trí ${data.slotNumber} đã được duyệt — vui lòng thanh toán`
        : `[DGT Events] Yêu cầu Banner Vị trí ${data.slotNumber} chưa được phê duyệt`,
      html: renderHeroEmailShell({
        heroBgStart: data.approved ? '#0b2447' : '#7f1d1d',
        heroBgEnd: data.approved ? MAIL_BRAND_PRIMARY : '#dc2626',
        accentColor: data.approved ? MAIL_BRAND_PRIMARY : '#dc2626',
        badgeText: data.approved ? 'Chờ thanh toán' : 'Đã từ chối',
        heroTitle: data.approved
          ? 'Đăng ký Banner đã được duyệt!'
          : 'Đăng ký Banner chưa được duyệt',
        heroSubtitle: data.approved
          ? `Hoàn tất thanh toán trong 24 giờ để giữ Vị trí ${data.slotNumber} cho sự kiện của bạn.`
          : `Vui lòng kiểm tra lý do từ chối và đăng ký lại nếu cần.`,
        body,
        closingText: data.approved
          ? 'Sau khi thanh toán VietQR thành công, banner sẽ tự động kích hoạt theo lịch đã chọn.'
          : 'Bạn có thể chọn vị trí hoặc khung thời gian khác bất cứ lúc nào trên Kênh Nhà tổ chức.',
      }),
    };
  }
}
