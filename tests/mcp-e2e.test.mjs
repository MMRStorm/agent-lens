import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const serverEntry = path.join(repoRoot, 'dist', 'server.mjs');

function writeFixtureConversation(baseDir) {
  const rootId = 'aaaa1111-bbbb-2222-cccc-333333333333';
  const subId = 'dddd4444-eeee-5555-ffff-666666666666';

  const rootLogs = path.join(baseDir, 'brain', rootId, '.system_generated', 'logs');
  const rootSubs = path.join(baseDir, 'brain', rootId, '.system_generated', 'subagents');
  const rootMsgs = path.join(baseDir, 'brain', rootId, '.system_generated', 'messages');
  const rootTasks = path.join(baseDir, 'brain', rootId, '.system_generated', 'tasks');
  const rootSwarm = path.join(baseDir, 'brain', rootId, '.system_generated', 'swarm');
  const subLogs = path.join(baseDir, 'brain', subId, '.system_generated', 'logs');
  const annDir = path.join(baseDir, 'annotations');

  for (const d of [rootLogs, rootSubs, rootMsgs, rootTasks, rootSwarm, subLogs, annDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  fs.writeFileSync(
    path.join(annDir, `${rootId}.pbtxt`),
    'title:"Tableau de bord r\\303\\251el" last_user_view_time:{seconds:1797813790}',
    'utf8',
  );

  const rootLines = [
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: '2026-12-21T00:00:00Z',
      content: '<USER_REQUEST>Build an observability plugin</USER_REQUEST>',
    },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-21T00:00:02Z',
      model: 'gemini-4-neon-xhigh',
      input_tokens: 10000,
      cache_read_tokens: 5000,
      output_tokens: 800,
      thinking: `Designing architecture with token ${['sk', '1234567890abcdefghijklmnop'].join('-')} redacted`,
      tool_calls: [
        { name: 'exit_plan_mode', args: { plan: '"# Plan\\nBuild server and UI."' } },
      ],
    },
    {
      step_index: 2,
      source: 'SYSTEM',
      type: 'SYSTEM_MESSAGE',
      status: 'DONE',
      created_at: '2026-12-21T00:00:03Z',
      content: 'Plan mode is off: this turn runs on the execution model.',
    },
    {
      step_index: 3,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-21T00:00:05Z',
      model: 'gemini-helium-high',
      input_tokens: 4000,
      cache_read_tokens: 12000,
      output_tokens: 1500,
      tool_calls: [
        { name: 'update_focus', args: { focus: '"Implementing core parser"' } },
        {
          name: 'update_steps',
          args: {
            steps: [
              { title: 'Plan architecture', status: 'done' },
              { title: 'Build UI', status: 'in_progress' },
            ],
          },
        },
        {
          name: 'invoke_subagent',
          args: { Role: '"UI Verifier"', TypeName: '"browser"' },
        },
      ],
    },
    '{corrupt partial trailing line',
  ];
  fs.writeFileSync(
    path.join(rootLogs, 'transcript.jsonl'),
    rootLines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'),
    'utf8',
  );

  fs.writeFileSync(
    path.join(rootSubs, `${subId}.json`),
    JSON.stringify({
      conversationId: subId,
      subagentDescriptor: { typeName: 'browser', role: 'UI Verifier' },
      state: 'SUBAGENT_STATE_ALIVE',
      spawnStepIndex: 3,
    }),
    'utf8',
  );

  fs.writeFileSync(
    path.join(subLogs, 'transcript.jsonl'),
    JSON.stringify({
      step_index: 0,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: '2026-12-21T00:00:07Z',
      model: 'gemini-3.8-flash-high',
      input_tokens: 2000,
      cache_read_tokens: 1000,
      output_tokens: 300,
      tool_calls: [{ name: 'read_file', args: { Path: '"C:\\\\proj\\\\index.html"' } }],
    }) + '\n',
    'utf8',
  );

  fs.writeFileSync(
    path.join(rootMsgs, 'msg-1.json'),
    JSON.stringify({
      id: 'msg-1',
      sender: subId,
      recipient: rootId,
      timestamp: '2026-12-21T00:00:09Z',
      renderDetails: { messageTitle: 'Verification complete' },
      content: 'All checks passed',
    }),
    'utf8',
  );

  fs.writeFileSync(
    path.join(rootTasks, 'task-42.log'),
    'starting build...\nbuild succeeded in 1.2s\n',
    'utf8',
  );

  fs.writeFileSync(
    path.join(rootSwarm, 'plan.json'),
    JSON.stringify({
      goal: { title: 'Ship Agent Lens', line: 'Build and verify.' },
      tasks: { verifier: 'Run checks' },
    }),
    'utf8',
  );

  return { rootId, subId };
}

describe('Agent Lens MCP Server & Parser E2E', () => {
  let tmpBase;
  let tmpData;
  let fixture;
  let client;
  let transport;

  before(async () => {
    tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-lens-e2e-'));
    tmpData = path.join(tmpBase, 'plugin_data');
    fixture = writeFixtureConversation(tmpBase);

    transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry, `--data_dir=${tmpData}`],
      env: {
        ...process.env,
        ANTIGRAVITY_DATA_DIR: tmpBase,
      },
    });
    client = new Client({ name: 'agent-lens-test', version: '1.0.0' }, {});
    await client.connect(transport);
  });

  after(async () => {
    if (client) await client.close();
    fs.rmSync(tmpBase, { recursive: true, force: true });
  });

  it('exposes expected tools with preserved _meta and entrypoints', async () => {
    const res = await client.listTools();
    const byName = new Map(res.tools.map((t) => [t.name, t]));

    const monitor = byName.get('open_agent_monitor');
    assert.ok(monitor, 'open_agent_monitor must exist');
    assert.equal(monitor._meta?.ui?.resourceUri, 'ui://agent-lens/app.html');
    const entrypoints = monitor._meta?.['com.google.antigravity/ui']?.entrypoints;
    assert.ok(Array.isArray(entrypoints));
    assert.ok(entrypoints.some((e) => e.type === 'aux_pane'));
    assert.ok(entrypoints.some((e) => e.type === 'global'));

    assert.ok(byName.get('get_agents_status'), 'get_agents_status must exist');
    for (const appToolName of [
      'app_get_dashboard',
      'app_get_session_detail',
      'app_get_agent_trace',
      'app_get_settings',
      'app_save_settings',
      'app_export_session',
    ]) {
      const tool = byName.get(appToolName);
      assert.ok(tool, `${appToolName} must exist`);
      assert.deepEqual(tool._meta?.ui?.visibility, ['app']);
    }
  });

  it('serves ui://agent-lens/app.html with MCP App MIME type', async () => {
    const res = await client.readResource({ uri: 'ui://agent-lens/app.html' });
    assert.equal(res.contents.length, 1);
    const item = res.contents[0];
    assert.equal(item.mimeType, 'text/html;profile=mcp-app');
    assert.ok(item.text && item.text.includes('<!doctype html>') || item.text.includes('<!DOCTYPE html>'));
    assert.ok(item.text.length < 1024 * 1024);
  });

  it('parses Orchestrator Plan/Execute handoffs, subagents, pbtxt UTF-8, checklist, swarm, tasks & redacts secrets', async () => {
    const res = await client.callTool({ name: 'open_agent_monitor', arguments: {} });
    assert.ok(!res.isError);
    const payload = res.structuredContent;
    assert.ok(payload?.dashboard);
    assert.equal(payload.dashboard.sessions.length, 1, 'subagent must nest under root, not top-level');

    const det = payload.selectedSession;
    assert.ok(det);
    assert.equal(det.summary.id, fixture.rootId);
    assert.equal(det.summary.title, 'Tableau de bord réel');
    assert.equal(det.summary.isOrchestrated, true);
    assert.equal(det.summary.phase, 'executing');
    assert.equal(det.summary.plannerModel?.label, 'Neon XHigh');
    assert.equal(det.summary.executorModel?.label, 'Helium High');
    assert.equal(det.summary.subagentCount, 1);
    assert.equal(det.handoffs.length, 1);
    assert.ok(det.handoffs[0].planPreview.includes('Build server and UI'));
    assert.equal(det.summary.currentFocus, 'Implementing core parser');
    assert.equal(det.checklist.length, 2);
    assert.equal(det.checklist[0].status, 'done');
    assert.equal(det.checklist[1].status, 'in_progress');
    assert.equal(det.rootAgent.children[0].role, 'UI Verifier');
    assert.equal(det.rootAgent.children[0].model?.label, 'Flash High');
    assert.equal(det.messages.length, 1);
    assert.equal(det.messages[0].senderLabel, 'UI Verifier');
    assert.equal(det.backgroundTasks.length, 1);
    assert.equal(det.swarmPlan?.goal?.title, 'Ship Agent Lens');
    assert.ok(Array.isArray(det.alerts));
    assert.ok(Array.isArray(det.toolStats) && det.toolStats.length > 0);
    assert.ok(det.swimlanes && Array.isArray(det.swimlanes.lanes) && det.swimlanes.lanes.length >= 2);

    // Secret redaction check
    const fakeKey = ['sk', '1234567890abcdefghijklmnop'].join('-');
    assert.ok(!JSON.stringify(payload).includes(fakeKey));
    assert.ok(JSON.stringify(payload).includes('[REDACTED]'));
  });

  it('supports app_get_agent_trace filtering and app_save_settings persistence', async () => {
    const traceRes = await client.callTool({
      name: 'app_get_agent_trace',
      arguments: { conversationId: fixture.rootId, filter: 'subagents' },
    });
    assert.ok(!traceRes.isError);
    assert.equal(traceRes.structuredContent.total, 1);
    assert.equal(traceRes.structuredContent.steps[0].agentLabel, 'UI Verifier');

    const saveRes = await client.callTool({
      name: 'app_save_settings',
      arguments: {
        pollIntervalMs: 3000,
        locale: 'fr',
        showThinking: false,
        tokenBudget: 250000,
        errorLoopThreshold: 3,
        stuckToolSeconds: 120,
      },
    });
    assert.ok(!saveRes.isError);
    assert.equal(saveRes.structuredContent.pollIntervalMs, 3000);
    assert.equal(saveRes.structuredContent.locale, 'fr');
    assert.equal(saveRes.structuredContent.showThinking, false);
    assert.equal(saveRes.structuredContent.tokenBudget, 250000);
    assert.equal(saveRes.structuredContent.errorLoopThreshold, 3);
    assert.equal(saveRes.structuredContent.stuckToolSeconds, 120);
  });

  it('exports secret-redacted Markdown and JSON reports to disk via app_export_session', async () => {
    const fakeKey = ['sk', '1234567890abcdefghijklmnop'].join('-');

    const mdRes = await client.callTool({
      name: 'app_export_session',
      arguments: { conversationId: fixture.rootId, format: 'markdown', saveToDisk: true },
    });
    assert.ok(!mdRes.isError);
    const md = mdRes.structuredContent;
    assert.equal(md.format, 'markdown');
    assert.ok(md.content.includes('# Agent Lens Report'));
    assert.ok(md.content.includes('## Plan ↔ Execute Handoffs'));
    assert.ok(!md.content.includes(fakeKey));
    assert.ok(md.savedPath && fs.existsSync(md.savedPath));
    assert.ok(md.fileUri && md.fileUri.startsWith('file://'));

    const jsonRes = await client.callTool({
      name: 'app_export_session',
      arguments: { conversationId: fixture.rootId, format: 'json', saveToDisk: true },
    });
    assert.ok(!jsonRes.isError);
    const j = jsonRes.structuredContent;
    assert.equal(j.format, 'json');
    const parsed = JSON.parse(j.content);
    assert.equal(parsed.summary.id, fixture.rootId);
    assert.ok(parsed.swimlanes?.lanes?.length >= 2);
    assert.ok(!j.content.includes(fakeKey));
    assert.ok(j.savedPath && fs.existsSync(j.savedPath));
  });
});
