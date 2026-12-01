import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermissions } from '../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import { zparse } from '../../common/utils/zod.util.js';
import { UsersService } from './users.service.js';

const contactBody = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.email().max(200),
  phone: z.string().trim().max(20).optional(),
  topic: z.string().trim().min(1).max(40),
  message: z.string().trim().min(10).max(4000),
});
const ticketBody = z.object({
  category: z.string().trim().min(1).max(40),
  subject: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(4000),
});

@ApiTags('users')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /** The signed-in user's own account. Requires only a valid token. */
  @Get('me')
  @ApiOkResponse({ description: 'Own UserAccount record' })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getOwnProfile(user.id);
  }

  @Get('me/export')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: 'Download everything stored about me (JSON)' })
  export(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.exportData(user.id);
  }

  @Get(':id/export')
  @RequirePermissions('users.manage', 'users.support')
  @ApiOperation({ summary: "Staff: a user's data export (privacy request)" })
  exportFor(@Param('id') id: string) {
    return this.usersService.exportData(id);
  }

  @Public()
  @Post('contact')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: 'Public website contact form (support is notified)' })
  contact(@Body() body: unknown) {
    return this.usersService.contact(zparse(contactBody, body));
  }

  @Post('me/tickets')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Open a support ticket or send feedback (support is notified)' })
  ticket(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.usersService.openTicket(user.id, zparse(ticketBody, body));
  }
}
