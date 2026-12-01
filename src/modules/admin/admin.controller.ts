import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Query,
  DefaultValuePipe,
  Inject,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import { AdminService } from './admin.service.js';
import { AiServiceClient } from '../../integrations/ai-service/ai-service.client.js';
import { integrationsConfig, storageConfig, type IntegrationsConfig, type StorageConfig } from '../../config/index.js';

@ApiTags('admin')
@ApiBearerAuth()
@Controller()
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly ai: AiServiceClient,
    @Inject(integrationsConfig.KEY) private readonly integrationsConfig: IntegrationsConfig,
    @Inject(storageConfig.KEY) private readonly storage: StorageConfig,
  ) {}

  /** The frontend's `sessionRecords` collection, backed by the real refresh sessions. */
  @Get('session-records')
  @RequirePermissions('security.manage', 'users.support')
  @ApiOperation({ summary: 'Active sign-in sessions (SessionRecord[])' })
  sessions(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.sessions(user);
  }

  @Delete('session-records/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('security.manage', 'users.support')
  @ApiOperation({ summary: 'Revoke a session (signs that device out)' })
  revoke(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.admin.revokeSession(user, id);
  }

  @Get('analytics/series')
  @RequirePermissions('analytics.view')
  @ApiOperation({ summary: 'Daily platform metrics for the last N days (max 365)' })
  series(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    return this.admin.series(Math.max(1, Math.min(365, days)));
  }

  @Get('analytics/breakdowns')
  @RequirePermissions('analytics.view')
  @ApiOperation({ summary: 'MAU, revenue by plan, churn, AI tokens, retention cohorts, subject engagement' })
  breakdowns(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    return this.admin.breakdowns(Math.max(1, Math.min(365, days)));
  }

  @Get('admin/integrations')
  @RequirePermissions('security.manage')
  @ApiOperation({ summary: 'Which third-party services are configured (never the secrets)' })
  integrations() {
    const c = this.integrationsConfig;
    const s = this.storage;
    return [
      { id: 'ai', provider: c.ai.provider === 'service' ? 'Gemini (education-ai)' : 'off', configured: c.ai.provider === 'service' && !!c.ai.serviceKey },
      { id: 'email', provider: c.email.provider, configured: c.email.provider === 'resend' && !!c.email.resendApiKey, detail: c.email.from },
      { id: 'sms', provider: c.sms.provider, configured: !['console', 'none'].includes(c.sms.provider) },
      { id: 'push', provider: c.push.provider, configured: c.push.provider === 'fcm' && !!c.push.serviceAccount },
      { id: 'storage', provider: s.provider, configured: s.provider === 's3' },
      { id: 'payment', provider: c.payment.provider, configured: c.payment.provider !== 'mock' },
      { id: 'auth', provider: c.auth.demoMode ? 'demo mode' : 'production', configured: !c.auth.demoMode },
    ];
  }

  @Get('analytics/ai-usage')
  @RequirePermissions('analytics.view', 'kb.manage')
  @ApiOperation({ summary: 'AI calls, tokens, TTS seconds and estimated cost per day' })
  async aiUsage(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    const { days: rows } = await this.ai.usage(Math.max(1, Math.min(365, days)));
    // Gemini list prices (USD per 1M tokens): Flash-Lite input 0.30 / output 2.50; TTS audio 12 (25 tokens/s).
    const usd = (r: (typeof rows)[number]) => (r.input_tokens * 0.3 + r.output_tokens * 2.5 + r.audio_seconds * 25 * 12) / 1e6;
    return rows.map((r) => ({ ...r, costUsd: Math.round(usd(r) * 10000) / 10000 }));
  }

  @Get('analytics/overview')
  @RequirePermissions('admin.access', 'analytics.view')
  overview() {
    return this.admin.overview();
  }
}
