import { Logger } from '@nestjs/common';
import {
  MailError,
  MailTransport,
  type MailMessage,
  type MailTransportResult,
  type MailTransportSendOptions,
} from '@nestjs/mail';
import { MAIL_WEBHOOK_TIMEOUT_MS } from '../mail.constants.js';

export interface AppsScriptWebhookTransportOptions {
  url: string;
  secret?: string;
}

export class AppsScriptWebhookTransport extends MailTransport {
  private readonly logger = new Logger(AppsScriptWebhookTransport.name);

  constructor(private readonly options: AppsScriptWebhookTransportOptions) {
    super();
  }

  async send(
    message: MailMessage,
    sendOptions: MailTransportSendOptions,
  ): Promise<MailTransportResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MAIL_WEBHOOK_TIMEOUT_MS);
    const onParentAbort = () => controller.abort();
    sendOptions.signal.addEventListener('abort', onParentAbort, { once: true });

    try {
      const response = await fetch(this.options.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: this.options.secret ?? '',
          from: message.from.address,
          fromName: message.from.name ?? '',
          to: message.to.map((addr) => addr.address),
          subject: message.subject,
          html: message.html ?? '',
          text: message.text ?? '',
          attachments: message.attachments.map((att) => ({
            filename: att.filename ?? 'attachment',
            contentType: att.contentType,
            cid: att.cid,
            disposition: att.disposition,
            contentBase64: att.content.toString('base64'),
          })),
        }),
        signal: controller.signal,
        redirect: 'follow',
      });

      const responseText = await response.text().catch(() => '');
      if (!response.ok) {
        const isPermanent = response.status >= 400 && response.status < 500;
        throw new MailError(
          `Mail webhook returned HTTP ${response.status}: ${responseText.slice(0, 200)}`,
          { permanent: isPermanent },
        );
      }

      this.logger.log(
        `Sent mail via HTTPS webhook to ${message.to.map((a) => a.address).join(', ')}`,
      );
      return {
        accepted: message.to.map((addr) => addr.address),
        providerMessageId: message.messageId,
        response: responseText.slice(0, 200) || 'OK',
      };
    } finally {
      clearTimeout(timer);
      sendOptions.signal.removeEventListener('abort', onParentAbort);
    }
  }
}
