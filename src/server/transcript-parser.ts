import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentNode,
  AgentStatus,
  AgentTraceResponse,
  BackgroundTaskInfo,
  ChecklistStep,
  DashboardSnapshot,
  FormattedModel,
  InterAgentMessage,
  LiveConvState,
  OrchestratorHandoff,
  OrchestratorPhase,
  PhaseTokenStats,
  SessionDetail,
  SessionSummary,
  SwarmPlan,
  TimelineStep,
  TokenBreakdown,
} from '../shared/types.js';
import {
  decodePbtxtString,
  formatModelName,
  isSafeId,
  normalizeArgsObject,
  redactSecrets,
  summarizeToolArgs,
  truncateText,
  unwrapJsonValue,
} from '../shared/sanitize.js';
import {
  discoverAntigravityRoots,
  getAnnotationFile,
  resolveConversationDir,
  type AntigravityRoot,
} from './data-paths.js';
import type { LiveStore } from './live-store.js';
import { buildSessionAlerts, buildSwimlanes, buildToolStats } from './analytics.js';

interface RawTranscriptLine {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  created_at?: string;
  model?: string;
  input_tokens?: number;
  cache_read_tokens?: number;
  output_tokens?: number;
  content?: string;
  thinking?: string;
  tool_calls?: Array<{ name?: string; args?: unknown }>;
}

interface SubagentDescriptorFile {
  conversationId?: string;
  subagentDescriptor?: {
    typeName?: string;
    role?: string;
  };
  state?: string;
  spawnStepIndex?: number;
  workspaceUris?: string[];
}

interface RawMessageFile {
  id?: string;
  recipient?: string;
  sender?: string;
  priority?: string;
  timestamp?: string;
  hideFromUser?: boolean;
  renderDetails?: {
    messageTitle?: string;
  };
  content?: string;
}

interface ParsedConversationCache {
  mtimeMs: number;
  size: number;
  title: string;
  stepCount: number;
  toolCallCount: number;
  errorCount: number;
  lastActivityAt: string;
  activeModel?: FormattedModel;
  plannerModel?: FormattedModel;
  executorModel?: FormattedModel;
  phase: OrchestratorPhase;
  isOrchestrated: boolean;
  handoffs: OrchestratorHandoff[];
  checklist: ChecklistStep[];
  currentFocus?: string;
  tokens: TokenBreakdown;
  phaseTokens: PhaseTokenStats;
  timeline: TimelineStep[];
  subagentRefs: SubagentDescriptorFile[];
  swarmPlan?: SwarmPlan;
}

const RECENT_TRANSCRIPT_ACTIVE_MS = 18 * 1000;
const FRESH_HOOK_OVERRIDE_MS = 10 * 60 * 1000;
const FRESH_THINKING_MS = 5 * 60 * 1000;
const RECENT_TASK_MS = 30 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function makeTokenBreakdown(input = 0, cacheRead = 0, output = 0): TokenBreakdown {
  const denom = input + cacheRead;
  return {
    input,
    cacheRead,
    output,
    cacheHitPct: denom > 0 ? Math.round((cacheRead / denom) * 1000) / 10 : 0,
  };
}

function addTokens(a: TokenBreakdown, b: TokenBreakdown): TokenBreakdown {
  return makeTokenBreakdown(a.input + b.input, a.cacheRead + b.cacheRead, a.output + b.output);
}

function readTitleFromAnnotation(root: AntigravityRoot, convId: string): string | undefined {
  const file = getAnnotationFile(root, convId);
  if (!file) return undefined;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const match = raw.match(/title:\s*"((?:\\.|[^"\\])*)"/);
    if (match && match[1] !== undefined) {
      const decoded = decodePbtxtString(match[1]).trim();
      if (decoded) return decoded;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function extractUserRequestTitle(content?: string): string | undefined {
  if (!content) return undefined;
  const reqMatch = content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  const target = (reqMatch?.[1] ?? content).replace(/\s+/g, ' ').trim();
  if (!target) return undefined;
  return truncateText(redactSecrets(target), 72);
}

function readSubagentRefs(convDir: string): SubagentDescriptorFile[] {
  const subDir = path.join(convDir, '.system_generated', 'subagents');
  if (!fs.existsSync(subDir)) return [];
  const results: SubagentDescriptorFile[] = [];
  try {
    for (const file of fs.readdirSync(subDir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(
          fs.readFileSync(path.join(subDir, file), 'utf8'),
        ) as SubagentDescriptorFile;
        if (parsed && typeof parsed.conversationId === 'string' && isSafeId(parsed.conversationId)) {
          results.push(parsed);
        }
      } catch {
        // Ignore malformed subagent descriptor
      }
    }
  } catch {
    return [];
  }
  return results.sort((a, b) => (a.spawnStepIndex ?? 0) - (b.spawnStepIndex ?? 0));
}

function readSwarmPlan(convDir: string): SwarmPlan | undefined {
  const planPath = path.join(convDir, '.system_generated', 'swarm', 'plan.json');
  if (!fs.existsSync(planPath)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(planPath, 'utf8')) as SwarmPlan;
    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function readBackgroundTasks(convDir: string): BackgroundTaskInfo[] {
  const tasksDir = path.join(convDir, '.system_generated', 'tasks');
  if (!fs.existsSync(tasksDir)) return [];
  const now = Date.now();
  const tasks: BackgroundTaskInfo[] = [];

  try {
    const entries = fs
      .readdirSync(tasksDir)
      .filter((f) => f.endsWith('.log'))
      .map((f) => {
        const full = path.join(tasksDir, f);
        try {
          const stat = fs.statSync(full);
          return { file: f, full, mtimeMs: stat.mtimeMs, size: stat.size };
        } catch {
          return null;
        }
      })
      .filter((e): e is NonNullable<typeof e> => e !== null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 20);

    for (const entry of entries) {
      let tailPreview: string[] = [];
      try {
        const readSize = Math.min(entry.size, 4096);
        const fd = fs.openSync(entry.full, 'r');
        const buf = Buffer.alloc(readSize);
        fs.readSync(fd, buf, 0, readSize, Math.max(0, entry.size - readSize));
        fs.closeSync(fd);
        tailPreview = buf
          .toString('utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-4)
          .map((l) => truncateText(redactSecrets(l), 140));
      } catch {
        tailPreview = [];
      }

      tasks.push({
        taskId: entry.file.replace(/\.log$/, ''),
        fileName: entry.file,
        updatedAt: new Date(entry.mtimeMs).toISOString(),
        sizeBytes: entry.size,
        isRecent: now - entry.mtimeMs < RECENT_TASK_MS,
        tailPreview,
      });
    }
  } catch {
    return [];
  }

  return tasks;
}

function parseChecklistArgs(rawArgs: unknown): ChecklistStep[] | undefined {
  const args = normalizeArgsObject(rawArgs);
  const rawSteps = unwrapJsonValue(args['steps']);
  if (!Array.isArray(rawSteps)) return undefined;
  const steps: ChecklistStep[] = [];
  for (const item of rawSteps) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj['title'] === 'string' ? obj['title'].trim() : '';
    const status = obj['status'];
    if (
      title &&
      (status === 'pending' ||
        status === 'in_progress' ||
        status === 'done' ||
        status === 'skipped' ||
        status === 'failed')
    ) {
      steps.push({ title: truncateText(redactSecrets(title), 100), status });
    }
  }
  return steps.length > 0 ? steps : undefined;
}

export class AntigravityParser {
  private readonly liveStore: LiveStore;
  private readonly cache = new Map<string, ParsedConversationCache>();

  constructor(liveStore: LiveStore) {
    this.liveStore = liveStore;
  }

  private getRoots(): AntigravityRoot[] {
    return discoverAntigravityRoots();
  }

  private parseConversation(
    root: AntigravityRoot,
    convId: string,
    convDir: string,
    agentMeta?: { role: string; isSubagent: boolean },
  ): ParsedConversationCache | null {
    const transcriptPath = path.join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
    const subagentRefs = readSubagentRefs(convDir);
    const swarmPlan = readSwarmPlan(convDir);

    let mtimeMs = 0;
    let size = 0;
    if (fs.existsSync(transcriptPath)) {
      try {
        const stat = fs.statSync(transcriptPath);
        mtimeMs = stat.mtimeMs;
        size = stat.size;
      } catch {
        // Ignore stat race
      }
    } else {
      try {
        mtimeMs = fs.statSync(convDir).mtimeMs;
      } catch {
        return null;
      }
    }

    const cacheKey = `${root.baseDir}::${convId}::${agentMeta?.isSubagent ? 'sub' : 'root'}::${agentMeta?.role ?? ''}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
      return { ...cached, subagentRefs, swarmPlan };
    }

    let title = readTitleFromAnnotation(root, convId) || '';
    let stepCount = 0;
    let toolCallCount = 0;
    let errorCount = 0;
    let lastActivityAt = new Date(mtimeMs).toISOString();
    let activeModel: FormattedModel | undefined;
    let plannerModel: FormattedModel | undefined;
    let executorModel: FormattedModel | undefined;
    let currentPhase: OrchestratorPhase = 'single';
    let isOrchestrated = false;
    let sawPlanPhaseMarker = false;
    const handoffs: OrchestratorHandoff[] = [];
    let checklist: ChecklistStep[] = [];
    let currentFocus: string | undefined;

    let totalIn = 0;
    let totalCache = 0;
    let totalOut = 0;
    let planIn = 0;
    let planCache = 0;
    let planOut = 0;
    let execIn = 0;
    let execCache = 0;
    let execOut = 0;
    let otherIn = 0;
    let otherCache = 0;
    let otherOut = 0;

    const timeline: TimelineStep[] = [];
    const roleLabel = agentMeta?.role || 'Orchestrator';
    const isSub = Boolean(agentMeta?.isSubagent);
    const agentLabel = isSub ? roleLabel : 'Orchestrator';

    if (fs.existsSync(transcriptPath)) {
      let rawText = '';
      try {
        rawText = fs.readFileSync(transcriptPath, 'utf8');
      } catch {
        rawText = '';
      }

      const lines = rawText.split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        let obj: RawTranscriptLine;
        try {
          obj = JSON.parse(line) as RawTranscriptLine;
        } catch {
          // Skip partially flushed line during live write
          continue;
        }

        stepCount += 1;
        const stepIndex = typeof obj.step_index === 'number' ? obj.step_index : stepCount - 1;
        const timestamp =
          typeof obj.created_at === 'string' && obj.created_at.trim()
            ? obj.created_at
            : lastActivityAt;
        lastActivityAt = timestamp;

        const type = typeof obj.type === 'string' ? obj.type : 'UNKNOWN';
        const source = typeof obj.source === 'string' ? obj.source : 'UNKNOWN';
        const content = typeof obj.content === 'string' ? obj.content : '';
        const thinking = typeof obj.thinking === 'string' ? obj.thinking : '';

        if (!title && type === 'USER_INPUT') {
          title = extractUserRequestTitle(content) || '';
        }

        const formattedModel = formatModelName(obj.model);
        if (formattedModel) {
          activeModel = formattedModel;
        }

        // Detect Orchestrator Plan/Execute transitions from system messages
        if (type === 'SYSTEM_MESSAGE' && content) {
          if (content.includes('Plan mode is off: this turn runs on the execution model')) {
            isOrchestrated = true;
            const fromPhase = currentPhase;
            currentPhase = 'executing';
            handoffs.push({
              id: `${convId.slice(0, 8)}-h-${stepIndex}`,
              stepIndex,
              timestamp,
              fromPhase: fromPhase === 'single' ? 'planning' : fromPhase,
              toPhase: 'executing',
              fromModel: plannerModel,
              toModel: undefined,
              trigger: 'plan_mode_off',
            });
          } else if (content.includes('[plan review due]')) {
            isOrchestrated = true;
            currentPhase = 'reviewing';
            handoffs.push({
              id: `${convId.slice(0, 8)}-h-${stepIndex}`,
              stepIndex,
              timestamp,
              fromPhase: 'executing',
              toPhase: 'reviewing',
              fromModel: executorModel,
              toModel: plannerModel,
              trigger: 'plan_review_due',
            });
          } else if (content.includes('[plan review] Plan mode is on')) {
            isOrchestrated = true;
            const fromPhase = currentPhase;
            currentPhase = 'planning';
            handoffs.push({
              id: `${convId.slice(0, 8)}-h-${stepIndex}`,
              stepIndex,
              timestamp,
              fromPhase,
              toPhase: 'planning',
              fromModel: executorModel,
              toModel: plannerModel,
              trigger: 'plan_mode_on',
            });
          }
        }

        // Assign planner/executor models once we know phase
        if (formattedModel) {
          if (currentPhase === 'planning') {
            plannerModel = formattedModel;
            // Patch latest handoff toModel if missing
            const lastHandoff = handoffs[handoffs.length - 1];
            if (lastHandoff && lastHandoff.toPhase === 'planning' && !lastHandoff.toModel) {
              lastHandoff.toModel = formattedModel;
            }
          } else if (currentPhase === 'executing') {
            executorModel = formattedModel;
            const lastHandoff = handoffs[handoffs.length - 1];
            if (lastHandoff && lastHandoff.toPhase === 'executing' && !lastHandoff.toModel) {
              lastHandoff.toModel = formattedModel;
            }
          }
        }

        const inTok = typeof obj.input_tokens === 'number' ? obj.input_tokens : 0;
        const cacheTok = typeof obj.cache_read_tokens === 'number' ? obj.cache_read_tokens : 0;
        const outTok = typeof obj.output_tokens === 'number' ? obj.output_tokens : 0;
        totalIn += inTok;
        totalCache += cacheTok;
        totalOut += outTok;

        if (currentPhase === 'planning' || currentPhase === 'reviewing') {
          planIn += inTok;
          planCache += cacheTok;
          planOut += outTok;
        } else if (currentPhase === 'executing') {
          execIn += inTok;
          execCache += cacheTok;
          execOut += outTok;
        } else {
          otherIn += inTok;
          otherCache += cacheTok;
          otherOut += outTok;
        }

        const parsedToolCalls: Array<{ name: string; argsSummary: string }> = [];
        if (Array.isArray(obj.tool_calls)) {
          for (const tc of obj.tool_calls) {
            if (!tc || typeof tc.name !== 'string') continue;
            toolCallCount += 1;
            const name = tc.name;
            const argsSummary = summarizeToolArgs(name, tc.args, 180);
            parsedToolCalls.push({ name, argsSummary });

            if (name === 'update_focus') {
              const args = normalizeArgsObject(tc.args);
              if (typeof args['focus'] === 'string' && args['focus'].trim()) {
                currentFocus = truncateText(redactSecrets(args['focus'].trim()), 120);
              }
            } else if (name === 'update_steps') {
              const nextSteps = parseChecklistArgs(tc.args);
              if (nextSteps) checklist = nextSteps;
            } else if (name === 'exit_plan_mode') {
              isOrchestrated = true;
              sawPlanPhaseMarker = true;
              if (formattedModel) plannerModel = formattedModel;
              const args = normalizeArgsObject(tc.args);
              const planText = typeof args['plan'] === 'string' ? redactSecrets(args['plan']) : '';
              handoffs.push({
                id: `${convId.slice(0, 8)}-h-${stepIndex}`,
                stepIndex,
                timestamp,
                fromPhase: 'planning',
                toPhase: 'executing',
                fromModel: formattedModel || plannerModel,
                trigger: 'exit_plan_mode',
                planPreview: planText ? planText.slice(0, 900) : undefined,
              });
              currentPhase = 'executing';
            } else if (name === 'enter_plan_mode') {
              isOrchestrated = true;
              const args = normalizeArgsObject(tc.args);
              const reason =
                typeof args['reason'] === 'string'
                  ? truncateText(redactSecrets(args['reason']), 300)
                  : undefined;
              handoffs.push({
                id: `${convId.slice(0, 8)}-h-${stepIndex}`,
                stepIndex,
                timestamp,
                fromPhase: currentPhase,
                toPhase: 'planning',
                fromModel: formattedModel || executorModel,
                toModel: plannerModel,
                trigger: 'enter_plan_mode',
                reason,
              });
              currentPhase = 'planning';
            }
          }
        }

        const isError =
          type === 'ERROR_MESSAGE' ||
          obj.status === 'ERROR' ||
          obj.status === 'FAILED' ||
          (type === 'GENERIC' &&
            (content.startsWith('Error:') || content.includes('Command exited with code 1')));
        if (isError && (type === 'ERROR_MESSAGE' || obj.status === 'ERROR' || obj.status === 'FAILED')) {
          errorCount += 1;
        }

        // Keep meaningful steps for the timeline (skip empty generic tool blobs if needed, keep summary)
        const shouldRecord =
          type === 'USER_INPUT' ||
          type === 'PLANNER_RESPONSE' ||
          type === 'ERROR_MESSAGE' ||
          type === 'SYSTEM_MESSAGE' ||
          isError ||
          parsedToolCalls.length > 0;

        if (shouldRecord) {
          let contentPreview: string | undefined;
          if (type === 'USER_INPUT') {
            contentPreview = extractUserRequestTitle(content);
          } else if (type === 'SYSTEM_MESSAGE') {
            if (content.includes('Plan mode is off')) {
              contentPreview = 'Plan mode is off → switched to execution model';
            } else if (content.includes('[plan review due]')) {
              contentPreview = 'Plan review due → handing back to planner';
            } else if (content.includes('[plan review] Plan mode is on')) {
              contentPreview = 'Plan mode is on → planning model active';
            } else if (content.includes('sender=')) {
              const sMatch = content.match(/sender=([^\s]+)/);
              contentPreview = truncateText(
                redactSecrets(`Message from ${sMatch?.[1] ?? 'agent'}`),
                180,
              );
            } else {
              contentPreview = truncateText(redactSecrets(content.replace(/<[^>]+>/g, ' ')), 160);
            }
          } else if (content) {
            contentPreview = truncateText(redactSecrets(content), 220);
          }

          timeline.push({
            id: `${convId.slice(0, 8)}-${stepIndex}`,
            conversationId: convId,
            agentLabel,
            agentRole: roleLabel,
            isSubagent: isSub,
            stepIndex,
            timestamp,
            type,
            source,
            phase: currentPhase,
            model: formattedModel,
            status: obj.status,
            contentPreview,
            thinkingPreview: thinking ? truncateText(redactSecrets(thinking), 320) : undefined,
            toolCalls: parsedToolCalls,
            inputTokens: inTok || undefined,
            cacheReadTokens: cacheTok || undefined,
            outputTokens: outTok || undefined,
            isError,
          });
        }
      }

      // If this conversation used exit_plan_mode, move initial pre-handoff "other" tokens into planner
      if (sawPlanPhaseMarker && otherIn + otherCache + otherOut > 0) {
        planIn += otherIn;
        planCache += otherCache;
        planOut += otherOut;
        otherIn = 0;
        otherCache = 0;
        otherOut = 0;
      }

      // Deduplicate consecutive exit_plan_mode + plan_mode_off pairs cleanly while keeping planPreview
      const mergedHandoffs: OrchestratorHandoff[] = [];
      for (const h of handoffs) {
        const prev = mergedHandoffs[mergedHandoffs.length - 1];
        if (
          prev &&
          prev.trigger === 'exit_plan_mode' &&
          h.trigger === 'plan_mode_off' &&
          h.stepIndex - prev.stepIndex <= 4
        ) {
          if (!prev.toModel && h.toModel) prev.toModel = h.toModel;
          continue;
        }
        if (
          prev &&
          prev.trigger === 'enter_plan_mode' &&
          h.trigger === 'plan_mode_on' &&
          h.stepIndex - prev.stepIndex <= 4
        ) {
          if (!prev.toModel && h.toModel) prev.toModel = h.toModel;
          continue;
        }
        mergedHandoffs.push(h);
      }

      if (!title) {
        title = isSub ? roleLabel : `Session ${convId.slice(0, 8)}`;
      }

      const totalTokens = makeTokenBreakdown(totalIn, totalCache, totalOut);
      const plannerTokens = makeTokenBreakdown(planIn, planCache, planOut);
      const executorTokens = makeTokenBreakdown(execIn, execCache, execOut);
      const otherTokens = makeTokenBreakdown(otherIn, otherCache, otherOut);

      const entry: ParsedConversationCache = {
        mtimeMs,
        size,
        title,
        stepCount,
        toolCallCount,
        errorCount,
        lastActivityAt,
        activeModel,
        plannerModel,
        executorModel,
        phase: isOrchestrated ? currentPhase : 'single',
        isOrchestrated,
        handoffs: mergedHandoffs,
        checklist,
        currentFocus,
        tokens: totalTokens,
        phaseTokens: {
          planner: plannerTokens,
          executor: executorTokens,
          subagents: makeTokenBreakdown(0, 0, 0),
          other: otherTokens,
          total: totalTokens,
        },
        timeline,
        subagentRefs,
        swarmPlan,
      };
      this.cache.set(cacheKey, entry);
      return entry;
    }

    const emptyTokens = makeTokenBreakdown(0, 0, 0);
    return {
      mtimeMs,
      size,
      title: title || (isSub ? roleLabel : `Session ${convId.slice(0, 8)}`),
      stepCount: 0,
      toolCallCount: 0,
      errorCount: 0,
      lastActivityAt,
      phase: 'single',
      isOrchestrated: false,
      handoffs: [],
      checklist: [],
      tokens: emptyTokens,
      phaseTokens: {
        planner: emptyTokens,
        executor: emptyTokens,
        subagents: emptyTokens,
        other: emptyTokens,
        total: emptyTokens,
      },
      timeline: [],
      subagentRefs,
      swarmPlan,
    };
  }

  private resolveStatus(
    parsed: ParsedConversationCache,
    live?: LiveConvState,
  ): { status: AgentStatus; source: 'hook' | 'transcript' | 'both' } {
    const now = Date.now();
    const transcriptAge = now - parsed.mtimeMs;
    const hasFreshHook =
      live !== undefined && now - Date.parse(live.lastEventAt) < FRESH_HOOK_OVERRIDE_MS;

    if (hasFreshHook && live) {
      if (live.inFlightTools.length > 0) {
        return { status: 'running_tool', source: parsed.stepCount > 0 ? 'both' : 'hook' };
      }
      const eventAge = now - Date.parse(live.lastEventAt);
      if (live.status === 'thinking' && eventAge < FRESH_THINKING_MS) {
        return { status: 'thinking', source: parsed.stepCount > 0 ? 'both' : 'hook' };
      }
      if (live.status === 'error' || live.status === 'cancelled' || live.status === 'waiting') {
        return { status: live.status, source: parsed.stepCount > 0 ? 'both' : 'hook' };
      }
      if (live.status === 'idle' && transcriptAge > 5000) {
        return { status: 'idle', source: parsed.stepCount > 0 ? 'both' : 'hook' };
      }
    }

    if (transcriptAge < RECENT_TRANSCRIPT_ACTIVE_MS) {
      return { status: 'thinking', source: 'transcript' };
    }
    return { status: 'idle', source: 'transcript' };
  }

  private buildAgentTree(
    root: AntigravityRoot,
    convId: string,
    liveStates: Map<string, LiveConvState>,
    visited: Set<string>,
    descriptor?: SubagentDescriptorFile,
    parentId?: string,
  ): { node: AgentNode; parsed: ParsedConversationCache; allTimelines: TimelineStep[] } | null {
    if (visited.has(convId)) return null;
    visited.add(convId);

    const located = resolveConversationDir([root], convId);
    if (!located) return null;

    const isRoot = !parentId;
    const role = descriptor?.subagentDescriptor?.role || (isRoot ? 'Orchestrator' : 'Subagent');
    const typeName = descriptor?.subagentDescriptor?.typeName || (isRoot ? 'root' : 'subagent');

    const parsed = this.parseConversation(
      root,
      convId,
      located.convDir,
      isRoot ? undefined : { role, isSubagent: true },
    );
    if (!parsed) return null;

    const live = liveStates.get(convId);
    const { status, source } = this.resolveStatus(parsed, live);
    const liveModel = live?.modelName ? formatModelName(live.modelName) : undefined;
    const inFlightTools = live?.inFlightTools ?? [];

    const children: AgentNode[] = [];
    const allTimelines: TimelineStep[] = [...parsed.timeline];

    for (const ref of parsed.subagentRefs) {
      if (!ref.conversationId) continue;
      const childResult = this.buildAgentTree(
        root,
        ref.conversationId,
        liveStates,
        visited,
        ref,
        convId,
      );
      if (childResult) {
        children.push(childResult.node);
        allTimelines.push(...childResult.allTimelines);
      }
    }

    const lastActivity =
      live && Date.parse(live.lastEventAt) > Date.parse(parsed.lastActivityAt)
        ? live.lastEventAt
        : parsed.lastActivityAt;

    const node: AgentNode = {
      id: convId,
      parentId,
      isRoot,
      title: parsed.title,
      role,
      typeName,
      status,
      phase: parsed.phase,
      model: liveModel || parsed.activeModel,
      spawnStepIndex: descriptor?.spawnStepIndex,
      workspaceUris: descriptor?.workspaceUris,
      currentFocus: parsed.currentFocus,
      currentTool: inFlightTools[inFlightTools.length - 1],
      inFlightTools,
      stepCount: parsed.stepCount,
      toolCallCount: parsed.toolCallCount,
      errorCount: parsed.errorCount + (live?.lastError ? 1 : 0),
      tokens: parsed.tokens,
      lastActivityAt: lastActivity,
      lastError: live?.lastError,
      source,
      children,
    };

    return { node, parsed, allTimelines };
  }

  private countTree(node: AgentNode): {
    totalAgents: number;
    subagents: number;
    activeAgents: number;
    totalSteps: number;
    totalTools: number;
    totalErrors: number;
    subagentTokens: TokenBreakdown;
  } {
    let totalAgents = 1;
    let subagents = node.isRoot ? 0 : 1;
    let activeAgents =
      node.status === 'thinking' || node.status === 'running_tool' || node.status === 'waiting'
        ? 1
        : 0;
    let totalSteps = node.stepCount;
    let totalTools = node.toolCallCount;
    let totalErrors = node.errorCount;
    let subagentTokens = node.isRoot ? makeTokenBreakdown(0, 0, 0) : node.tokens;

    for (const child of node.children) {
      const c = this.countTree(child);
      totalAgents += c.totalAgents;
      subagents += c.subagents;
      activeAgents += c.activeAgents;
      totalSteps += c.totalSteps;
      totalTools += c.totalTools;
      totalErrors += c.totalErrors;
      subagentTokens = addTokens(subagentTokens, c.subagentTokens);
    }

    return {
      totalAgents,
      subagents,
      activeAgents,
      totalSteps,
      totalTools,
      totalErrors,
      subagentTokens,
    };
  }

  private buildMessages(convDir: string, rootNode: AgentNode): InterAgentMessage[] {
    const msgDir = path.join(convDir, '.system_generated', 'messages');
    if (!fs.existsSync(msgDir)) return [];

    const nameById = new Map<string, string>();
    const indexNodes = (n: AgentNode) => {
      nameById.set(n.id, n.isRoot ? 'Orchestrator' : n.role);
      for (const c of n.children) indexNodes(c);
    };
    indexNodes(rootNode);

    const resolveLabel = (raw?: string): string => {
      if (!raw) return 'Unknown';
      if (raw === 'system') return 'System';
      if (raw.includes('/task-')) {
        const parts = raw.split('/');
        return `Task ${parts[parts.length - 1]}`;
      }
      return nameById.get(raw) || `Agent ${raw.slice(0, 8)}`;
    };

    const messages: InterAgentMessage[] = [];
    try {
      const files = fs
        .readdirSync(msgDir)
        .filter((f) => f.endsWith('.json') && f !== 'read.json')
        .map((f) => {
          const full = path.join(msgDir, f);
          try {
            return { full, mtimeMs: fs.statSync(full).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter((e): e is NonNullable<typeof e> => e !== null)
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, 50);

      for (const f of files) {
        try {
          const raw = JSON.parse(fs.readFileSync(f.full, 'utf8')) as RawMessageFile;
          if (!raw || typeof raw !== 'object') continue;
          const sender = raw.sender || 'system';
          const recipient = raw.recipient || rootNode.id;
          messages.push({
            id: raw.id || path.basename(f.full, '.json'),
            timestamp: raw.timestamp || new Date(f.mtimeMs).toISOString(),
            senderId: sender,
            senderLabel: resolveLabel(sender),
            recipientId: recipient,
            recipientLabel: resolveLabel(recipient),
            title: raw.renderDetails?.messageTitle,
            priority: raw.priority,
            preview: truncateText(redactSecrets(raw.content || ''), 280),
          });
        } catch {
          // Ignore malformed message file
        }
      }
    } catch {
      return [];
    }

    return messages.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }

  private collectTopLevelIds(
    roots: AntigravityRoot[],
    liveStates: Map<string, LiveConvState>,
  ): Array<{ root: AntigravityRoot; convId: string; mtimeMs: number }> {
    const childIds = new Set<string>();
    const candidates = new Map<string, { root: AntigravityRoot; convId: string; mtimeMs: number }>();

    for (const root of roots) {
      let entries: string[] = [];
      try {
        entries = fs.readdirSync(root.brainDir);
      } catch {
        continue;
      }

      for (const name of entries) {
        if (!UUID_RE.test(name)) continue;
        const convDir = path.join(root.brainDir, name);
        let stat: fs.Stats;
        try {
          stat = fs.statSync(convDir);
          if (!stat.isDirectory()) continue;
        } catch {
          continue;
        }

        // Record child subagents so they nest under their parent instead of cluttering top-level
        const subDir = path.join(convDir, '.system_generated', 'subagents');
        if (fs.existsSync(subDir)) {
          try {
            for (const sf of fs.readdirSync(subDir)) {
              if (sf.endsWith('.json')) {
                childIds.add(sf.slice(0, -5));
              }
            }
          } catch {
            // ignore
          }
        }

        let mtimeMs = stat.mtimeMs;
        const transcriptPath = path.join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
        if (fs.existsSync(transcriptPath)) {
          try {
            mtimeMs = Math.max(mtimeMs, fs.statSync(transcriptPath).mtimeMs);
          } catch {
            // ignore
          }
        }
        const live = liveStates.get(name);
        if (live) {
          mtimeMs = Math.max(mtimeMs, Date.parse(live.lastEventAt) || 0);
        }

        const existing = candidates.get(name);
        if (!existing || mtimeMs > existing.mtimeMs) {
          candidates.set(name, { root, convId: name, mtimeMs });
        }
      }
    }

    return [...candidates.values()]
      .filter((c) => !childIds.has(c.convId))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  }

  getDashboardSnapshot(options?: {
    limit?: number;
    search?: string;
    onlyActive?: boolean;
  }): DashboardSnapshot {
    const roots = this.getRoots();
    const liveStates = this.liveStore.getAllLiveStates();
    const hooksStatus = this.liveStore.getHooksStatus();
    const topLevel = this.collectTopLevelIds(roots, liveStates);

    const limit = Math.min(Math.max(options?.limit ?? 20, 1), 60);
    const search = (options?.search ?? '').trim().toLowerCase();
    const onlyActive = Boolean(options?.onlyActive);
    const settings = this.liveStore.getSettings();

    const allSummaries: SessionSummary[] = [];
    // Inspect up to 40 most recent sessions for fast response
    for (const item of topLevel.slice(0, 40)) {
      const visited = new Set<string>();
      const tree = this.buildAgentTree(item.root, item.convId, liveStates, visited);
      if (!tree) continue;

      const located = resolveConversationDir([item.root], item.convId);
      const tasks = located ? readBackgroundTasks(located.convDir) : [];
      const counts = this.countTree(tree.node);
      const totalTokensObj = addTokens(tree.parsed.tokens, counts.subagentTokens);
      const totalTokensCount = totalTokensObj.input + totalTokensObj.cacheRead + totalTokensObj.output;
      const billableTokensCount = totalTokensObj.input + totalTokensObj.output;

      const sessionAlerts = buildSessionAlerts(
        tree.node,
        {
          id: item.convId,
          totalTokens: totalTokensCount,
          billableTokens: billableTokensCount,
          cacheHitPct: totalTokensObj.cacheHitPct,
          handoffCount: tree.parsed.handoffs.length,
          lastActivityAt: tree.node.lastActivityAt,
        },
        tree.allTimelines,
        settings,
      );
      const criticalAlertCount = sessionAlerts.filter((a) => a.severity === 'critical').length;

      const summary: SessionSummary = {
        id: item.convId,
        title: tree.parsed.title,
        status: tree.node.status,
        phase: tree.parsed.phase,
        isOrchestrated: tree.parsed.isOrchestrated,
        plannerModel: tree.parsed.plannerModel,
        executorModel: tree.parsed.executorModel,
        activeModel: tree.node.model,
        activeAgentsCount: counts.activeAgents,
        subagentCount: counts.subagents,
        backgroundTaskCount: tasks.length,
        stepCount: counts.totalSteps,
        toolCallCount: counts.totalTools,
        errorCount: counts.totalErrors,
        handoffCount: tree.parsed.handoffs.length,
        alertCount: sessionAlerts.length,
        criticalAlertCount,
        totalTokens: totalTokensCount,
        billableTokens: billableTokensCount,
        cacheHitPct: totalTokensObj.cacheHitPct,
        currentFocus: tree.parsed.currentFocus,
        currentTool: tree.node.currentTool,
        lastActivityAt: tree.node.lastActivityAt,
        hasLiveHook: tree.node.source === 'hook' || tree.node.source === 'both',
      };

      if (onlyActive && summary.activeAgentsCount === 0) continue;
      if (search) {
        const hay = `${summary.title} ${summary.id} ${summary.currentFocus ?? ''} ${summary.activeModel?.label ?? ''}`.toLowerCase();
        if (!hay.includes(search)) continue;
      }

      allSummaries.push(summary);
    }

    // Sort active conversations first, then by recency
    allSummaries.sort((a, b) => {
      const aAct = a.activeAgentsCount > 0 ? 1 : 0;
      const bAct = b.activeAgentsCount > 0 ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt);
    });

    const activeConversationCount = allSummaries.filter((s) => s.activeAgentsCount > 0).length;
    const totalActiveAgents = allSummaries.reduce((acc, s) => acc + s.activeAgentsCount, 0);
    const totalErrors = allSummaries.reduce((acc, s) => acc + s.errorCount, 0);
    const totalAlerts = allSummaries.reduce((acc, s) => acc + s.alertCount, 0);
    const criticalAlerts = allSummaries.reduce((acc, s) => acc + s.criticalAlertCount, 0);

    return {
      generatedAt: new Date().toISOString(),
      dataSources: roots.map((r) => r.label),
      hooksActive: hooksStatus.active,
      hooksLastEventAt: hooksStatus.lastEventAt,
      activeConversationCount,
      totalActiveAgents,
      totalErrors,
      totalAlerts,
      criticalAlerts,
      sessions: allSummaries.slice(0, limit),
      recentHookEvents: this.liveStore.getRecentHookEvents(40),
    };
  }

  getSessionDetail(conversationId: string): SessionDetail | null {
    if (!isSafeId(conversationId)) return null;
    const roots = this.getRoots();
    const located = resolveConversationDir(roots, conversationId);
    if (!located) return null;

    const liveStates = this.liveStore.getAllLiveStates();
    const hooksStatus = this.liveStore.getHooksStatus();
    const visited = new Set<string>();
    const tree = this.buildAgentTree(located.root, conversationId, liveStates, visited);
    if (!tree) return null;

    const backgroundTasks = readBackgroundTasks(located.convDir);
    const messages = this.buildMessages(located.convDir, tree.node);
    const counts = this.countTree(tree.node);

    const combinedTotal = addTokens(
      addTokens(tree.parsed.phaseTokens.planner, tree.parsed.phaseTokens.executor),
      addTokens(tree.parsed.phaseTokens.subagents, addTokens(tree.parsed.phaseTokens.other, counts.subagentTokens)),
    );

    const phaseTokens: PhaseTokenStats = {
      planner: tree.parsed.phaseTokens.planner,
      executor: tree.parsed.phaseTokens.executor,
      subagents: counts.subagentTokens,
      other: tree.parsed.phaseTokens.other,
      total: combinedTotal,
    };

    const sortedTimeline = [...tree.allTimelines].sort(
      (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.stepIndex - a.stepIndex,
    );

    const settings = this.liveStore.getSettings();
    const totalTokensCount =
      combinedTotal.input + combinedTotal.cacheRead + combinedTotal.output;
    const billableTokensCount = combinedTotal.input + combinedTotal.output;
    const alerts = buildSessionAlerts(
      tree.node,
      {
        id: conversationId,
        totalTokens: totalTokensCount,
        billableTokens: billableTokensCount,
        cacheHitPct: combinedTotal.cacheHitPct,
        handoffCount: tree.parsed.handoffs.length,
        lastActivityAt: tree.node.lastActivityAt,
      },
      tree.allTimelines,
      settings,
    );
    const criticalAlertCount = alerts.filter((a) => a.severity === 'critical').length;
    const durationMap = this.liveStore.getToolDurationStats(conversationId);
    const toolStats = buildToolStats(tree.allTimelines, durationMap);
    const swimlanes = buildSwimlanes(
      tree.node,
      tree.allTimelines,
      tree.parsed.handoffs,
      backgroundTasks,
      tree.parsed.isOrchestrated,
    );

    const summary: SessionSummary = {
      id: conversationId,
      title: tree.parsed.title,
      status: tree.node.status,
      phase: tree.parsed.phase,
      isOrchestrated: tree.parsed.isOrchestrated,
      plannerModel: tree.parsed.plannerModel,
      executorModel: tree.parsed.executorModel,
      activeModel: tree.node.model,
      activeAgentsCount: counts.activeAgents,
      subagentCount: counts.subagents,
      backgroundTaskCount: backgroundTasks.length,
      stepCount: counts.totalSteps,
      toolCallCount: counts.totalTools,
      errorCount: counts.totalErrors,
      handoffCount: tree.parsed.handoffs.length,
      alertCount: alerts.length,
      criticalAlertCount,
      totalTokens: totalTokensCount,
      billableTokens: billableTokensCount,
      cacheHitPct: combinedTotal.cacheHitPct,
      currentFocus: tree.parsed.currentFocus,
      currentTool: tree.node.currentTool,
      lastActivityAt: tree.node.lastActivityAt,
      hasLiveHook: tree.node.source === 'hook' || tree.node.source === 'both',
    };

    return {
      summary,
      rootAgent: tree.node,
      checklist: tree.parsed.checklist,
      swarmPlan: tree.parsed.swarmPlan,
      handoffs: tree.parsed.handoffs,
      phaseTokens,
      messages,
      backgroundTasks,
      recentTimeline: sortedTimeline.slice(0, 80),
      totalTimelineSteps: sortedTimeline.length,
      alerts,
      toolStats,
      swimlanes,
      hooksActive: hooksStatus.active,
    };
  }

  getAgentTrace(
    conversationId: string,
    options?: {
      limit?: number;
      offset?: number;
      filter?: 'all' | 'orchestrator' | 'subagents' | 'tools' | 'errors' | 'thinking';
      search?: string;
    },
  ): AgentTraceResponse | null {
    if (!isSafeId(conversationId)) return null;
    const roots = this.getRoots();
    const located = resolveConversationDir(roots, conversationId);
    if (!located) return null;

    const liveStates = this.liveStore.getAllLiveStates();
    const visited = new Set<string>();
    const tree = this.buildAgentTree(located.root, conversationId, liveStates, visited);
    if (!tree) return null;

    const filter = options?.filter ?? 'all';
    const search = (options?.search ?? '').trim().toLowerCase();
    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);
    const offset = Math.max(options?.offset ?? 0, 0);

    let steps = [...tree.allTimelines].sort(
      (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.stepIndex - a.stepIndex,
    );

    if (filter === 'orchestrator') steps = steps.filter((s) => !s.isSubagent);
    if (filter === 'subagents') steps = steps.filter((s) => s.isSubagent);
    if (filter === 'tools') steps = steps.filter((s) => s.toolCalls.length > 0);
    if (filter === 'errors') steps = steps.filter((s) => s.isError);
    if (filter === 'thinking') steps = steps.filter((s) => Boolean(s.thinkingPreview));

    if (search) {
      steps = steps.filter((s) => {
        const hay = `${s.agentLabel} ${s.contentPreview ?? ''} ${s.thinkingPreview ?? ''} ${s.toolCalls.map((t) => `${t.name} ${t.argsSummary}`).join(' ')}`.toLowerCase();
        return hay.includes(search);
      });
    }

    return {
      conversationId,
      total: steps.length,
      offset,
      limit,
      steps: steps.slice(offset, offset + limit),
    };
  }
}
