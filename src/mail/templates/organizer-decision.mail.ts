import { Injectable } from '@nestjs/common';
import { html, type Mailable, type MailContent } from '@nestjs/mail';
import { renderEmailShell } from '../utils/mail.util.js';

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
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">
            Xin chào <strong>${data.recipientName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">
            Yêu cầu đăng ký trở thành Nhà tổ chức cho đơn vị
            <strong>${data.organizationName}</strong> của bạn đã được
            <strong style="color:#059669;">phê duyệt thành công</strong>.
          </p>
          <div style="padding:14px 16px;border-radius:10px;background:#ecfdf5;border:1px solid #a7f3d0;font-size:13px;line-height:1.6;color:#065f46;">
            Bạn có thể truy cập Kênh Nhà tổ chức ngay bây giờ để tạo sự kiện,
            thiết lập sơ đồ ghế, phát hành voucher và quản lý đội ngũ nhân viên
            check-in.
          </div>
          <div style="margin-top:22px;text-align:center;">
            <a
              href="${data.actionUrl}"
              style="display:inline-block;padding:11px 22px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
            >
              Mở Kênh Nhà tổ chức
            </a>
          </div>
        `
      : html`
          <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;">
            Xin chào <strong>${data.recipientName}</strong>,
          </p>
          <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">
            Rất tiếc, yêu cầu đăng ký trở thành Nhà tổ chức cho đơn vị
            <strong>${data.organizationName}</strong> hiện chưa được phê duyệt.
          </p>
          <div style="padding:14px 16px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;font-size:13px;line-height:1.6;color:#991b1b;">
            <strong>Lý do từ chối:</strong><br />
            ${data.rejectionReason || 'Hồ sơ chưa đáp ứng đầy đủ điều kiện của sàn.'}
          </div>
          <p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#475569;">
            Bạn có thể cập nhật lại thông tin đơn vị tổ chức và gửi lại yêu cầu
            xét duyệt bất kỳ lúc nào.
          </p>
          <div style="margin-top:22px;text-align:center;">
            <a
              href="${data.actionUrl}"
              style="display:inline-block;padding:11px 22px;background:#0068ff;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;"
            >
              Cập nhật hồ sơ &amp; Gửi lại
            </a>
          </div>
        `;

    return {
      subject: data.approved
        ? `[DGT Events] Chúc mừng! Tài khoản Nhà tổ chức đã được phê duyệt`
        : `[DGT Events] Thông báo từ chối yêu cầu Nhà tổ chức`,
      html: renderEmailShell({
        accentColor: data.approved ? '#059669' : '#dc2626',
        eyebrow: 'DGT Events · Xét duyệt Nhà tổ chức',
        heading: data.approved
          ? 'Phê duyệt Nhà tổ chức thành công!'
          : 'Yêu cầu Nhà tổ chức chưa được duyệt',
        body,
      }),
    };
  }
}
