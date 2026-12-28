import { Injectable, Logger } from '@nestjs/common';
import type { MailService, SendMailInput } from './mail.interface.js';

@Injectable()
export class LogMailService implements MailService {
  private readonly logger = new Logger(LogMailService.name);

  async send(input: SendMailInput): Promise<void> {
    if (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
      return;
    }
    this.logger.log(
      `[MAIL_DRIVER=log] to=${input.to} subject="${input.subject}"\n${input.text}`,
    );
  }
}
