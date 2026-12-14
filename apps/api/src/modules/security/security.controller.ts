import { Body, Controller, Get, Headers, Param, Patch, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from '../auth/auth.service';
import { FindingsQuery, FindingsService, UpdateFindingRequest } from './findings.service';

@Controller('v1/dashboard/security/findings')
export class SecurityController {
  constructor(
    private readonly authService: AuthService,
    private readonly findings: FindingsService
  ) {}

  @Get()
  async list(@Headers('authorization') authorization?: string, @Query() query?: FindingsQuery) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'security:read');
    return this.findings.list(user, query ?? {});
  }

  @Get(':id')
  async get(
    @Param('id') id: string,
    @Headers('authorization') authorization?: string,
    @Query('projectId') projectId?: string
  ) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'security:read');
    return this.findings.get(user, id, projectId);
  }

  /** Resolve, ignore or reopen a finding. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateFindingRequest,
    @Headers('authorization') authorization?: string
  ) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'security:write');
    return this.findings.update(user, id, body ?? {});
  }
}
