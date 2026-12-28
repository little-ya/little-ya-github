import type { Transporter } from 'nodemailer';
import { LogMailService } from './log-mail.service.js';
import { NoopMailService } from './noop-mail.service.js';
import { SmtpMailService } from './smtp-mail.service.js';

describe('MailService implementations', () => {
  it('SmtpMailService delegates to transporter.sendMail and closes on destroy', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'm1' });
    const close = vi.fn();
    const service = new SmtpMailService(
      {
        host: 'smtp.example.com',
        port: 465,
        secure: true,
        from: 'Shop <no-reply@example.com>',
      },
      { sendMail, close } as unknown as Transporter,
    );

    await service.send({
      to: 'alice@example.com',
      subject: '重置密码',
      text: 'reset link',
      html: '<p>reset link</p>',
    });

    expect(sendMail).toHaveBeenCalledWith({
      from: 'Shop <no-reply@example.com>',
      to: 'alice@example.com',
      subject: '重置密码',
      text: 'reset link',
      html: '<p>reset link</p>',
    });

    service.onModuleDestroy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('LogMailService stays silent in test env and NoopMailService never logs body text', async () => {
    const logService = new LogMailService();
    const logSpy = vi.spyOn(
      (logService as unknown as { logger: { log: (msg: string) => void } })
        .logger,
      'log',
    );
    await expect(
      logService.send({
        to: 'alice@example.com',
        subject: '测试',
        text: 'hello',
      }),
    ).resolves.toBeUndefined();
    expect(logSpy).not.toHaveBeenCalled();

    const noopService = new NoopMailService();
    const warnSpy = vi.spyOn(
      (noopService as unknown as { logger: { warn: (msg: string) => void } })
        .logger,
      'warn',
    );
    await expect(
      noopService.send({
        to: 'alice@example.com',
        subject: '找回密码',
        text: 'SUPER_SECRET_RESET_TOKEN_12345',
      }),
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).not.toContain('SUPER_SECRET_RESET_TOKEN');
    expect(warnSpy.mock.calls[0][0]).toContain('domain=example.com');
  });
});
