import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { MAIL_BRAND_PRIMARY } from '../mail.constants.js';
import { renderHeroEmailShell } from '../utils/mail.util.js';

export interface OrganizerDecisionMailData {
  recipientName: string;
  organizationName: string;
  approved: boolean;
  rejectionReason: string | null;
  actionUrl: string;
}

@Injectable()
export class OrganizerDecisionMail
  implements Mailable<OrganizerDecisionMailData>
{
  render(data: OrganizerDecisionMailData): MailContent {
    const body = data.approved
      ? html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Xin chào <strong>${data.recipientName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            DGT Events đã hoàn tất nâng cấp tài khoản của đơn vị
            <strong style="color:${MAIL_BRAND_PRIMARY};">${data.organizationName}</strong>
            lên vai trò <strong>Nhà tổ chức chính thức</strong>.
          </p>

          <p style="margin:16px 0 8px 0;font-size:13px;font-weight:700;color:#0f172a;">
            Những gì bạn có thể làm ngay:
          </p>
          <ul style="margin:0 0 20px 0;padding-left:20px;font-size:13px;line-height:1.8;color:#334155;">
            <li>Tạo và gửi duyệt sự kiện mới nhanh chóng.</li>
            <li>Thiết lập hạng vé &amp; sơ đồ chọn vùng tương tác.</li>
            <li>Phát hành voucher khuyến mãi &amp; quản lý nhân viên check-in.</li>
          </ul>

          <table role="presentation" style="margin:4px 0 0 0;border-collapse:collapse;">
            <tbody>
              <tr>
                <td style="border-radius:0;background:${MAIL_BRAND_PRIMARY};border-bottom:2px solid #0066cc;">
                  <a
                    href="${data.actionUrl}"
                    style="display:inline-block;padding:11px 24px;font-size:13px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
                  >
                    Truy cập Kênh Nhà tổ chức
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        `
      : html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Xin chào <strong>${data.recipientName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Cảm ơn bạn đã đăng ký trở thành Nhà tổ chức cùng DGT Events. Sau khi
            rà soát, hồ sơ của đơn vị
            <strong>${data.organizationName}</strong> hiện chưa đủ điều kiện phê
            duyệt.
          </p>

          <div style="margin:14px 0;padding:14px 16px;border-radius:0;background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;font-size:13px;line-height:1.6;color:#991b1b;word-break:break-word;">
            <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:#b91c1c;">
              Lý do từ chối
            </p>
            <p style="margin:0;">
              ${data.rejectionReason || 'Hồ sơ chưa đáp ứng đầy đủ điều kiện của nền tảng.'}
            </p>
          </div>

          <p style="margin:14px 0 8px 0;font-size:13px;font-weight:700;color:#0f172a;">
            Bước tiếp theo:
          </p>
          <ul style="margin:0 0 20px 0;padding-left:20px;font-size:13px;line-height:1.8;color:#334155;">
            <li>Bổ sung hoặc chỉnh sửa thông tin theo lý do nêu trên.</li>
            <li>Gửi lại hồ sơ xét duyệt bất kỳ lúc nào ngay trên hệ thống.</li>
          </ul>

          <table role="presentation" style="margin:4px 0 0 0;border-collapse:collapse;">
            <tbody>
              <tr>
                <td style="border-radius:0;background:${MAIL_BRAND_PRIMARY};border-bottom:2px solid #0066cc;">
                  <a
                    href="${data.actionUrl}"
                    style="display:inline-block;padding:11px 24px;font-size:13px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
                  >
                    Cập nhật hồ sơ &amp; gửi lại
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        `;

    return {
      subject: data.approved
        ? `[DGT Events] Chúc mừng! Tài khoản Nhà tổ chức đã được phê duyệt`
        : `[DGT Events] Thông báo kết quả xét duyệt Nhà tổ chức`,
      html: renderHeroEmailShell({
        heroBgStart: data.approved ? '#0b2447' : '#7f1d1d',
        heroBgEnd: data.approved ? MAIL_BRAND_PRIMARY : '#dc2626',
        accentColor: data.approved ? MAIL_BRAND_PRIMARY : '#dc2626',
        badgeText: data.approved ? 'Phê duyệt thành công' : 'Cần bổ sung hồ sơ',
        heroTitle: data.approved
          ? 'Chào mừng Nhà tổ chức mới!'
          : 'Yêu cầu chưa được phê duyệt',
        heroSubtitle: data.approved
          ? `Đơn vị "${data.organizationName}" đã sẵn sàng mở bán sự kiện trên DGT Events.`
          : `Hồ sơ "${data.organizationName}" cần chỉnh sửa trước khi gửi duyệt lại.`,
        body,
        closingText: data.approved
          ? 'Chúc bạn triển khai thật nhiều sự kiện bùng nổ cùng DGT Events!'
          : 'Nếu cần hỗ trợ thêm về điều kiện xét duyệt, bạn có thể cập nhật hồ sơ và gửi lại bất cứ lúc nào.',
      }),
    };
  }
}
