import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { MAIL_BRAND_PRIMARY } from '../mail.constants.js';
import { renderHeroEmailShell } from '../utils/mail.util.js';

export interface EventModerationMailData {
  organizerName: string;
  eventTitle: string;
  approved: boolean;
  rejectionReason: string | null;
  startTimeText: string;
  endTimeText: string;
  venueName: string;
  address: string;
  city: string;
  organizerEventUrl: string;
  publicEventUrl: string | null;
}

@Injectable()
export class EventModerationMail
  implements Mailable<EventModerationMailData>
{
  render(data: EventModerationMailData): MailContent {
    const body = data.approved
      ? html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Xin chào <strong>${data.organizerName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1e293b;">
            Sự kiện <strong style="color:${MAIL_BRAND_PRIMARY};">${data.eventTitle}</strong>
            đã được Ban quản trị kiểm duyệt và
            <strong>chính thức đăng công khai</strong> trên hệ thống DGT Events.
          </p>

          <div style="margin:14px 0 20px 0;padding:14px 16px;border-radius:0;background:#f8fafc;border:1px solid #cbd5e1;border-left:4px solid ${MAIL_BRAND_PRIMARY};">
            <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:#0369a1;">
              Thông tin sự kiện đã đăng
            </p>
            <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.75;color:#0f172a;">
              <li><strong>Thời gian:</strong> ${data.startTimeText} – ${data.endTimeText}</li>
              <li><strong>Địa điểm:</strong> ${data.venueName}, ${data.address}, ${data.city}</li>
            </ul>
          </div>

          <table role="presentation" style="border-collapse:collapse;">
            <tbody>
              <tr>
                ${data.publicEventUrl
                  ? html`
                      <td style="border-radius:0;background:${MAIL_BRAND_PRIMARY};border-bottom:2px solid #0066cc;">
                        <a
                          href="${data.publicEventUrl}"
                          style="display:inline-block;padding:11px 20px;font-size:13px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
                        >
                          Xem trang bán vé
                        </a>
                      </td>
                      <td style="width:10px;"></td>
                    `
                  : ''}
                <td style="border-radius:0;background:#ffffff;border:1px solid #cbd5e1;">
                  <a
                    href="${data.organizerEventUrl}"
                    style="display:inline-block;padding:10px 18px;font-size:13px;font-weight:700;color:#0f172a;text-decoration:none;"
                  >
                    Quản lý sự kiện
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
            Sự kiện <strong>${data.eventTitle}</strong> hiện chưa được phê duyệt
            để đăng công khai trên DGT Events.
          </p>

          <div style="margin:14px 0;padding:14px 16px;border-radius:0;background:#fef2f2;border:1px solid #fecaca;border-left:4px solid #dc2626;font-size:13px;line-height:1.6;color:#991b1b;word-break:break-word;">
            <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:#b91c1c;">
              Lý do từ chối
            </p>
            <p style="margin:0;">
              ${data.rejectionReason || 'Nội dung sự kiện cần điều chỉnh trước khi đăng công khai.'}
            </p>
          </div>

          <p style="margin:14px 0 8px 0;font-size:13px;font-weight:700;color:#0f172a;">
            Hướng xử lý nhanh:
          </p>
          <ul style="margin:0 0 20px 0;padding-left:20px;font-size:13px;line-height:1.8;color:#334155;">
            <li>Kiểm tra lại thông tin, hình ảnh và hạng vé theo góp ý trên.</li>
            <li>Lưu chỉnh sửa để hệ thống tự động gửi duyệt lại cho Ban quản trị.</li>
          </ul>

          <table role="presentation" style="border-collapse:collapse;">
            <tbody>
              <tr>
                <td style="border-radius:0;background:${MAIL_BRAND_PRIMARY};border-bottom:2px solid #0066cc;">
                  <a
                    href="${data.organizerEventUrl}"
                    style="display:inline-block;padding:11px 22px;font-size:13px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#ffffff;text-decoration:none;"
                  >
                    Xem &amp; chỉnh sửa sự kiện
                  </a>
                </td>
              </tr>
            </tbody>
          </table>
        `;

    return {
      subject: data.approved
        ? `[DGT Events] Sự kiện đã được phê duyệt - ${data.eventTitle}`
        : `[DGT Events] Sự kiện chưa được phê duyệt - ${data.eventTitle}`,
      html: renderHeroEmailShell({
        heroBgStart: data.approved ? '#0b2447' : '#7f1d1d',
        heroBgEnd: data.approved ? MAIL_BRAND_PRIMARY : '#dc2626',
        accentColor: data.approved ? MAIL_BRAND_PRIMARY : '#dc2626',
        badgeText: data.approved ? 'Sự kiện đã mở bán' : 'Cần chỉnh sửa sự kiện',
        heroTitle: data.approved
          ? 'Sự kiện đã được phê duyệt!'
          : 'Sự kiện chưa được duyệt',
        heroSubtitle: data.eventTitle,
        body,
        closingText: data.approved
          ? 'Chúc sự kiện của bạn bán hết vé thật nhanh cùng DGT Events!'
          : 'Sau khi chỉnh sửa xong, sự kiện sẽ được ưu tiên xem xét lại sớm nhất.',
      }),
    };
  }
}
