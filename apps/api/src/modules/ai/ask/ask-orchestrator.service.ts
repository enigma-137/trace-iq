import { Injectable, Logger, Optional, RequestTimeoutException } from '@nestjs/common';
import { CencoriProvider } from '../providers/cencori.provider';
import { AiModelPolicyService } from '../models/ai-model-policy.service';
import { AiRunsService } from '../usage/ai-runs.service';
import { ToolRegistryService } from '../tools/tool-registry.service';
import { EvidenceItem, ToolExecutionContext } from '../tools/tool.interface';
import { PROMPT_REGISTRY } from '../prompts/prompt-registry';
import { AiChatMessage } from '../providers/ai-provider.interface';
import { FindingItem } from './conversation.service';
import { AskAction, AskActionsService } from './ask-actions.service';

export interface OrchestrationOptions {
  investigationId: string;
  context: ToolExecutionContext;
  question: string;
  conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachedContext?: {
    surface?: string;
    entityId?: string;
    filters?: Record<string, unknown>;
  };
  /** 'chat' is for a phone chat (Telegram): short, plain sentences, no tables. */
  style?: 'chat';
  /**
   * Lets the assistant create and change things (flags, dashboards, insights). Only for the
   * dashboard chat, which can show a Confirm button; phone chats stay read-only.
   */
  allowActions?: boolean;
  conversationId?: string;
  onProgress?: (event: { step: string; tool?: string; status: 'running' | 'completed' | 'failed' }) => void;
}

/** Added after the main prompt for chat apps, which show Markdown tables as raw pipes. */
export const CHAT_STYLE_NOTE = `This answer will be read in a Telegram chat on a phone. Be brief and go straight to the point:
- Start with one short sentence that answers the question with the key number.
- Then at most 3 short bullet points with the supporting numbers, only if they help.
- Never use tables or headings, and do not write the OBSERVED / CORRELATED / HYPOTHESIS labels. Write plain sentences. If something is a guess, say so in plain words, like "this may be because...".
- Do not add a suggested-questions section.
- Keep the whole answer under about 120 words.`;

/** Added when the dashboard chat may create and change things. */
export const ACTIONS_ENABLED_NOTE = `ACTIONS: In this chat you can also make changes with the action tools: create_feature_flag, update_feature_flag, create_dashboard, add_dashboard_widget, save_insight, create_funnel, update_funnel, run_insight_query for ad-hoc charts, and list_event_names to find real event names.
- Only make a change the user asked for in this conversation. Never change something on your own initiative because of what the data shows; suggest it instead.
- If a detail is missing and has no sensible default (e.g. which flag, what rollout), ask one short question instead of guessing.
- Some changes (turning a flag on or off, rollout and targeting changes) wait for the user: a Confirm button appears under your answer. Then say what will change and ask them to click Confirm. Never say it is done until a tool result says "done".
- After a change, say in one or two sentences what changed and link the page from the tool result as a markdown link. Skip OBSERVED / CORRELATED / HYPOTHESIS for action replies.
- You cannot delete anything, share dashboards publicly, or change replay privacy settings: point the user to the dashboard page for those.`;

/** Added when changes are not possible here (phone chats). */
export const ACTIONS_DISABLED_NOTE = `ACTIONS: In this chat you cannot create or change anything. If asked to, say so briefly and point to the dashboard page where they can do it, or suggest asking in the Ask TraceIQ panel in the dashboard.`;

export interface OrchestrationResult {
  answer: string;
  evidence: EvidenceItem[];
  /** Changes made, or waiting for Confirm, during this answer. */
  actions: AskAction[];
  findings: FindingItem[];
  suggestedFollowups: string[];
  toolCallsCount: number;
  model: string;
}

const MAX_TOOL_CALLS = 8;
const MAX_TOOL_ROUNDS = 3;
const MAX_PER_TOOL_BYTES = 32_768; // 32 KB per tool result
const MAX_AGGREGATE_TOOL_BYTES = 65_536; // 64 KB total tool data across all rounds
const TOTAL_INVESTIGATION_TIMEOUT_MS = 60_000; // 60s total wall-clock timeout

@Injectable()
export class AskOrchestratorService {
  private readonly logger = new Logger(AskOrchestratorService.name);

  constructor(
    private readonly provider: CencoriProvider,
    private readonly modelPolicy: AiModelPolicyService,
    private readonly aiRuns: AiRunsService,
    private readonly toolRegistry: ToolRegistryService,
    @Optional() private readonly actions?: AskActionsService
  ) {}

  async runInvestigation(options: OrchestrationOptions): Promise<OrchestrationResult> {
    const deadlinePromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new RequestTimeoutException('Ask TraceIQ investigation timed out (exceeded 60s deadline).'));
      }, TOTAL_INVESTIGATION_TIMEOUT_MS);
    });

    return Promise.race([
      this.executeInvestigation(options),
      deadlinePromise
    ]);
  }

  private async executeInvestigation(options: OrchestrationOptions): Promise<OrchestrationResult> {
    const { investigationId, context, question, conversationHistory = [], attachedContext, style, onProgress } = options;
    const actionsEnabled = Boolean(options.allowActions && this.actions);
    const model = this.modelPolicy.getModelForCapability('assistant');
    const promptDef = PROMPT_REGISTRY.askTraceIq;
    const promptVersion = promptDef.version;

    const toolDefinitions = [
      ...this.toolRegistry.getToolDefinitionsForAi(),
      ...(actionsEnabled ? this.actions!.getToolDefinitionsForAi() : [])
    ];
    const collectedEvidence: EvidenceItem[] = [];
    const collectedActions: AskAction[] = [];
    let totalToolCalls = 0;
    let totalToolDataBytes = 0;

    // Construct message history
    const messages: AiChatMessage[] = [
      { role: 'system', content: promptDef.systemPrompt }
    ];

    if (style === 'chat') messages.push({ role: 'system', content: CHAT_STYLE_NOTE });
    messages.push({ role: 'system', content: actionsEnabled ? ACTIONS_ENABLED_NOTE : ACTIONS_DISABLED_NOTE });

    // If there is contextual attachment, provide it as a system note
    if (attachedContext && (attachedContext.surface || attachedContext.entityId)) {
      messages.push({
        role: 'system',
        content: `User is currently viewing surface: "${attachedContext.surface || 'dashboard'}" with entityId: "${attachedContext.entityId || 'none'}" and filters: ${JSON.stringify(attachedContext.filters || {})}. Relevant tools should be used to inspect this context first if related to the question.`
      });
    }

    // Add previous conversation turns (bounded to recent 6 turns, max 8KB text)
    const recentHistory = conversationHistory.slice(-6);
    for (const msg of recentHistory) {
      const boundedContent = (msg.content || '').slice(0, 2000);
      messages.push({ role: msg.role, content: boundedContent });
    }

    // Add current user question (bounded to 2000 chars)
    messages.push({ role: 'user', content: question.slice(0, 2000) });

    let finalContent = '';
    let lastRoutedModel = model;

    // Bounded Tool Calling Loop
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      if (totalToolCalls >= MAX_TOOL_CALLS) {
        this.logger.warn(`Investigation ${investigationId} hit max tool calls limit (${MAX_TOOL_CALLS})`);
        break;
      }

      onProgress?.({
        step: round === 0 ? 'Analyzing query and selecting tools' : 'Synthesizing evidence',
        status: 'running'
      });

      const startTime = Date.now();
      let response;
      try {
        response = await this.provider.chat({
          model,
          messages,
          tools: totalToolCalls < MAX_TOOL_CALLS ? toolDefinitions : undefined,
          temperature: 0.2,
          maxTokens: 1000,
          timeoutMs: 25_000
        });
      } catch (err: any) {
        await this.aiRuns.recordRun({
          organizationId: context.organizationId,
          projectId: context.projectId,
          actorUserId: context.user.id,
          capability: 'assistant',
          promptVersion,
          requestedModel: model,
          routedModel: null,
          status: 'failed',
          latencyMs: Date.now() - startTime,
          errorMessage: err?.message || String(err),
          investigationId
        });
        throw err;
      }

      lastRoutedModel = response.routedModel;

      await this.aiRuns.recordRun({
        organizationId: context.organizationId,
        projectId: context.projectId,
        actorUserId: context.user.id,
        capability: 'assistant',
        promptVersion,
        requestedModel: model,
        routedModel: response.routedModel,
        status: 'success',
        inputTokens: response.inputTokens,
        outputTokens: response.outputTokens,
        latencyMs: response.latencyMs,
        providerRequestId: response.providerRequestId,
        investigationId
      });

      // Check if model requested tool calls
      if (response.toolCalls && response.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: response.content || '',
          tool_calls: response.toolCalls
        });

        for (const toolCall of response.toolCalls) {
          if (totalToolCalls >= MAX_TOOL_CALLS) break;
          totalToolCalls += 1;

          const toolName = toolCall.function.name;
          onProgress?.({
            step: actionsEnabled && this.actions!.isActionTool(toolName)
              ? `Working on: ${toolName.replace(/_/g, ' ')}`
              : `Inspecting ${toolName.replace(/^get_|^list_/, '').replace(/_/g, ' ')}`,
            tool: toolName,
            status: 'running'
          });

          // Always enforce authoritative tenancy context (ignoring hallucinated model arguments)
          let executionResult;
          if (actionsEnabled && this.actions!.isActionTool(toolName)) {
            const handled = await this.actions!.handleToolCall(toolName, context, toolCall.function.arguments, {
              conversationId: options.conversationId,
              investigationId
            });
            if (handled.action) collectedActions.push(handled.action);
            executionResult = { success: handled.success, summary: handled.summary, data: handled.modelContent, evidence: [] as EvidenceItem[] };
          } else {
            executionResult = await this.toolRegistry.executeTool(toolName, context, toolCall.function.arguments);
          }

          if (executionResult.evidence && executionResult.evidence.length > 0) {
            collectedEvidence.push(...executionResult.evidence);
          }

          let stringifiedData = JSON.stringify(executionResult.data ?? { summary: executionResult.summary });

          // Per-tool truncation
          if (stringifiedData.length > MAX_PER_TOOL_BYTES) {
            stringifiedData = stringifiedData.slice(0, MAX_PER_TOOL_BYTES) + '… [Truncated]';
          }

          // Aggregate tool data budget check
          totalToolDataBytes += stringifiedData.length;
          if (totalToolDataBytes > MAX_AGGREGATE_TOOL_BYTES) {
            stringifiedData = stringifiedData.slice(0, 1000) + '… [Aggregate Context Budget Reached]';
          }

          messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: stringifiedData
          });

          onProgress?.({
            step: executionResult.summary,
            tool: toolName,
            status: executionResult.success ? 'completed' : 'failed'
          });
        }
      } else {
        // Final response achieved
        finalContent = response.content;
        break;
      }
    }

    // Final synthesis call if needed
    if (!finalContent) {
      onProgress?.({ step: 'Finalizing investigation findings', status: 'running' });
      const finalResponse = await this.provider.chat({
        model,
        messages,
        temperature: 0.2,
        maxTokens: 1000,
        timeoutMs: 20_000
      });

      lastRoutedModel = finalResponse.routedModel;
      finalContent = finalResponse.content;

      await this.aiRuns.recordRun({
        organizationId: context.organizationId,
        projectId: context.projectId,
        actorUserId: context.user.id,
        capability: 'assistant',
        promptVersion,
        requestedModel: model,
        routedModel: finalResponse.routedModel,
        status: 'success',
        inputTokens: finalResponse.inputTokens,
        outputTokens: finalResponse.outputTokens,
        latencyMs: finalResponse.latencyMs,
        providerRequestId: finalResponse.providerRequestId,
        investigationId
      });
    }

    // Parse suggested follow-up questions
    const { cleanAnswer, suggestedFollowups } = this.extractFollowups(finalContent);

    // Deduplicate collected evidence items by id and type
    const uniqueEvidence = this.deduplicateEvidence(collectedEvidence);

    // Extract structured findings for grounded evidence validation
    const findings = this.extractFindings(cleanAnswer, uniqueEvidence);

    return {
      answer: cleanAnswer,
      evidence: uniqueEvidence,
      actions: collectedActions,
      findings,
      suggestedFollowups,
      toolCallsCount: totalToolCalls,
      model: lastRoutedModel
    };
  }

  private extractFollowups(content: string): { cleanAnswer: string; suggestedFollowups: string[] } {
    const followupsMatch = content.match(/SUGGESTED_QUESTIONS:\s*([\s\S]*)$/i);
    if (!followupsMatch) {
      return { cleanAnswer: content.trim(), suggestedFollowups: [] };
    }

    const cleanAnswer = content.replace(/SUGGESTED_QUESTIONS:\s*[\s\S]*$/i, '').trim();
    const rawList = followupsMatch[1] || '';
    const suggestedFollowups = rawList
      .split('\n')
      .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((line) => line.length > 3 && line.length < 150)
      .slice(0, 4);

    return { cleanAnswer, suggestedFollowups };
  }

  private extractFindings(answer: string, evidence: EvidenceItem[]): FindingItem[] {
    const findings: FindingItem[] = [];
    const lines = answer.split('\n');
    const evidenceIds = evidence.map((e) => e.id);

    for (const line of lines) {
      const trimmed = line.trim();
      if (/^[-*•]?\s*OBSERVED[:\s]/i.test(trimmed)) {
        findings.push({
          classification: 'observed',
          statement: trimmed.replace(/^[-*•]?\s*OBSERVED[:\s]*/i, '').trim(),
          evidenceIds: evidenceIds.slice(0, 2)
        });
      } else if (/^[-*•]?\s*CORRELATED[:\s]/i.test(trimmed)) {
        findings.push({
          classification: 'correlated',
          statement: trimmed.replace(/^[-*•]?\s*CORRELATED[:\s]*/i, '').trim(),
          evidenceIds: evidenceIds.slice(0, 2)
        });
      } else if (/^[-*•]?\s*HYPOTHESIS[:\s]/i.test(trimmed)) {
        findings.push({
          classification: 'hypothesis',
          statement: trimmed.replace(/^[-*•]?\s*HYPOTHESIS[:\s]*/i, '').trim(),
          evidenceIds: []
        });
      }
    }

    return findings;
  }

  private deduplicateEvidence(evidence: EvidenceItem[]): EvidenceItem[] {
    const seen = new Set<string>();
    const result: EvidenceItem[] = [];
    for (const item of evidence) {
      const key = `${item.type}:${item.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(item);
      }
    }
    return result.slice(0, 8);
  }
}

