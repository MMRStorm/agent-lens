import type {
  AgentNode,
  BackgroundTaskInfo,
  OrchestratorHandoff,
  SessionAlert,
  SessionSummary,
  SwimlaneData,
  SwimlaneHandoffMarker,
  SwimlaneLane,
  SwimlaneSpan,
  SwimlaneSpanKind,
  TimelineStep,
  ToolStat,
  UiSettings,
} from '../shared/types.js';

const MERGE_GAP_MS = 12_000;
const MIN_SPAN_DURATION_MS = 1_500;
const MAX_TASK_LANES = 6;

export function buildToolStats(
  timeline: TimelineStep[],
  durationMap?: Map<string, { totalMs: number; count: number; maxMs: number }>,
): ToolStat[] {
  const counts = new Map<string, { count: number; errorCount: number }>();

  for (const step of timeline) {
    for (const tc of step.toolCalls) {
      const cur = counts.get(tc.name) ?? { count: 0, errorCount: 0 };
      cur.count += 1;
      if (step.isError) cur.errorCount += 1;
      counts.set(tc.name, cur);
    }
  }

  const stats: ToolStat[] = [];
  for (const [name, c] of counts.entries()) {
    const dur = durationMap?.get(name);
    stats.push({
      name,
      count: c.count,
      errorCount: c.errorCount,
      avgDurationMs: dur && dur.count > 0 ? Math.round(dur.totalMs / dur.count) : undefined,
      maxDurationMs: dur ? Math.round(dur.maxMs) : undefined,
    });
  }

  return stats
    .sort((a, b) => b.count - a.count || b.errorCount - a.errorCount || a.name.localeCompare(b.name))
    .slice(0, 12);
}

function groupStepsIntoSpans(
  lanePrefix: string,
  steps: TimelineStep[],
  defaultKind: SwimlaneSpanKind,
): SwimlaneSpan[] {
  const sorted = [...steps]
    .map((s) => ({ step: s, ts: Date.parse(s.timestamp) }))
    .filter((x) => Number.isFinite(x.ts))
    .sort((a, b) => a.ts - b.ts || a.step.stepIndex - b.step.stepIndex);

  const spans: SwimlaneSpan[] = [];
  for (const { step, ts } of sorted) {
    const stepKind: SwimlaneSpanKind = step.isError ? 'error' : defaultKind;
    const prev = spans[spans.length - 1];
    const toolCount = step.toolCalls.length;
    const toolNames = step.toolCalls.map((t) => t.name);

    if (
      prev &&
      prev.kind === stepKind &&
      prev.isError === step.isError &&
      ts - prev.endMs <= MERGE_GAP_MS
    ) {
      prev.endMs = Math.max(prev.endMs, ts + MIN_SPAN_DURATION_MS);
      prev.durationMs = prev.endMs - prev.startMs;
      prev.toolCount += toolCount;
      if (toolNames.length > 0 && prev.label.length < 48) {
        const extra = toolNames[0]!;
        if (!prev.label.includes(extra)) {
          prev.label = `${prev.label}, ${extra}`.slice(0, 64);
        }
      }
      continue;
    }

    const label =
      toolNames.length > 0
        ? toolNames.slice(0, 2).join(', ')
        : step.contentPreview?.slice(0, 40) || step.type;

    spans.push({
      id: `${lanePrefix}-${step.stepIndex}-${spans.length}`,
      startMs: ts,
      endMs: ts + MIN_SPAN_DURATION_MS,
      durationMs: MIN_SPAN_DURATION_MS,
      kind: stepKind,
      label,
      stepIndex: step.stepIndex,
      toolCount,
      isError: step.isError,
    });
  }

  return spans;
}

function sumSpanDuration(spans: SwimlaneSpan[]): number {
  return spans.reduce((acc, s) => acc + Math.max(0, s.durationMs), 0);
}

function computePeakConcurrency(lanes: SwimlaneLane[]): number {
  const events: Array<{ t: number; delta: number }> = [];
  for (const lane of lanes) {
    for (const span of lane.spans) {
      if (span.endMs <= span.startMs) continue;
      events.push({ t: span.startMs, delta: 1 });
      events.push({ t: span.endMs, delta: -1 });
    }
  }
  events.sort((a, b) => a.t - b.t || a.delta - b.delta);
  let cur = 0;
  let peak = 0;
  for (const ev of events) {
    cur += ev.delta;
    if (cur > peak) peak = cur;
  }
  return peak;
}

function flattenSubagents(node: AgentNode, depth = 1): Array<{ node: AgentNode; depth: number }> {
  const out: Array<{ node: AgentNode; depth: number }> = [];
  for (const child of node.children) {
    out.push({ node: child, depth });
    out.push(...flattenSubagents(child, depth + 1));
  }
  return out;
}

export function buildSwimlanes(
  rootAgent: AgentNode,
  timeline: TimelineStep[],
  handoffs: OrchestratorHandoff[],
  tasks: BackgroundTaskInfo[],
  isOrchestrated: boolean,
  nowMs = Date.now(),
): SwimlaneData {
  const lanes: SwimlaneLane[] = [];
  const rootSteps = timeline.filter((s) => !s.isSubagent);

  let plannerActiveMs = 0;
  let executorActiveMs = 0;
  let subagentActiveMs = 0;

  if (isOrchestrated) {
    const planSteps = rootSteps.filter(
      (s) => s.phase === 'planning' || s.phase === 'reviewing' || s.phase === 'single',
    );
    const execSteps = rootSteps.filter((s) => s.phase === 'executing');

    const planSpans = groupStepsIntoSpans('plan', planSteps, 'planning');
    const execSpans = groupStepsIntoSpans('exec', execSteps, 'executing');

    // Attach in-flight tools from root agent to active phase lane
    for (const tool of rootAgent.inFlightTools) {
      const startedMs = Date.parse(tool.startedAt);
      if (!Number.isFinite(startedMs)) continue;
      const endMs = Math.max(nowMs, startedMs + MIN_SPAN_DURATION_MS);
      const span: SwimlaneSpan = {
        id: `inflight-${tool.id}`,
        startMs: startedMs,
        endMs,
        durationMs: endMs - startedMs,
        kind: 'inflight',
        label: `${tool.name} (live)`,
        stepIndex: tool.stepIdx,
        toolCount: 1,
        isError: false,
      };
      if (rootAgent.phase === 'planning' || rootAgent.phase === 'reviewing') {
        planSpans.push(span);
      } else {
        execSpans.push(span);
      }
    }

    plannerActiveMs = sumSpanDuration(planSpans);
    executorActiveMs = sumSpanDuration(execSpans);

    lanes.push({
      id: `${rootAgent.id}-planner`,
      label: 'Planner',
      sublabel: 'Orchestrator',
      kind: 'planner',
      depth: 0,
      status:
        rootAgent.phase === 'planning' || rootAgent.phase === 'reviewing'
          ? rootAgent.status
          : 'idle',
      spans: planSpans,
    });
    lanes.push({
      id: `${rootAgent.id}-executor`,
      label: 'Executor',
      sublabel: 'Orchestrator',
      kind: 'executor',
      depth: 0,
      status: rootAgent.phase === 'executing' ? rootAgent.status : 'idle',
      spans: execSpans,
    });
  } else {
    const orchSpans = groupStepsIntoSpans('orch', rootSteps, 'executing');
    for (const tool of rootAgent.inFlightTools) {
      const startedMs = Date.parse(tool.startedAt);
      if (!Number.isFinite(startedMs)) continue;
      const endMs = Math.max(nowMs, startedMs + MIN_SPAN_DURATION_MS);
      orchSpans.push({
        id: `inflight-${tool.id}`,
        startMs: startedMs,
        endMs,
        durationMs: endMs - startedMs,
        kind: 'inflight',
        label: `${tool.name} (live)`,
        stepIndex: tool.stepIdx,
        toolCount: 1,
        isError: false,
      });
    }
    executorActiveMs = sumSpanDuration(orchSpans);
    lanes.push({
      id: rootAgent.id,
      label: 'Orchestrator',
      sublabel: rootAgent.model?.label,
      kind: 'orchestrator',
      depth: 0,
      status: rootAgent.status,
      spans: orchSpans,
    });
  }

  for (const { node, depth } of flattenSubagents(rootAgent)) {
    const subSteps = timeline.filter((s) => s.conversationId === node.id);
    const spans = groupStepsIntoSpans(`sub-${node.id.slice(0, 6)}`, subSteps, 'subagent');
    for (const tool of node.inFlightTools) {
      const startedMs = Date.parse(tool.startedAt);
      if (!Number.isFinite(startedMs)) continue;
      const endMs = Math.max(nowMs, startedMs + MIN_SPAN_DURATION_MS);
      spans.push({
        id: `inflight-${tool.id}`,
        startMs: startedMs,
        endMs,
        durationMs: endMs - startedMs,
        kind: 'inflight',
        label: `${tool.name} (live)`,
        stepIndex: tool.stepIdx,
        toolCount: 1,
        isError: false,
      });
    }
    subagentActiveMs += sumSpanDuration(spans);
    lanes.push({
      id: node.id,
      label: node.role,
      sublabel: node.typeName,
      kind: 'subagent',
      depth,
      status: node.status,
      spans,
    });
  }

  for (const task of tasks.slice(0, MAX_TASK_LANES)) {
    const updatedMs = Date.parse(task.updatedAt);
    if (!Number.isFinite(updatedMs)) continue;
    const startMs = updatedMs - (task.isRecent ? 6000 : MIN_SPAN_DURATION_MS);
    lanes.push({
      id: `task-${task.taskId}`,
      label: task.taskId,
      sublabel: 'task log',
      kind: 'task',
      depth: 1,
      status: task.isRecent ? 'running_tool' : 'idle',
      spans: [
        {
          id: `span-${task.taskId}`,
          startMs,
          endMs: updatedMs,
          durationMs: Math.max(MIN_SPAN_DURATION_MS, updatedMs - startMs),
          kind: task.isRecent ? 'inflight' : 'task',
          label: task.taskId,
          toolCount: 0,
          isError: false,
        },
      ],
    });
  }

  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const lane of lanes) {
    for (const span of lane.spans) {
      if (span.startMs < minTs) minTs = span.startMs;
      if (span.endMs > maxTs) maxTs = span.endMs;
    }
  }

  const handoffMarkers: SwimlaneHandoffMarker[] = [];
  for (let i = 0; i < handoffs.length; i++) {
    const h = handoffs[i]!;
    const ts = Date.parse(h.timestamp);
    if (!Number.isFinite(ts)) continue;
    if (ts < minTs) minTs = ts;
    if (ts > maxTs) maxTs = ts;
    handoffMarkers.push({
      id: h.id,
      timestampMs: ts,
      label:
        h.toPhase === 'executing'
          ? `Exec #${i + 1}`
          : h.toPhase === 'reviewing'
            ? `Review #${i + 1}`
            : `Plan #${i + 1}`,
      fromPhase: h.fromPhase,
      toPhase: h.toPhase,
      stepIndex: h.stepIndex,
    });
  }

  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs)) {
    minTs = nowMs - 10_000;
    maxTs = nowMs;
  }
  if (maxTs <= minTs) {
    maxTs = minTs + 5_000;
  }

  return {
    sessionStartMs: minTs,
    sessionEndMs: maxTs,
    totalDurationMs: maxTs - minTs,
    peakConcurrency: computePeakConcurrency(lanes),
    plannerActiveMs,
    executorActiveMs,
    subagentActiveMs,
    lanes,
    handoffMarkers,
  };
}

function walkAgents(node: AgentNode, out: AgentNode[] = []): AgentNode[] {
  out.push(node);
  for (const c of node.children) walkAgents(c, out);
  return out;
}

export function buildSessionAlerts(
  rootAgent: AgentNode,
  summary: Pick<
    SessionSummary,
    'id' | 'totalTokens' | 'billableTokens' | 'cacheHitPct' | 'handoffCount' | 'lastActivityAt'
  >,
  timeline: TimelineStep[],
  settings: UiSettings,
  nowMs = Date.now(),
): SessionAlert[] {
  const alerts: SessionAlert[] = [];
  const threshold = Math.max(2, settings.errorLoopThreshold || 2);

  // 1. Token budget guard (evaluated on non-cached billable tokens: input + output)
  const billable = summary.billableTokens;
  if (settings.tokenBudget > 0 && billable >= settings.tokenBudget * 0.8) {
    const pct = Math.round((billable / settings.tokenBudget) * 100);
    const isCritical = billable >= settings.tokenBudget;
    alerts.push({
      id: `budget-${summary.id.slice(0, 8)}`,
      severity: isCritical ? 'critical' : 'warning',
      kind: 'token_budget',
      title: isCritical
        ? `Token budget exceeded (${pct}%)`
        : `Token budget nearing limit (${pct}%)`,
      detail: `${Math.round(billable / 1000)}k / ${Math.round(settings.tokenBudget / 1000)}k non-cached tokens (excl. cache).`,
      count: billable,
      timestamp: summary.lastActivityAt,
    });
  }

  // 2. Stuck in-flight tools
  const stuckMs = Math.max(15, settings.stuckToolSeconds || 90) * 1000;
  for (const agent of walkAgents(rootAgent)) {
    for (const tool of agent.inFlightTools) {
      const started = Date.parse(tool.startedAt);
      if (!Number.isFinite(started)) continue;
      const elapsed = nowMs - started;
      if (elapsed >= stuckMs) {
        const secs = Math.round(elapsed / 1000);
        alerts.push({
          id: `stuck-${agent.id.slice(0, 6)}-${tool.id}`,
          severity: elapsed >= stuckMs * 2 ? 'critical' : 'warning',
          kind: 'stuck_tool',
          title: `Long-running tool: ${tool.name}`,
          detail: `${agent.role} has been running ${tool.name} for ${secs}s.`,
          agentId: agent.id,
          agentLabel: agent.role,
          toolName: tool.name,
          count: secs,
          timestamp: tool.startedAt,
        });
      }
    }
  }

  // 3. Consecutive error loop / burst per agent
  const byAgent = new Map<string, TimelineStep[]>();
  const chronological = [...timeline].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.stepIndex - b.stepIndex,
  );
  for (const step of chronological) {
    const arr = byAgent.get(step.conversationId) ?? [];
    arr.push(step);
    byAgent.set(step.conversationId, arr);
  }

  for (const [agentId, steps] of byAgent.entries()) {
    const toolStreaks = new Map<string, number>();
    const reportedTools = new Set<string>();
    const agentLabel = steps[0]?.agentLabel ?? 'Orchestrator';

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]!;
      if (step.isError) {
        // Associate error with its own tool call or the immediately preceding tool call step
        let toolName = step.toolCalls[0]?.name;
        if (!toolName && i > 0) {
          toolName = steps[i - 1]?.toolCalls[0]?.name;
        }
        if (toolName) {
          const nextCount = (toolStreaks.get(toolName) ?? 0) + 1;
          toolStreaks.set(toolName, nextCount);
          if (nextCount >= threshold && !reportedTools.has(toolName)) {
            reportedTools.add(toolName);
            alerts.push({
              id: `loop-${agentId.slice(0, 6)}-${toolName}`,
              severity: 'critical',
              kind: 'error_loop',
              title: `Error loop on ${toolName}`,
              detail: `${agentLabel} hit ${nextCount} consecutive errors with ${toolName}.`,
              agentId,
              agentLabel,
              toolName,
              count: nextCount,
              timestamp: step.timestamp,
            });
          }
        }
      } else if (step.toolCalls.length > 0) {
        for (const tc of step.toolCalls) {
          toolStreaks.delete(tc.name);
        }
      }
    }

    // Rolling window error burst (e.g. >= threshold+1 errors in 6 steps)
    const burstLimit = Math.max(3, threshold + 1);
    if (reportedTools.size === 0 && steps.length >= burstLimit) {
      let maxErrorsInWindow = 0;
      let burstTs = summary.lastActivityAt;
      for (let i = 0; i <= steps.length - 6; i++) {
        const win = steps.slice(i, i + 6);
        const errs = win.filter((s) => s.isError).length;
        if (errs > maxErrorsInWindow) {
          maxErrorsInWindow = errs;
          burstTs = win[win.length - 1]?.timestamp ?? burstTs;
        }
      }
      if (maxErrorsInWindow >= burstLimit) {
        alerts.push({
          id: `burst-${agentId.slice(0, 6)}`,
          severity: 'warning',
          kind: 'error_loop',
          title: `Error burst on ${agentLabel}`,
          detail: `${maxErrorsInWindow} errors detected within 6 recent steps.`,
          agentId,
          agentLabel,
          count: maxErrorsInWindow,
          timestamp: burstTs,
        });
      }
    }
  }

  // 4. Excessive Plan/Execute handoff churn
  if (summary.handoffCount >= 5) {
    alerts.push({
      id: `churn-${summary.id.slice(0, 8)}`,
      severity: 'warning',
      kind: 'handoff_churn',
      title: `High Plan/Execute churn (${summary.handoffCount} handoffs)`,
      detail: 'The orchestrator switched between planning and execution repeatedly.',
      count: summary.handoffCount,
      timestamp: summary.lastActivityAt,
    });
  }

  // 5. Low cache hit ratio on substantial sessions
  if (summary.totalTokens >= 50_000 && summary.cacheHitPct < 30) {
    alerts.push({
      id: `cache-${summary.id.slice(0, 8)}`,
      severity: 'info',
      kind: 'low_cache_hit',
      title: `Low cache hit ratio (${summary.cacheHitPct}%)`,
      detail: 'Prompt caching is below 30% on a large token session.',
      count: Math.round(summary.cacheHitPct),
      timestamp: summary.lastActivityAt,
    });
  }

  const order: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
}
