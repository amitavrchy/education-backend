import { Injectable } from '@nestjs/common';
import { notFound } from '../../common/exceptions/app.exception.js';
import { nowIso } from '../../common/utils/dates.js';
import type { UserAccount } from '../../contracts/people.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RecordStoreService, type Entity } from '../records/record-store.service.js';

const USERS = { collection: 'users', scope: '' };

export interface TicketInput {
  category: string;
  subject: string;
  message: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly store: RecordStoreService,
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  /** The caller's own UserAccount record (frontend contract). Never includes credentials. */
  async getOwnProfile(userId: string) {
    return (await this.store.find(USERS, userId)) ?? notFound('User');
  }

  /**
   * Everything stored about the user (data-portability request): the account, every record they own
   * or that is scoped to them, and their documents. Credentials and sessions are never included.
   */
  async exportData(userId: string) {
    const [account, owned, scoped, documents] = await Promise.all([
      this.store.find(USERS, userId),
      this.prisma.record.findMany({ where: { ownerId: userId }, select: { collection: true, data: true } }),
      this.prisma.record.findMany({ where: { scope: userId }, select: { collection: true, data: true } }),
      this.prisma.document.findMany({ where: { ownerId: userId }, select: { key: true, data: true } }),
    ]);
    const collections: Record<string, unknown[]> = {};
    for (const r of [...owned, ...scoped]) {
      if (r.collection === 'pushTokens') continue;
      (collections[r.collection] ??= []).push(r.data);
    }
    return {
      exportedAt: nowIso(),
      account,
      collections,
      documents: Object.fromEntries(documents.map((d) => [d.key, d.data])),
    };
  }

  /** Contact form on the public website: stored for the support team, who are notified. */
  async contact(input: { name: string; email: string; phone?: string; topic: string; message: string }) {
    const ticket = { id: RecordStoreService.newId('ct'), ...input, status: 'open', createdAt: nowIso() };
    await this.store.insert({ collection: 'contactRequests', scope: '' }, ticket);
    await this.notifications.pushToPortal(
      'admin',
      {
        portal: 'admin',
        type: 'system',
        title: `ওয়েবসাইট থেকে বার্তা: ${input.name}`,
        body: `${input.email}${input.phone ? ` · ${input.phone}` : ''} — ${input.message.slice(0, 160)}`,
        href: '/admin/people',
        priority: 'normal',
      },
      { roles: ['support', 'platform_admin', 'super_admin'] },
    );
    return { id: ticket.id };
  }

  /**
   * Opens a support ticket (help centre) or records feedback (settings) on the user's account and
   * notifies the support team, who handle it from Admin → People.
   */
  async openTicket(userId: string, input: TicketInput) {
    const account = (await this.store.find<UserAccount & Entity>(USERS, userId)) ?? notFound('User');
    const ticket = {
      id: RecordStoreService.newId('tk'),
      subject: input.subject.trim(),
      category: input.category,
      message: input.message.trim(),
      status: 'open' as const,
      at: nowIso(),
    };
    await this.store.replace(USERS, {
      ...account,
      supportTickets: [ticket, ...(account.supportTickets ?? [])].slice(0, 100),
      updatedAt: nowIso(),
    });
    const feedback = input.category === 'feedback';
    await this.notifications.pushToPortal(
      'admin',
      {
        portal: 'admin',
        type: 'system',
        title: feedback ? 'নতুন মতামত' : `নতুন সাপোর্ট টিকিট: ${ticket.subject.slice(0, 60)}`,
        body: `${account.name}: ${ticket.message.slice(0, 160)}`,
        href: `/admin/people?user=${encodeURIComponent(userId)}`,
        priority: feedback ? 'low' : 'normal',
      },
      { roles: ['support', 'platform_admin', 'super_admin'] },
    );
    return ticket;
  }
}
