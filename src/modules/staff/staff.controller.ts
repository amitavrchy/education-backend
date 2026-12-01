import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import { PrismaService } from '../../database/prisma/prisma.service.js';
import { asText } from '../../common/utils/json.util.js';
import { notFound } from '../../common/exceptions/app.exception.js';
import { AccessPolicyService } from '../access/access-policy.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RecordStoreService, type Entity } from '../records/record-store.service.js';

type Row = Record<string, unknown> & { studentId: string };

/**
 * Cross-student lists for staff screens (per-student collections otherwise need one request per
 * student): the teacher's answer-script queue and an exam's results. Rows carry `studentId`.
 */
@ApiTags('staff')
@ApiBearerAuth()
@Controller('staff')
export class StaffController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly store: RecordStoreService,
    private readonly notifications: NotificationsService,
  ) {}

  private async rows(user: AuthenticatedUser, collection: string): Promise<Row[]> {
    const ids = await this.access.accessibleStudentIds(user, 'scores');
    const rows = await this.prisma.record.findMany({
      where: { collection, ...(ids === 'all' ? { NOT: { scope: '' } } : { scope: { in: ids } }) },
      select: { scope: true, data: true },
      take: 5000,
    });
    return rows.map((r) => ({ ...(r.data as Record<string, unknown>), studentId: r.scope }));
  }

  @Get('evaluations')
  @RequirePermissions('evaluation.review')
  @ApiOperation({
    summary: 'Answer scripts of the students this reviewer may see (optional ?stage=)',
  })
  async evaluations(@CurrentUser() user: AuthenticatedUser, @Query('stage') stage?: string) {
    const list = await this.rows(user, 'evaluations');
    return list
      .filter((e) => !stage || e.stage === stage)
      .sort((a, b) => asText(b.createdAt).localeCompare(asText(a.createdAt)));
  }

  @Post('assignments/:id/remind')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('assignment.manage')
  @ApiOperation({ summary: 'Remind the students who have not submitted an assignment (in-app + push)' })
  async remind(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const a = await this.store.find<{ title: string; teacherId: string; dueAt?: string } & Entity>(
      { collection: 'assignments', scope: '' },
      id,
    );
    if (!a || (a.teacherId !== user.id && !user.permissions.includes('users.manage'))) notFound('Assignment');
    const pending = await this.prisma.record.findMany({
      where: { collection: 'submissions', data: { path: ['assignmentId'], equals: id } },
      select: { data: true },
    });
    const studentIds = pending
      .map((r) => r.data as { studentId?: string; status?: string })
      .filter((s) => s.status === 'pending' && s.studentId)
      .map((s) => s.studentId!);
    await this.notifications.push(studentIds, {
      portal: 'student',
      type: 'new_assignment',
      title: `রিমাইন্ডার: ${a.title}`,
      body: a.dueAt ? `জমার শেষ সময় ${a.dueAt.slice(0, 10)} — এখনো জমা দাওনি।` : 'অ্যাসাইনমেন্টটি এখনো জমা দাওনি।',
      href: '/student/planner',
      priority: 'high',
    });
    return { reminded: studentIds.length };
  }

  @Get('exam-attempts')
  @RequirePermissions('exams.manage', 'exam.create')
  @ApiOperation({ summary: 'Finished attempts of one exam across students (?examId=)' })
  async examAttempts(@CurrentUser() user: AuthenticatedUser, @Query('examId') examId?: string) {
    const list = (await this.rows(user, 'examAttempts')).filter((a) => a.result && (!examId || a.examId === examId));
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(list.map((a) => a.studentId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(users.map((u) => [u.id, u.name]));
    return list.map((a) => ({ ...a, studentName: names.get(a.studentId) ?? null }));
  }
}
