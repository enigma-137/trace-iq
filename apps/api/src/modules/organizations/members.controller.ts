import { Body, Controller, Delete, Get, Headers, Param, Patch } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from '../auth/auth.service';
import { OrganizationsService, UpdateMemberRoleRequestBody } from './organizations.service';

/**
 * Team membership management. Listing is open to any authenticated member of an
 * organization; every mutation requires an owner/admin session with completed
 * step-up (when the account has MFA enrolled). People join by accepting an invite
 * (InvitesController); there is deliberately no route that adds an account directly.
 */
@Controller('v1/organization/members')
export class MembersController {
  constructor(
    private readonly authService: AuthService,
    private readonly organizationsService: OrganizationsService
  ) {}

  @Get()
  async listMembers(@Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    return this.organizationsService.listMembers(user);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch(':userId/role')
  async updateMemberRole(
    @Param('userId') userId: string,
    @Body() body: UpdateMemberRoleRequestBody,
    @Headers('authorization') authorization?: string
  ) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireSupabaseSession(user);
    this.authService.requireStepUpIfEnrolled(user);
    return this.organizationsService.updateMemberRole(user, userId, body.role);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Delete(':userId')
  async removeMember(@Param('userId') userId: string, @Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireSupabaseSession(user);
    this.authService.requireStepUpIfEnrolled(user);
    return this.organizationsService.removeMember(user, userId);
  }
}