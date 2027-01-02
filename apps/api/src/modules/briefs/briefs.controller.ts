import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Redirect,
  Req,
  UnauthorizedException
} from '@nestjs/common';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { AuthService } from '../auth/auth.service';
import { BriefChannelPatch, BriefsService } from './briefs.service';
import { verifyWhatsAppSignature } from './whatsapp.client';

function secretMatches(received: string | undefined, name: 'TELEGRAM_WEBHOOK_SECRET' | 'WHATSAPP_VERIFY_TOKEN'): boolean {
  const expected = (process.env[name] ?? '').trim();
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

@Controller('v1')
export class BriefsController {
  constructor(
    private readonly authService: AuthService,
    private readonly briefs: BriefsService
  ) {}

  @Get('dashboard/briefs')
  async overview(@Headers('authorization') authorization?: string, @Query('projectId') projectId?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:read');
    return this.briefs.getOverview(user, projectId);
  }

  @Post('dashboard/briefs/slack/link')
  async slackLink(
    @Body() body: { projectId?: string; timezone?: unknown; returnTo?: unknown },
    @Headers('authorization') authorization?: string
  ) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.createSlackLink(user, body?.projectId, body?.timezone, body?.returnTo);
  }

  /** Slack sends the browser here after the person picks a channel; we send it on to the dashboard. */
  @Get('integrations/slack/callback')
  @Redirect()
  async slackCallback(@Query('code') code?: string, @Query('state') state?: string, @Query('error') error?: string) {
    return { url: await this.briefs.finishSlackInstall({ code, state, error }), statusCode: 302 };
  }

  @Post('dashboard/briefs/discord/link')
  async discordLink(
    @Body() body: { projectId?: string; timezone?: unknown; returnTo?: unknown },
    @Headers('authorization') authorization?: string
  ) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.createDiscordLink(user, body?.projectId, body?.timezone, body?.returnTo);
  }

  /** Discord sends the browser here after the person picks a channel; we send it on to the dashboard. */
  @Get('integrations/discord/callback')
  @Redirect()
  async discordCallback(@Query('code') code?: string, @Query('state') state?: string, @Query('error') error?: string) {
    return { url: await this.briefs.finishDiscordInstall({ code, state, error }), statusCode: 302 };
  }

  @Get('dashboard/briefs/telegram')
  async telegram(@Headers('authorization') authorization?: string, @Query('projectId') projectId?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:read');
    return this.briefs.getTelegram(user, projectId);
  }

  @Post('dashboard/briefs/telegram/link')
  async link(@Body() body: { projectId?: string; timezone?: unknown }, @Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.createTelegramLink(user, body?.projectId, body?.timezone);
  }

  @Post('dashboard/briefs/whatsapp/link')
  async whatsappLink(@Body() body: { projectId?: string; timezone?: unknown }, @Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.createWhatsAppLink(user, body?.projectId, body?.timezone);
  }

  /** Meta calls this once, when the webhook is set up, and expects its challenge back. */
  @Get('integrations/whatsapp/webhook')
  @Header('content-type', 'text/plain')
  whatsappVerify(
    @Query('hub.mode') mode?: string,
    @Query('hub.verify_token') token?: string,
    @Query('hub.challenge') challenge?: string
  ) {
    if (mode !== 'subscribe' || typeof token !== 'string' || !secretMatches(token, 'WHATSAPP_VERIFY_TOKEN')) throw new UnauthorizedException();
    if (typeof challenge !== 'string' || !/^[\w-]{1,200}$/.test(challenge)) throw new UnauthorizedException();
    return challenge;
  }

  /** Meta posts messages people send us, and delivery failures, signed with the app secret. */
  @Post('integrations/whatsapp/webhook')
  @HttpCode(200)
  async whatsappWebhook(@Req() request: Request & { rawBody?: Buffer }, @Headers('x-hub-signature-256') signature?: string) {
    if (!verifyWhatsAppSignature((process.env.WHATSAPP_APP_SECRET ?? '').trim(), request.rawBody, signature)) throw new UnauthorizedException();
    await this.briefs.handleWhatsAppWebhook(request.body);
    return { ok: true };
  }

  @Put('dashboard/briefs/channels/:id')
  async update(@Param('id') id: string, @Body() body: BriefChannelPatch, @Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.updateChannel(user, id, body ?? {});
  }

  @Delete('dashboard/briefs/channels/:id')
  async remove(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.deleteChannel(user, id);
  }

  @Post('dashboard/briefs/channels/:id/test')
  async test(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    const user = await this.authService.getDashboardUser(authorization);
    this.authService.requireScope(user, 'analytics:write');
    return this.briefs.sendTest(user, id);
  }

  /** Telegram posts every message to the bot here, signed with the secret set at registration. */
  @Post('integrations/telegram/webhook')
  @HttpCode(200)
  async webhook(@Body() update: unknown, @Headers('x-telegram-bot-api-secret-token') secret?: string) {
    if (!secretMatches(secret, 'TELEGRAM_WEBHOOK_SECRET')) throw new UnauthorizedException();
    await this.briefs.handleTelegramUpdate((update ?? {}) as Parameters<BriefsService['handleTelegramUpdate']>[0]);
    return { ok: true };
  }
}
