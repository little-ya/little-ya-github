import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogMailService } from './log-mail.service.js';
import { readMailConfig } from './mail-config.js';
import { MAIL_SERVICE, type MailService } from './mail.interface.js';
import { NoopMailService } from './noop-mail.service.js';
import { SmtpMailService } from './smtp-mail.service.js';

@Module({
  providers: [
    {
      provide: MAIL_SERVICE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): MailService => {
        const mailConfig = readMailConfig(config);
        if (mailConfig.driver === 'smtp') {
          return new SmtpMailService(mailConfig.smtp);
        }
        if (mailConfig.driver === 'noop') {
          return new NoopMailService();
        }
        return new LogMailService();
      },
    },
  ],
  exports: [MAIL_SERVICE],
})
export class MailModule {}
