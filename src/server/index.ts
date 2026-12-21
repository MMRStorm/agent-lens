import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { getPluginDataDir } from './data-paths.js';
import { LiveStore } from './live-store.js';
import { AntigravityParser } from './transcript-parser.js';
import { exportSessionReport } from './exporter.js';
import type { MonitorPayload, SessionDetail } from '../shared/types.js';

const APP_URI = 'ui://agent-lens/app.html';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveUiHtmlPath(): string {
  if (process.env.AGENT_LENS_UI_HTML && process.env.AGENT_LENS_UI_HTML.trim()) {
    return path.resolve(process.env.AGENT_LENS_UI_HTML.trim());
  }
  const sameDir = path.join(__dirname, 'ui.html');
  if (fs.existsSync(sameDir)) return sameDir;
  const distSibling = path.join(__dirname, 'index.html');
  if (fs.existsSync(distSibling)) return distSibling;
  return path.resolve(__dirname, '../../dist/ui.html');
}

function readUiHtml(): string {
  const htmlPath = resolveUiHtmlPath();
  try {
    return fs.readFileSync(htmlPath, 'utf8');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `<!doctype html><html><body style="font-family:system-ui;padding:24px;color:#c00"><h3>Agent Lens UI missing</h3><p>${msg}</p></body></html>`;
  }
}

function formatStatusMarkdown(
  detail: SessionDetail | null,
  activeCount: number,
  hooksActive: boolean,
): string {
  if (!detail) {
    return `Agent Lens: ${activeCount} active conversation(s). Hooks: ${hooksActive ? 'live' : 'transcript-fallback'}. No session selected.`;
  }
  const s = detail.summary;
  const lines: string[] = [
    `**${s.title}** (\`${s.id.slice(0, 8)}\`)`,
    `- Status: **${s.status}** | Orchestrator Phase: **${s.phase}**${s.isOrchestrated ? ' (Plan/Execute)' : ''}`,
    `- Models: Planner=${s.plannerModel?.label ?? '—'}, Executor=${s.executorModel?.label ?? '—'}, Active=${s.activeModel?.label ?? '—'}`,
    `- Agents: ${s.activeAgentsCount} active, ${s.subagentCount} subagent(s), ${s.backgroundTaskCount} task log(s)`,
    `- Telemetry: ${s.stepCount} steps, ${s.toolCallCount} tool calls, ${s.errorCount} error(s), ${s.handoffCount} handoff(s), ${s.cacheHitPct}% cache hit`,
    `- Alerts: ${s.alertCount} active (${s.criticalAlertCount} critical)`,
    `- Live Hooks: ${hooksActive ? 'active' : 'transcript polling'}`,
  ];
  if (detail.alerts.length > 0) {
    lines.push('- Active alerts:');
    for (const a of detail.alerts.slice(0, 5)) {
      lines.push(`  - [${a.severity.toUpperCase()}] **${a.title}** — ${a.detail}`);
    }
  }
  if (s.currentFocus) lines.push(`- Focus: ${s.currentFocus}`);
  if (s.currentTool) {
    lines.push(`- In-flight tool: \`${s.currentTool.name}\` ${s.currentTool.argsSummary}`);
  }
  if (detail.rootAgent.children.length > 0) {
    lines.push('- Subagents:');
    for (const child of detail.rootAgent.children) {
      lines.push(
        `  - **${child.role}** (${child.typeName}) — ${child.status} · ${child.model?.label ?? '—'} · ${child.toolCallCount} tools`,
      );
    }
  }
  return lines.join('\n');
}

const dataDir = getPluginDataDir();
const liveStore = new LiveStore(dataDir);
const parser = new AntigravityParser(liveStore);

const server = new McpServer({
  name: 'agent-lens',
  version: '1.1.1',
});

registerAppResource(
  server,
  'Agent Lens Dashboard',
  APP_URI,
  {
    description: 'Interactive real-time dashboard for Antigravity agents and Plan/Execute orchestrator.',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: readUiHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  }),
);

// Model-visible + UI entrypoint tool
registerAppTool(
  server,
  'open_agent_monitor',
  {
    title: 'Agent Lens',
    description:
      'Opens the Agent Lens live dashboard showing every active Antigravity agent, subagent, swarm worker, background task, and the Plan/Execute Orchestrator phase, handoffs, focus, and token usage.',
    inputSchema: {
      conversation_id: z.string().optional().describe('Optional conversation ID to focus on.'),
      limit: z.number().int().min(1).max(60).optional().describe('Max recent sessions to include.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Agent Lens', hideFloatingComposer: true },
          { type: 'global', title: 'Agent Lens' },
        ],
      },
    },
  },
  async ({ conversation_id, limit }) => {
    const dashboard = parser.getDashboardSnapshot({ limit: limit ?? 20 });
    const targetId = conversation_id || dashboard.sessions[0]?.id;
    const selectedSession = targetId ? parser.getSessionDetail(targetId) : null;
    const settings = liveStore.getSettings();

    const payload: MonitorPayload = {
      dashboard,
      selectedSession,
      settings,
    };

    const summaryText = formatStatusMarkdown(
      selectedSession,
      dashboard.activeConversationCount,
      dashboard.hooksActive,
    );

    return {
      content: [{ type: 'text', text: summaryText }],
      structuredContent: payload as unknown as Record<string, unknown>,
    };
  },
);

// Model-only text summary tool (for fast status checks without opening a pane)
server.registerTool(
  'get_agents_status',
  {
    title: 'Get Agents Status',
    description:
      'Returns a concise real-time summary of active Antigravity agents, subagents, Plan/Execute orchestrator phase, handoffs, in-flight tools, and errors.',
    inputSchema: {
      conversation_id: z.string().optional().describe('Optional conversation ID to inspect.'),
      include_idle: z.boolean().optional().describe('Include idle conversations (default true).'),
    },
  },
  async ({ conversation_id, include_idle }) => {
    const dashboard = parser.getDashboardSnapshot({
      limit: 15,
      onlyActive: include_idle === false,
    });
    const targetId = conversation_id || dashboard.sessions[0]?.id;
    const detail = targetId ? parser.getSessionDetail(targetId) : null;
    const sections: string[] = [
      formatStatusMarkdown(detail, dashboard.activeConversationCount, dashboard.hooksActive),
    ];

    if (dashboard.sessions.length > 1) {
      sections.push('\n### Recent Sessions');
      for (const s of dashboard.sessions.slice(0, 8)) {
        sections.push(
          `- \`${s.id.slice(0, 8)}\` **${s.title}** — ${s.status} (${s.phase}) · ${s.activeAgentsCount} active / ${s.subagentCount} sub`,
        );
      }
    }

    return {
      content: [{ type: 'text', text: sections.join('\n') }],
    };
  },
);

// App-only polling & settings tools
registerAppTool(
  server,
  'app_get_dashboard',
  {
    title: 'Get Dashboard Snapshot',
    description: 'App-only tool returning the latest Agent Lens dashboard snapshot.',
    inputSchema: {
      limit: z.number().int().min(1).max(60).optional(),
      search: z.string().optional(),
      onlyActive: z.boolean().optional(),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['app'],
      },
    },
  },
  async ({ limit, search, onlyActive }) => {
    const dashboard = parser.getDashboardSnapshot({ limit, search, onlyActive });
    return {
      content: [{ type: 'text', text: `${dashboard.sessions.length} session(s)` }],
      structuredContent: dashboard as unknown as Record<string, unknown>,
    };
  },
);

registerAppTool(
  server,
  'app_get_session_detail',
  {
    title: 'Get Session Detail',
    description: 'App-only tool returning full agent tree, orchestrator handoffs, tokens, messages, tasks, and recent timeline.',
    inputSchema: {
      conversationId: z.string(),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['app'],
      },
    },
  },
  async ({ conversationId }) => {
    const detail = parser.getSessionDetail(conversationId);
    if (!detail) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Session not found: ${conversationId}` }],
      };
    }
    return {
      content: [{ type: 'text', text: detail.summary.title }],
      structuredContent: detail as unknown as Record<string, unknown>,
    };
  },
);

registerAppTool(
  server,
  'app_get_agent_trace',
  {
    title: 'Get Agent Trace',
    description: 'App-only paginated step trace for a conversation and all its nested subagents.',
    inputSchema: {
      conversationId: z.string(),
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
      filter: z
        .enum(['all', 'orchestrator', 'subagents', 'tools', 'errors', 'thinking'])
        .optional(),
      search: z.string().optional(),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['app'],
      },
    },
  },
  async ({ conversationId, limit, offset, filter, search }) => {
    const trace = parser.getAgentTrace(conversationId, { limit, offset, filter, search });
    if (!trace) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Trace not found: ${conversationId}` }],
      };
    }
    return {
      content: [{ type: 'text', text: `${trace.steps.length}/${trace.total} steps` }],
      structuredContent: trace as unknown as Record<string, unknown>,
    };
  },
);

registerAppTool(
  server,
  'app_get_settings',
  {
    title: 'Get UI Settings',
    description: 'App-only tool reading persisted Agent Lens UI preferences.',
    inputSchema: {},
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['app'],
      },
    },
  },
  async () => {
    const settings = liveStore.getSettings();
    return {
      content: [{ type: 'text', text: JSON.stringify(settings) }],
      structuredContent: settings as unknown as Record<string, unknown>,
    };
  },
);

registerAppTool(
  server,
  'app_save_settings',
  {
    title: 'Save UI Settings',
    description: 'App-only tool saving persisted Agent Lens UI preferences.',
    inputSchema: {
      pollIntervalMs: z.number().int().min(0).max(60000).optional(),
      autoFollowActive: z.boolean().optional(),
      showThinking: z.boolean().optional(),
      locale: z.enum(['auto', 'fr', 'en']).optional(),
      tokenBudget: z.number().int().min(0).max(50_000_000).optional(),
      errorLoopThreshold: z.number().int().min(2).max(20).optional(),
      stuckToolSeconds: z.number().int().min(15).max(3600).optional(),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['app'],
      },
    },
  },
  async ({
    pollIntervalMs,
    autoFollowActive,
    showThinking,
    locale,
    tokenBudget,
    errorLoopThreshold,
    stuckToolSeconds,
  }) => {
    const settings = liveStore.saveSettings({
      pollIntervalMs,
      autoFollowActive,
      showThinking,
      locale,
      tokenBudget,
      errorLoopThreshold,
      stuckToolSeconds,
    });
    return {
      content: [{ type: 'text', text: 'Settings saved' }],
      structuredContent: settings as unknown as Record<string, unknown>,
    };
  },
);

registerAppTool(
  server,
  'app_export_session',
  {
    title: 'Export Session Report',
    description: 'App-only tool exporting a secret-redacted Markdown or JSON report for a session, optionally saved to PLUGIN_DATA/exports.',
    inputSchema: {
      conversationId: z.string(),
      format: z.enum(['markdown', 'json']),
      saveToDisk: z.boolean().optional(),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
        visibility: ['app'],
      },
    },
  },
  async ({ conversationId, format, saveToDisk }) => {
    const detail = parser.getSessionDetail(conversationId);
    if (!detail) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Session not found: ${conversationId}` }],
      };
    }
    const result = exportSessionReport(detail, format, {
      saveToDisk,
      exportsDir: liveStore.getExportsDir(),
    });
    return {
      content: [
        {
          type: 'text',
          text: result.savedPath
            ? `Exported ${result.fileName} to ${result.savedPath}`
            : `Generated ${result.fileName} (${result.byteSize} bytes)`,
        },
      ],
      structuredContent: result as unknown as Record<string, unknown>,
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[agent-lens] Fatal server error:', err);
  process.exit(1);
});
