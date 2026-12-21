import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  AgentNode,
  ExportFormat,
  ExportResult,
  SessionDetail,
} from '../shared/types.js';
import { redactSecrets } from '../shared/sanitize.js';

const MAX_INLINE_BYTES = 320 * 1024;

function formatStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    '-',
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('');
}

function formatTok(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function renderAgentTreeMd(node: AgentNode, depth = 0): string[] {
  const indent = '  '.repeat(depth);
  const tot = node.tokens.input + node.tokens.cacheRead + node.tokens.output;
  const line = `${indent}- **${redactSecrets(node.role)}** (${node.typeName}) — \`${node.status}\` · ${node.model?.label ?? '—'} · ${node.stepCount} steps · ${node.toolCallCount} tools · ${node.errorCount} err · ${formatTok(tot)} tok`;
  const lines = [line];
  for (const child of node.children) {
    lines.push(...renderAgentTreeMd(child, depth + 1));
  }
  return lines;
}

function escapeYaml(val: string): string {
  return JSON.stringify(redactSecrets(val));
}

export function buildMarkdownReport(detail: SessionDetail, exportedAtIso: string): string {
  const { summary, alerts, toolStats, phaseTokens, handoffs, checklist, rootAgent, backgroundTasks, recentTimeline } = detail;
  const lines: string[] = [
    '---',
    `title: ${escapeYaml(summary.title)}`,
    `session_id: ${summary.id}`,
    `status: ${summary.status}`,
    `phase: ${summary.phase}`,
    `orchestrated: ${summary.isOrchestrated}`,
    `exported_at: ${exportedAtIso}`,
    'source: agent-lens',
    '---',
    '',
    `# Agent Lens Report — ${redactSecrets(summary.title)}`,
    '',
    '## Summary',
    '',
    '| Metric | Value |',
    '| :--- | :--- |',
    `| Session ID | \`${summary.id}\` |`,
    `| Status | \`${summary.status}\` |`,
    `| Orchestrator Phase | \`${summary.phase}\` (${summary.isOrchestrated ? 'Plan ↔ Execute' : 'Single'}) |`,
    `| Planner Model | ${summary.plannerModel?.label ?? '—'} |`,
    `| Executor Model | ${summary.executorModel?.label ?? '—'} |`,
    `| Active / Subagents | ${summary.activeAgentsCount} active / ${summary.subagentCount} subagent(s) |`,
    `| Steps / Tool Calls / Errors | ${summary.stepCount} / ${summary.toolCallCount} / ${summary.errorCount} |`,
    `| Handoffs | ${summary.handoffCount} |`,
    `| Tokens (Cache Hit) | ${formatTok(summary.totalTokens)} (${summary.cacheHitPct}% cache hit) |`,
    `| Alerts | ${summary.alertCount} (${summary.criticalAlertCount} critical) |`,
  ];

  if (summary.currentFocus) {
    lines.push(`| Current Focus | ${redactSecrets(summary.currentFocus)} |`);
  }

  lines.push(
    '',
    '## Token Breakdown',
    '',
    `- **Planner:** ${formatTok(phaseTokens.planner.input + phaseTokens.planner.cacheRead + phaseTokens.planner.output)} (cache ${phaseTokens.planner.cacheHitPct}%)`,
    `- **Executor:** ${formatTok(phaseTokens.executor.input + phaseTokens.executor.cacheRead + phaseTokens.executor.output)} (cache ${phaseTokens.executor.cacheHitPct}%)`,
    `- **Subagents:** ${formatTok(phaseTokens.subagents.input + phaseTokens.subagents.cacheRead + phaseTokens.subagents.output)} (cache ${phaseTokens.subagents.cacheHitPct}%)`,
    '',
  );

  if (alerts.length > 0) {
    lines.push('## Alerts', '');
    for (const a of alerts) {
      const icon = a.severity === 'critical' ? '🔴' : a.severity === 'warning' ? '🟠' : '🔵';
      lines.push(`- ${icon} **${redactSecrets(a.title)}** — ${redactSecrets(a.detail)}`);
    }
    lines.push('');
  }

  lines.push('## Agent Hierarchy', '', ...renderAgentTreeMd(rootAgent), '');

  if (checklist.length > 0) {
    lines.push('## Checklist', '');
    for (const s of checklist) {
      const mark = s.status === 'done' ? 'x' : ' ';
      const suffix = s.status === 'in_progress' ? ' *(in progress)*' : s.status === 'failed' ? ' *(failed)*' : '';
      lines.push(`- [${mark}] ${redactSecrets(s.title)}${suffix}`);
    }
    lines.push('');
  }

  if (handoffs.length > 0) {
    lines.push('## Plan ↔ Execute Handoffs', '');
    for (const h of handoffs) {
      lines.push(
        `### Step #${h.stepIndex}: ${h.fromPhase} → ${h.toPhase} (\`${h.trigger}\`)`,
        `- Models: ${h.fromModel?.label ?? '—'} → ${h.toModel?.label ?? '—'}`,
      );
      if (h.reason) lines.push(`- Reason: ${redactSecrets(h.reason)}`);
      if (h.planPreview) {
        lines.push('', '```markdown', redactSecrets(h.planPreview), '```');
      }
      lines.push('');
    }
  }

  if (toolStats.length > 0) {
    lines.push(
      '## Tool Hotspots',
      '',
      '| Tool | Calls | Errors | Avg Duration |',
      '| :--- | ---: | ---: | ---: |',
    );
    for (const ts of toolStats) {
      const dur = ts.avgDurationMs !== undefined ? `${ts.avgDurationMs} ms` : '—';
      lines.push(`| \`${ts.name}\` | ${ts.count} | ${ts.errorCount} | ${dur} |`);
    }
    lines.push('');
  }

  if (backgroundTasks.length > 0) {
    lines.push('## Background Tasks', '');
    for (const t of backgroundTasks.slice(0, 10)) {
      lines.push(`- \`${t.taskId}\` (${t.isRecent ? 'active' : 'done'}, ${t.sizeBytes} B)`);
    }
    lines.push('');
  }

  const errors = recentTimeline.filter((s) => s.isError).slice(0, 10);
  if (errors.length > 0) {
    lines.push('## Recent Errors', '');
    for (const e of errors) {
      const tools = e.toolCalls.map((tc) => `\`${tc.name}\``).join(', ');
      lines.push(
        `- **#${e.stepIndex}** (${redactSecrets(e.agentLabel)})${tools ? ` ${tools}` : ''}: ${redactSecrets(e.contentPreview ?? 'Error')}`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function buildJsonReport(detail: SessionDetail, exportedAtIso: string): string {
  const payload = {
    exportedAt: exportedAtIso,
    source: 'agent-lens',
    summary: detail.summary,
    alerts: detail.alerts,
    toolStats: detail.toolStats,
    phaseTokens: detail.phaseTokens,
    checklist: detail.checklist,
    handoffs: detail.handoffs,
    rootAgent: detail.rootAgent,
    swimlanes: detail.swimlanes,
    messages: detail.messages,
    backgroundTasks: detail.backgroundTasks,
    recentTimeline: detail.recentTimeline,
  };
  return redactSecrets(JSON.stringify(payload, null, 2));
}

export function exportSessionReport(
  detail: SessionDetail,
  format: ExportFormat,
  options?: { saveToDisk?: boolean; exportsDir?: string },
): ExportResult {
  const now = new Date();
  const exportedAtIso = now.toISOString();
  const ext = format === 'markdown' ? 'md' : 'json';
  const fileName = `agent-lens-${detail.summary.id.slice(0, 8)}-${formatStamp(now)}.${ext}`;

  const fullContent =
    format === 'markdown'
      ? buildMarkdownReport(detail, exportedAtIso)
      : buildJsonReport(detail, exportedAtIso);

  const byteSize = Buffer.byteLength(fullContent, 'utf8');
  let savedPath: string | undefined;
  let fileUri: string | undefined;

  if (options?.saveToDisk && options.exportsDir) {
    fs.mkdirSync(options.exportsDir, { recursive: true });
    savedPath = path.join(options.exportsDir, fileName);
    fs.writeFileSync(savedPath, fullContent, 'utf8');
    fileUri = pathToFileURL(savedPath).href;
  }

  let content = fullContent;
  let truncated = false;
  if (byteSize > MAX_INLINE_BYTES) {
    content = `${fullContent.slice(0, MAX_INLINE_BYTES)}\n\n... [truncated inline; full report (${byteSize} bytes) saved to disk if requested]`;
    truncated = true;
  }

  return {
    conversationId: detail.summary.id,
    format,
    fileName,
    content,
    truncated,
    byteSize,
    savedPath,
    fileUri,
  };
}
