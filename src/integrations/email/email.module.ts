import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { integrationsConfig, type IntegrationsConfig } from '../../config/index.js';

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/** Development provider: logs the email instead of sending it (EMAIL_PROVIDER=console). */
@Injectable()
class ConsoleEmailProvider implements EmailProvider {
  readonly name = 'console';
  private readonly logger = new Logger('Email');
  send(message: EmailMessage): Promise<void> {
    this.logger.log(
      { to: message.to, subject: message.subject },
      'Email (not sent: console provider)',
    );
    return Promise.resolve();
  }
}

/** Resend (https://resend.com) over its REST API (EMAIL_PROVIDER=resend, RESEND_API_KEY). */
class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';
  private readonly logger = new Logger('Email');

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      this.logger.error({ status: res.status, body }, 'Resend rejected the email');
      throw new Error(`EMAIL_SEND_FAILED (${res.status})`);
    }
  }
}

/** Any SMTP server, e.g. Gmail with an app password (EMAIL_PROVIDER=smtp, SMTP_HOST/PORT/USER/PASS). */
class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';
  private readonly logger = new Logger('Email');
  private readonly transport: Transporter;

  constructor(
    smtp: IntegrationsConfig['email']['smtp'],
    private readonly from: string,
  ) {
    this.transport = createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000,
    });
  }

  async send(message: EmailMessage): Promise<void> {
    try {
      await this.transport.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, 'SMTP rejected the email');
      throw new Error('EMAIL_SEND_FAILED (smtp)', { cause: error });
    }
  }
}

/** EMAIL_PROVIDER=none: nothing can be sent, so callers see the failure (codes are only emailed). */
class NoopEmailProvider implements EmailProvider {
  readonly name = 'none';
  send(): Promise<void> {
    return Promise.reject(new Error('EMAIL_NOT_CONFIGURED'));
  }
}

@Global()
@Module({
  providers: [
    ConsoleEmailProvider,
    {
      provide: EMAIL_PROVIDER,
      inject: [integrationsConfig.KEY, ConsoleEmailProvider],
      useFactory: (config: IntegrationsConfig, consoleProvider: ConsoleEmailProvider) => {
        if (config.email.provider === 'smtp')
          return new SmtpEmailProvider(config.email.smtp, config.email.from);
        if (config.email.provider === 'resend')
          return new ResendEmailProvider(config.email.resendApiKey ?? '', config.email.from);
        return config.email.provider === 'console' ? consoleProvider : new NoopEmailProvider();
      },
    },
  ],
  exports: [EMAIL_PROVIDER],
})
export class EmailModule {}
