import { readFileSync } from 'node:fs';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { integrationsConfig, type IntegrationsConfig } from '../../config/index.js';

export interface PushMessage {
  title: string;
  body: string;
  /** String-only payload for the app (e.g. the route to open). */
  data?: Record<string, string>;
}

/** Error codes meaning the device token is gone for good (uninstalled app, token rotated). */
const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/**
 * Phone push notifications through Firebase Cloud Messaging (PUSH_PROVIDER=fcm). The service
 * account JSON comes from FCM_SERVICE_ACCOUNT (a file path or the JSON itself, optionally base64).
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private app?: App;

  constructor(@Inject(integrationsConfig.KEY) private readonly config: IntegrationsConfig) {}

  get enabled(): boolean {
    return this.config.push.provider === 'fcm' && !!this.config.push.serviceAccount;
  }

  private credentials(): Record<string, string> {
    const raw = this.config.push.serviceAccount!.trim();
    const text = raw.startsWith('{')
      ? raw
      : raw.endsWith('.json')
        ? readFileSync(raw, 'utf8')
        : Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(text) as Record<string, string>;
  }

  private messaging() {
    if (!this.app) {
      this.app =
        getApps().find((a) => a.name === 'shikkhaai-push') ??
        initializeApp({ credential: cert(this.credentials()) }, 'shikkhaai-push');
    }
    return getMessaging(this.app);
  }

  /** Sends to every token; returns the tokens that are no longer valid (to delete). */
  async send(tokens: string[], message: PushMessage): Promise<string[]> {
    if (!this.enabled || !tokens.length) return [];
    const dead: string[] = [];
    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      try {
        const res = await this.messaging().sendEachForMulticast({
          tokens: batch,
          notification: { title: message.title, body: message.body },
          data: message.data,
          android: { priority: 'high', notification: { channelId: 'shikkhaai_updates' } },
          apns: { payload: { aps: { sound: 'default' } } },
        });
        res.responses.forEach((r, k) => {
          if (!r.success && r.error && DEAD_TOKEN.has(r.error.code)) dead.push(batch[k]);
        });
      } catch (error) {
        this.logger.warn({ err: (error as Error).message }, 'Push send failed');
      }
    }
    return dead;
  }
}
