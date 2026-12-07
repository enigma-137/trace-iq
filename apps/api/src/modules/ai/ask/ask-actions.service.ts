import { ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service';
import { AuthService } from '../../auth/auth.service';
import { FlagsService } from '../../flags/flags.service';
import { DashboardsService } from '../../dashboards/dashboards.service';
import { SavedInsightsService } from '../../insights/saved-insights.service';
import { FunnelsService } from '../../funnels/funnels.service';
import { AnalyticsService } from '../../analytics/analytics.service';
import { AiToolDefinition } from '../providers/ai-provider.interface';
import { ToolExecutionContext } from '../tools/tool.interface';
import { ASK_ACTION_TOOLS, ActionServices, AskActionTool } from './action-tools';

export type AskActionStatus = 'pending' | 'running' | 'executed' | 'failed' | 'cancelled';

/** What the chat shows on an action card. */
export interface AskAction {
  id: string;
  tool: string;
  title: string;
  details: string[];
  status: AskActionStatus;
  resultSummary: string | null;
  resultUrl: string | null;
  error: string | null;
  investigationId: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface ActionToolCallResult {
  /** Sent back to the model as the tool result. */
  modelContent: unknown;
  summary: string;
  success: boolean;
  /** Present for write tools: the card to show under the answer. */
  action?: AskAction;
}

/** How long a proposal can wait for Confirm before it lapses. */
const PENDING_TTL_MS = 30 * 60_000;

const ACTION_COLUMNS = `
  id, tool, title, details, status,
  result_summary AS "resultSummary", result_url AS "resultUrl", error,
  investigation_id AS "investigationId", created_at AS "createdAt", expires_at AS "expiresAt"`;

@Injectable()
export class AskActionsService {
  private readonly logger = new Logger(AskActionsService.name);
  private readonly tools = new Map<string, AskActionTool>(ASK_ACTION_TOOLS.map((t) => [t.name, t]));

  constructor(
    private readonly database: DatabaseService,
    @Optional() private readonly auth?: AuthService,
    // Flags, dashboards and insights are looked up lazily: InsightsModule already imports AiModule,
    // so importing them back here would make a module cycle.
    @Optional() private readonly moduleRef?: ModuleRef
  ) {}

  isActionTool(name: string): boolean {
    return this.tools.has(name);
  }

  getToolDefinitionsForAi(): AiToolDefinition[] {
    return ASK_ACTION_TOOLS.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters }
    }));
  }

  protected services(): ActionServices {
    const get = <T>(token: new (...args: never[]) => T): T | undefined => {
      try {
        return this.moduleRef?.get(token, { strict: false });
      } catch {
        return undefined;
      }
    };
    return {
      flags: get(FlagsService),
      dashboards: get(DashboardsService),
      insights: get(SavedInsightsService),
      funnels: get(FunnelsService),
      analytics: get(AnalyticsService)
    };
  }

  /**
   * Handles a model's call to one of these tools. Read tools answer. Write tools are planned;
   * a plan that needs confirming is stored as pending, the rest run now and are stored as done.
   */
  async handleToolCall(
    name: string,
    ctx: ToolExecutionContext,
    rawArgs: string | Record<string, unknown>,
    refs: { conversationId?: string; investigationId?: string }
  ): Promise<ActionToolCallResult> {
    const tool = this.tools.get(name);
    if (!tool) return { success: false, summary: `Tool "${name}" is not available.`, modelContent: { error: 'Unknown tool' } };

    const args = parseArgs(rawArgs);
    const services = this.services();

    let plan;
    try {
      this.auth?.requireScope(ctx.user, tool.scope);
      plan = await tool.plan(ctx, args, services);
    } catch (err) {
      const message = errorMessage(err);
      return { success: false, summary: `${name}: ${message}`, modelContent: { error: message } };
    }

    if (tool.kind === 'read') {
      try {
        const outcome = await tool.execute(ctx, plan.input, services);
        return { success: true, summary: outcome.summary, modelContent: outcome.data ?? { summary: outcome.summary } };
      } catch (err) {
        const message = errorMessage(err);
        return { success: false, summary: `${name}: ${message}`, modelContent: { error: message } };
      }
    }

    const id = `act_${randomUUID()}`;
    const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
    await this.database.query(
      `INSERT INTO ai_actions (id, organization_id, project_id, user_id, conversation_id, investigation_id,
                               tool, title, details, input, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12)`,
      [
        id,
        ctx.organizationId,
        ctx.projectId,
        ctx.user.id,
        refs.conversationId ?? null,
        refs.investigationId ?? null,
        tool.name,
        plan.title,
        JSON.stringify(plan.details),
        JSON.stringify(plan.input),
        plan.needsConfirmation ? 'pending' : 'running',
        expiresAt
      ]
    );

    if (plan.needsConfirmation) {
      const action = await this.load(id);
      return {
        success: true,
        summary: `Proposed: ${plan.title}. Waiting for the user to confirm.`,
        action,
        modelContent: {
          status: 'awaiting_confirmation',
          title: plan.title,
          details: plan.details,
          note: 'Nothing has changed yet. A Confirm button is shown under your answer; the change happens only when the user clicks it. Tell them that, and do not say it is done.'
        }
      };
    }

    const action = await this.run(id, tool, ctx, plan.input);
    return {
      success: action.status === 'executed',
      summary: action.status === 'executed' ? action.resultSummary ?? plan.title : `${plan.title} failed: ${action.error}`,
      action,
      modelContent:
        action.status === 'executed'
          ? { status: 'done', summary: action.resultSummary, link: action.resultUrl }
          : { status: 'failed', error: action.error }
    };
  }

  /** Runs a pending action for the user who was asked, once. */
  async confirm(ctx: ToolExecutionContext, actionId: string): Promise<AskAction> {
    const claimed = await this.database.query<{ tool: string; input: Record<string, unknown> }>(
      `UPDATE ai_actions SET status = 'running', decided_at = now()
       WHERE id = $1 AND project_id = $2 AND organization_id = $3 AND user_id = $4
         AND status = 'pending' AND expires_at > now()
       RETURNING tool, input`,
      [actionId, ctx.projectId, ctx.organizationId, ctx.user.id]
    );
    const row = claimed.rows[0];
    if (!row) throw await this.notClaimable(ctx, actionId);

    const tool = this.tools.get(row.tool);
    if (!tool) {
      await this.finish(actionId, { status: 'failed', error: 'This action is no longer supported.' });
      return this.load(actionId);
    }
    try {
      this.auth?.requireScope(ctx.user, tool.scope);
    } catch (err) {
      await this.finish(actionId, { status: 'failed', error: errorMessage(err) });
      throw err;
    }
    return this.run(actionId, tool, ctx, row.input ?? {});
  }

  async cancel(ctx: ToolExecutionContext, actionId: string): Promise<AskAction> {
    const result = await this.database.query(
      `UPDATE ai_actions SET status = 'cancelled', decided_at = now()
       WHERE id = $1 AND project_id = $2 AND organization_id = $3 AND user_id = $4 AND status = 'pending'`,
      [actionId, ctx.projectId, ctx.organizationId, ctx.user.id]
    );
    if (result.rowCount === 0) throw await this.notClaimable(ctx, actionId);
    return this.load(actionId);
  }

  /** Actions in a conversation, for the user who asked, oldest first. */
  async listForConversation(ctx: ToolExecutionContext, conversationId: string): Promise<AskAction[]> {
    const result = await this.database.query<Record<string, unknown>>(
      `SELECT ${ACTION_COLUMNS} FROM ai_actions
       WHERE conversation_id = $1 AND project_id = $2 AND organization_id = $3 AND user_id = $4
       ORDER BY created_at ASC`,
      [conversationId, ctx.projectId, ctx.organizationId, ctx.user.id]
    );
    return result.rows.map(toAction);
  }

  private async run(id: string, tool: AskActionTool, ctx: ToolExecutionContext, input: Record<string, unknown>): Promise<AskAction> {
    try {
      const outcome = await tool.execute(ctx, input, this.services());
      await this.finish(id, { status: 'executed', resultSummary: outcome.summary, resultUrl: outcome.url ?? null });
    } catch (err) {
      this.logger.warn(`Ask action ${tool.name} (${id}) failed: ${errorMessage(err)}`);
      await this.finish(id, { status: 'failed', error: errorMessage(err) });
    }
    return this.load(id);
  }

  private async finish(
    id: string,
    result: { status: AskActionStatus; resultSummary?: string; resultUrl?: string | null; error?: string }
  ) {
    await this.database.query(
      `UPDATE ai_actions SET status = $2, result_summary = $3, result_url = $4, error = $5, decided_at = COALESCE(decided_at, now())
       WHERE id = $1`,
      [id, result.status, result.resultSummary ?? null, result.resultUrl ?? null, result.error ? result.error.slice(0, 500) : null]
    );
  }

  private async load(id: string): Promise<AskAction> {
    const result = await this.database.query<Record<string, unknown>>(`SELECT ${ACTION_COLUMNS} FROM ai_actions WHERE id = $1`, [id]);
    if (!result.rows[0]) throw new NotFoundException('Action not found.');
    return toAction(result.rows[0]);
  }

  /** Says why an action can't be confirmed or cancelled, without revealing other users' actions. */
  private async notClaimable(ctx: ToolExecutionContext, actionId: string): Promise<Error> {
    const result = await this.database.query<{ status: AskActionStatus; expired: boolean }>(
      `SELECT status, expires_at <= now() AS expired FROM ai_actions
       WHERE id = $1 AND project_id = $2 AND organization_id = $3 AND user_id = $4`,
      [actionId, ctx.projectId, ctx.organizationId, ctx.user.id]
    );
    const row = result.rows[0];
    if (!row) return new NotFoundException('Action not found.');
    if (row.status === 'pending' && row.expired) return new ForbiddenException('This proposal expired. Ask again to get a fresh one.');
    return new ForbiddenException(`This action was already ${row.status === 'running' ? 'started' : row.status}.`);
  }
}

function parseArgs(raw: string | Record<string, unknown>): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === 'object' ? raw : {};
}

function errorMessage(err: unknown): string {
  const message = (err as { message?: unknown })?.message;
  return typeof message === 'string' && message ? message : String(err);
}

function toAction(row: Record<string, unknown>): AskAction {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ''));
  return {
    id: String(row.id),
    tool: String(row.tool),
    title: String(row.title),
    details: Array.isArray(row.details) ? (row.details as string[]) : [],
    status: row.status as AskActionStatus,
    resultSummary: (row.resultSummary as string) ?? null,
    resultUrl: (row.resultUrl as string) ?? null,
    error: (row.error as string) ?? null,
    investigationId: (row.investigationId as string) ?? null,
    createdAt: iso(row.createdAt),
    expiresAt: iso(row.expiresAt)
  };
}
