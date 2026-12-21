export type OrchestratorPhase = 'planning' | 'executing' | 'reviewing' | 'single';

export type AgentStatus =
  | 'thinking'
  | 'running_tool'
  | 'waiting'
  | 'idle'
  | 'error'
  | 'cancelled';

export type ModelTier = 'planner' | 'executor' | 'flash' | 'other';

export interface FormattedModel {
  raw: string;
  label: string;
  tier: ModelTier;
}

export interface InFlightTool {
  id: string;
  name: string;
  argsSummary: string;
  startedAt: string;
  stepIdx?: number;
}

export interface LiveHookEvent {
  id: string;
  timestamp: string;
  event: string;
  conversationId: string;
  toolName?: string;
  argsSummary?: string;
  modelName?: string;
  durationMs?: number;
  error?: string;
  terminationReason?: string;
}

export interface LiveConvState {
  conversationId: string;
  status: AgentStatus;
  modelName?: string;
  lastEvent: string;
  lastEventAt: string;
  invocationNum?: number;
  inFlightTools: InFlightTool[];
  lastCompletedTool?: {
    id: string;
    name: string;
    argsSummary: string;
    completedAt: string;
    durationMs?: number;
    error?: string;
  };
  lastError?: string;
  terminationReason?: string;
  fullyIdle?: boolean;
  artifactDirectoryPath?: string;
  transcriptPath?: string;
  cwd?: string;
}

export interface OrchestratorHandoff {
  id: string;
  stepIndex: number;
  timestamp: string;
  fromPhase: OrchestratorPhase;
  toPhase: OrchestratorPhase;
  fromModel?: FormattedModel;
  toModel?: FormattedModel;
  trigger:
    | 'exit_plan_mode'
    | 'enter_plan_mode'
    | 'plan_mode_off'
    | 'plan_mode_on'
    | 'plan_review_due';
  reason?: string;
  planPreview?: string;
}

export interface ChecklistStep {
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'skipped' | 'failed';
}

export interface SwarmPlan {
  goal?: {
    title?: string;
    line?: string;
  };
  tasks?: Record<string, string>;
  threads?: Array<{
    id: string;
    title: string;
    goal?: string;
    tasks?: string[];
  }>;
}

export interface BackgroundTaskInfo {
  taskId: string;
  fileName: string;
  updatedAt: string;
  sizeBytes: number;
  isRecent: boolean;
  tailPreview: string[];
}

export interface TokenBreakdown {
  input: number;
  cacheRead: number;
  output: number;
  cacheHitPct: number;
}

export interface PhaseTokenStats {
  planner: TokenBreakdown;
  executor: TokenBreakdown;
  subagents: TokenBreakdown;
  other: TokenBreakdown;
  total: TokenBreakdown;
}

export interface AgentNode {
  id: string;
  parentId?: string;
  isRoot: boolean;
  title: string;
  role: string;
  typeName: string;
  status: AgentStatus;
  phase: OrchestratorPhase;
  model?: FormattedModel;
  spawnStepIndex?: number;
  workspaceUris?: string[];
  currentFocus?: string;
  currentTool?: InFlightTool;
  inFlightTools: InFlightTool[];
  stepCount: number;
  toolCallCount: number;
  errorCount: number;
  tokens: TokenBreakdown;
  lastActivityAt: string;
  lastError?: string;
  source: 'hook' | 'transcript' | 'both';
  children: AgentNode[];
}

export interface InterAgentMessage {
  id: string;
  timestamp: string;
  senderId: string;
  senderLabel: string;
  recipientId: string;
  recipientLabel: string;
  title?: string;
  priority?: string;
  preview: string;
  isRead?: boolean;
}

export interface TimelineToolCall {
  name: string;
  argsSummary: string;
}

export interface TimelineStep {
  id: string;
  conversationId: string;
  agentLabel: string;
  agentRole: string;
  isSubagent: boolean;
  stepIndex: number;
  timestamp: string;
  type: string;
  source: string;
  phase: OrchestratorPhase;
  model?: FormattedModel;
  status?: string;
  contentPreview?: string;
  thinkingPreview?: string;
  toolCalls: TimelineToolCall[];
  inputTokens?: number;
  cacheReadTokens?: number;
  outputTokens?: number;
  isError: boolean;
}

export interface SessionSummary {
  id: string;
  title: string;
  status: AgentStatus;
  phase: OrchestratorPhase;
  isOrchestrated: boolean;
  plannerModel?: FormattedModel;
  executorModel?: FormattedModel;
  activeModel?: FormattedModel;
  activeAgentsCount: number;
  subagentCount: number;
  backgroundTaskCount: number;
  stepCount: number;
  toolCallCount: number;
  errorCount: number;
  handoffCount: number;
  totalTokens: number;
  cacheHitPct: number;
  currentFocus?: string;
  currentTool?: InFlightTool;
  lastActivityAt: string;
  hasLiveHook: boolean;
}

export interface SessionDetail {
  summary: SessionSummary;
  rootAgent: AgentNode;
  checklist: ChecklistStep[];
  swarmPlan?: SwarmPlan;
  handoffs: OrchestratorHandoff[];
  phaseTokens: PhaseTokenStats;
  messages: InterAgentMessage[];
  backgroundTasks: BackgroundTaskInfo[];
  recentTimeline: TimelineStep[];
  totalTimelineSteps: number;
  hooksActive: boolean;
}

export interface AgentTraceResponse {
  conversationId: string;
  total: number;
  offset: number;
  limit: number;
  steps: TimelineStep[];
}

export interface DashboardSnapshot {
  generatedAt: string;
  dataSources: string[];
  hooksActive: boolean;
  hooksLastEventAt?: string;
  activeConversationCount: number;
  totalActiveAgents: number;
  totalErrors: number;
  sessions: SessionSummary[];
  recentHookEvents: LiveHookEvent[];
}

export type LocalePreference = 'auto' | 'fr' | 'en';

export interface UiSettings {
  pollIntervalMs: number;
  autoFollowActive: boolean;
  showThinking: boolean;
  locale: LocalePreference;
}

export const DEFAULT_UI_SETTINGS: UiSettings = {
  pollIntervalMs: 2000,
  autoFollowActive: true,
  showThinking: true,
  locale: 'auto',
};

export interface MonitorPayload {
  dashboard: DashboardSnapshot;
  selectedSession: SessionDetail | null;
  settings: UiSettings;
}
