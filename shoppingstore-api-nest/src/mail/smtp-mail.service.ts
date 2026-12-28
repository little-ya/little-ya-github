import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpMailConfig } from './mail-config.js';
import type { MailService, SendMailInput } from './mail.interface.js';

const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 15_000;

@Injectable()
export class SmtpMailService implements MailService, OnModuleDestroy {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(smtpConfig: SmtpMailConfig, transporter?: Transporter) {
    this.from = smtpConfig.from;
    this.transporter =
      transporter ??
      nodemailer.createTransport({
        host: smtpConfig.host,
        port: smtpConfig.port,
        secure: smtpConfig.secure,
        connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
        greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
        socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
        ...(smtpConfig.user && smtpConfig.pass
          ? {
              auth: {
                user: smtpConfig.user,
                pass: smtpConfig.pass,
              },
            }
          : {}),
      });
  }

  async send(input: SendMailInput): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    });
  }

  onModuleDestroy(): void {
    this.transporter.close();
  }
}
