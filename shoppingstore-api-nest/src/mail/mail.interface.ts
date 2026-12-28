export const MAIL_SERVICE = Symbol('MAIL_SERVICE');

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailService {
  send(input: SendMailInput): Promise<void>;
}
