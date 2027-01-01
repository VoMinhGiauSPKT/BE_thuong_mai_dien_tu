import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { renderEmailShell } from '../utils/mail.util.js';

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
    const publicBtn =
      data.approved && data.publicEventUrl
        ? html`
            <a
              href="${data.publicEventUrl}"
              style="display:inline-block;margin:6px 6px 0 6px;padding:11px 20px;background:#0068ff;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
            >
              Xem trang bán vé
            </a>
          `
        : '';

    const body = data.approved
      ? html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">
            Xin chào <strong>${data.organizerName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">
            Sự kiện <strong>${data.eventTitle}</strong> đã được Ban quản trị
            <strong style="color:#059669;">phê duyệt và đăng công khai</strong>
            trên hệ thống DGT Events.
          </p>
          <div style="padding:14px 16px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;line-height:1.6;color:#334155;">
            <p style="margin:0 0 4px 0;"><strong>Sự kiện:</strong> ${data.eventTitle}</p>
            <p style="margin:4px 0;"><strong>Thời gian:</strong> ${data.startTimeText} – ${data.endTimeText}</p>
            <p style="margin:4px 0 0 0;"><strong>Địa điểm:</strong> ${data.venueName}, ${data.address}, ${data.city}</p>
          </div>
          <div style="margin-top:20px;text-align:center;">
            ${publicBtn}
            <a
              href="${data.organizerEventUrl}"
              style="display:inline-block;margin:6px 6px 0 6px;padding:11px 20px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
            >
              Quản lý sự kiện
            </a>
          </div>
        `
      : html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">
            Xin chào <strong>${data.organizerName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">
            Rất tiếc, sự kiện <strong>${data.eventTitle}</strong> chưa được phê
            duyệt đăng lên hệ thống DGT Events.
          </p>
          <div style="padding:14px 16px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;font-size:13px;line-height:1.6;color:#991b1b;">
            <strong>Lý do từ chối:</strong><br />
            ${data.rejectionReason || 'Nội dung sự kiện cần điều chỉnh trước khi đăng công khai.'}
          </div>
          <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#475569;">
            Vui lòng rà soát, chỉnh sửa thông tin sự kiện theo góp ý trên và gửi
            duyệt lại.
          </p>
          <div style="margin-top:22px;text-align:center;">
            <a
              href="${data.organizerEventUrl}"
              style="display:inline-block;padding:11px 22px;background:#0068ff;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
            >
              Xem &amp; Chỉnh sửa sự kiện
            </a>
          </div>
        `;

    return {
      subject: data.approved
        ? `[DGT Events] Sự kiện đã được phê duyệt - ${data.eventTitle}`
        : `[DGT Events] Sự kiện bị từ chối duyệt - ${data.eventTitle}`,
      html: renderEmailShell({
        accentColor: data.approved ? '#059669' : '#dc2626',
        eyebrow: 'DGT Events · Kiểm duyệt sự kiện',
        heading: data.approved
          ? 'Sự kiện đã được đăng công khai!'
          : 'Sự kiện chưa được phê duyệt',
        body,
      }),
    };
  }
}
