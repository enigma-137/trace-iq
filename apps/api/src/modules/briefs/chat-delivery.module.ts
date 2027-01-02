import { Module } from '@nestjs/common';
import { ChatNotifier } from './chat-notifier';
import { DiscordClient } from './discord.client';
import { SlackClient } from './slack.client';
import { TelegramClient } from './telegram.client';
import { WhatsAppClient } from './whatsapp.client';
import { WhatsAppSender } from './whatsapp.sender';

/**
 * Telegram, Slack, Discord and WhatsApp delivery. It needs only billing (a global module), so both the daily brief and alerts
 * can use it. (The brief module depends on insights, billing and AI, and the AI module already
 * depends on alerts, so alerts cannot import the brief module without a cycle.)
 */
@Module({
  providers: [TelegramClient, SlackClient, DiscordClient, WhatsAppClient, WhatsAppSender, ChatNotifier],
  exports: [TelegramClient, SlackClient, DiscordClient, WhatsAppClient, WhatsAppSender, ChatNotifier]
})
export class ChatDeliveryModule {}
