import { Injectable, Logger } from '@nestjs/common';
import type { MailService, SendMailInput } from './mail.interface.js';

@Injectable()
export class NoopMailService implements MailService {
  private readonly logger = new Logger(NoopMailService.name);

  async send(input: SendMailInput): Promise<void> {
    const domain = input.to.includes('@')
      ? input.to.slice(input.to.lastIndexOf('@') + 1)
      : 'unknown';
    this.logger.warn(
      `[MAIL_DRIVER=noop] Mail delivery skipped (domain=${domain}, subject="${input.subject}")`,
    );
  }
}
