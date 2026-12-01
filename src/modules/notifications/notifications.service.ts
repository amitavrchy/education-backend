import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { ROLE_PORTAL } from '../../common/auth/permissions.js';
import type { AppNotification } from '../../contracts/operations.js';
import type { PortalKey, UserRole } from '../../contracts/user.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { QUEUE_NAMES } from '../../infrastructure/queues/queue.constants.js';
import type { EmailMessage } from '../../integrations/email/email.module.js';
import { createHash } from 'node:crypto';
import { PushService } from '../../integrations/push/push.service.js';
import { RecordStoreService, type Entity } from '../records/record-store.service.js';

const NOTIFICATIONS = { collection: 'notifications', scope: '' };
const PUSH_TOKENS = { collection: 'pushTokens', scope: '' };

interface PushToken {
  id: string;
  userId: string;
  token: string;
  platform: string;
  updatedAt: string;
}

export type NotificationInput = Omit<
  AppNotification,
  'id' | 'read' | 'archived' | 'createdAt' | 'portal'
> & { portal?: PortalKey };

/**
 * In-app notifications (frontend AppNotification + recipient `userId`) and outgoing email.
 * Server-side features push to specific users or fan out to every user of a portal/role.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: RecordStoreService,
    @InjectQueue(QUEUE_NAMES.EMAIL_NOTIFICATIONS) private readonly emailQueue: Queue<EmailMessage>,
    private readonly pushService: PushService,
  ) {}

  private static tokenId(token: string) {
    return createHash('sha256').update(token).digest('hex').slice(0, 40);
  }

  /** Remembers a phone's FCM token for the signed-in user (one row per token). */
  async registerDevice(userId: string, token: string, platform: string) {
    const row: PushToken = { id: NotificationsService.tokenId(token), userId, token, platform, updatedAt: new Date().toISOString() };
    await this.store.upsert(PUSH_TOKENS, row as PushToken & Entity, { ownerField: 'userId' });
    return { registered: true, push: this.pushService.enabled };
  }

  async unregisterDevice(userId: string, token: string) {
    const id = NotificationsService.tokenId(token);
    const row = await this.store.find<PushToken & Entity>(PUSH_TOKENS, id);
    if (row && row.userId === userId) await this.store.remove(PUSH_TOKENS, [id]);
  }

  /** Phone push for the users' devices (best effort; dead tokens are removed). */
  private async sendPush(userIds: string[], input: NotificationInput) {
    if (!this.pushService.enabled || !userIds.length) return;
    const tokens = await this.prisma.record.findMany({
      where: { collection: 'pushTokens', scope: '', ownerId: { in: userIds } },
      select: { id: true, data: true },
    });
    if (!tokens.length) return;
    const list = tokens.map((t) => (t.data as unknown as PushToken).token);
    const dead = await this.pushService.send(list, {
      title: input.title,
      body: input.body,
      data: { type: String(input.type), ...(input.href ? { href: input.href } : {}) },
    });
    if (dead.length) await this.store.remove(PUSH_TOKENS, dead.map((t) => NotificationsService.tokenId(t)));
  }

  /** Pushes one notification to each user id (best effort: never fails the caller). */
  async push(userIds: string[], input: NotificationInput): Promise<void> {
    try {
      const users = await this.prisma.user.findMany({
        where: { id: { in: [...new Set(userIds)] }, deletedAt: null },
        select: { id: true, role: true },
      });
      const now = new Date().toISOString();
      await this.store.insertMany(
        NOTIFICATIONS,
        users.map((u) => ({
          ...input,
          id: RecordStoreService.newId('ntf'),
          userId: u.id,
          portal: input.portal ?? ROLE_PORTAL[u.role as UserRole] ?? 'student',
          read: false,
          archived: false,
          createdAt: now,
        })),
        { ownerField: 'userId' },
      );
      void this.sendPush(users.map((u) => u.id), input).catch((err: unknown) =>
        this.logger.warn({ err }, 'Phone push failed'),
      );
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to push notification');
    }
  }

  /** Fans out to every active user whose role maps to `portal` (optionally one institution). */
  async pushToPortal(
    portal: PortalKey,
    input: NotificationInput,
    opts: { institutionId?: string | null; roles?: UserRole[] } = {},
  ): Promise<void> {
    const roles =
      opts.roles ??
      (Object.entries(ROLE_PORTAL)
        .filter(([, p]) => p === portal)
        .map(([r]) => r) as UserRole[]);
    const users = await this.prisma.user.findMany({
      where: {
        role: { in: roles },
        status: 'active',
        deletedAt: null,
        ...(opts.institutionId ? { institutionId: opts.institutionId } : {}),
      },
      select: { id: true },
      take: 5000,
    });
    await this.push(
      users.map((u) => u.id),
      { ...input, portal },
    );
  }

  async markAllRead(userId: string, portal?: string): Promise<number> {
    const rows = await this.store.all(NOTIFICATIONS, [
      { userId: [userId], read: ['false'], ...(portal ? { portal: [portal] } : {}) },
    ]);
    for (const n of rows)
      await this.store.replace(NOTIFICATIONS, { ...n, read: true }, { ownerField: 'userId' });
    return rows.length;
  }

  /** `dedupeKey` (e.g. `welcome:<userId>`) prevents sending the same email twice. */
  async queueEmail(message: EmailMessage, dedupeKey?: string): Promise<void> {
    await this.emailQueue.add('send-email', message, dedupeKey ? { jobId: dedupeKey } : undefined);
  }
}
