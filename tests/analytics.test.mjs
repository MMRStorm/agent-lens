import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { build as esbuild } from 'esbuild';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

async function loadAnalyticsModule() {
  const outFile = path.join(os.tmpdir(), `agent-lens-analytics-test-${Date.now()}.mjs`);
  await esbuild({
    entryPoints: [path.join(repoRoot, 'src/server/analytics.ts')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const mod = await import(`file://${outFile.replace(/\\/g, '/')}`);
  fs.unlinkSync(outFile);
  return mod;
}

describe('analytics (alerts, swimlanes, tool hotspots)', async () => {
  const { buildSessionAlerts, buildSwimlanes, buildToolStats } = await loadAnalyticsModule();

  const baseSettings = {
    pollIntervalMs: 2000,
    autoFollowActive: true,
    showThinking: true,
    locale: 'en',
    tokenBudget: 100_000,
    errorLoopThreshold: 2,
    stuckToolSeconds: 60,
  };

  const makeRootAgent = (inFlightTools = []) => ({
    id: 'root-1',
    isRoot: true,
    title: 'Test Session',
    role: 'Orchestrator',
    typeName: 'root',
    status: inFlightTools.length ? 'running_tool' : 'idle',
    phase: 'executing',
    inFlightTools,
    stepCount: 5,
    toolCallCount: 4,
    errorCount: 2,
    tokens: { input: 60_000, cacheRead: 25_000, output: 5_000, cacheHitPct: 29.4 },
    lastActivityAt: '2026-12-21T01:00:10Z',
    source: 'both',
    children: [
      {
        id: 'sub-1',
        parentId: 'root-1',
        isRoot: false,
        title: 'Worker',
        role: 'Browser Tester',
        typeName: 'browser',
        status: 'idle',
        phase: 'single',
        inFlightTools: [],
        stepCount: 2,
        toolCallCount: 2,
        errorCount: 0,
        tokens: { input: 10_000, cacheRead: 5_000, output: 1_000, cacheHitPct: 33.3 },
        lastActivityAt: '2026-12-21T01:00:08Z',
        source: 'transcript',
        children: [],
      },
    ],
  });

  it('detects error loops, token budget exceeded, stuck tool, handoff churn, and low cache hit', () => {
    const now = Date.parse('2026-12-21T01:02:00Z');
    const root = makeRootAgent([
      {
        id: 'tc-stuck',
        name: 'run_command',
        argsSummary: 'npm test',
        startedAt: '2026-12-21T01:00:00Z',
      },
    ]);
    const timeline = [
      {
        id: 's1',
        conversationId: 'root-1',
        agentLabel: 'Orchestrator',
        agentRole: 'Orchestrator',
        isSubagent: false,
        stepIndex: 1,
        timestamp: '2026-12-21T01:00:01Z',
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        phase: 'executing',
        toolCalls: [{ name: 'run_command', argsSummary: 'build' }],
        isError: true,
      },
      {
        id: 's2',
        conversationId: 'root-1',
        agentLabel: 'Orchestrator',
        agentRole: 'Orchestrator',
        isSubagent: false,
        stepIndex: 2,
        timestamp: '2026-12-21T01:00:05Z',
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        phase: 'executing',
        toolCalls: [{ name: 'run_command', argsSummary: 'build again' }],
        isError: true,
      },
    ];

    const alerts = buildSessionAlerts(
      root,
      {
        id: 'root-1',
        totalTokens: 500_000,
        billableTokens: 105_000,
        cacheHitPct: 20,
        handoffCount: 6,
        lastActivityAt: '2026-12-21T01:02:00Z',
      },
      timeline,
      baseSettings,
      now,
    );

    const kinds = new Set(alerts.map((a) => a.kind));
    assert.ok(kinds.has('error_loop'), 'must detect error loop');
    assert.ok(kinds.has('token_budget'), 'must detect token budget exceeded');
    assert.ok(kinds.has('stuck_tool'), 'must detect stuck tool');
    assert.ok(kinds.has('handoff_churn'), 'must detect handoff churn');
    assert.ok(kinds.has('low_cache_hit'), 'must detect low cache hit');
    assert.equal(alerts[0].severity, 'critical', 'critical alerts must be sorted first');

    // High cached tokens with low billable tokens must NOT trigger budget alert
    const cachedOnly = buildSessionAlerts(
      root,
      {
        id: 'root-1',
        totalTokens: 7_000_000,
        billableTokens: 40_000,
        cacheHitPct: 95,
        handoffCount: 1,
        lastActivityAt: '2026-12-21T01:02:00Z',
      },
      [],
      baseSettings,
      now,
    );
    assert.ok(!cachedOnly.some((a) => a.kind === 'token_budget'));

    // Budget = 0 (default off) must never trigger token_budget
    const disabledBudget = buildSessionAlerts(
      root,
      {
        id: 'root-1',
        totalTokens: 7_000_000,
        billableTokens: 2_000_000,
        cacheHitPct: 70,
        handoffCount: 1,
        lastActivityAt: '2026-12-21T01:02:00Z',
      },
      [],
      { ...baseSettings, tokenBudget: 0 },
      now,
    );
    assert.ok(!disabledBudget.some((a) => a.kind === 'token_budget'));
  });

  it('builds parallel swimlanes with handoff markers and peak concurrency', () => {
    const root = makeRootAgent();
    const timeline = [
      {
        id: 'p1',
        conversationId: 'root-1',
        agentLabel: 'Orchestrator',
        agentRole: 'Orchestrator',
        isSubagent: false,
        stepIndex: 1,
        timestamp: '2026-12-21T01:00:00Z',
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        phase: 'planning',
        toolCalls: [{ name: 'exit_plan_mode', argsSummary: 'Plan' }],
        isError: false,
      },
      {
        id: 'e1',
        conversationId: 'root-1',
        agentLabel: 'Orchestrator',
        agentRole: 'Orchestrator',
        isSubagent: false,
        stepIndex: 2,
        timestamp: '2026-12-21T01:00:05Z',
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        phase: 'executing',
        toolCalls: [{ name: 'write_file', argsSummary: 'a.ts' }],
        isError: false,
      },
      {
        id: 'sub1',
        conversationId: 'sub-1',
        agentLabel: 'Browser Tester',
        agentRole: 'Browser Tester',
        isSubagent: true,
        stepIndex: 0,
        timestamp: '2026-12-21T01:00:05Z',
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        phase: 'single',
        toolCalls: [{ name: 'read_file', argsSummary: 'b.ts' }],
        isError: false,
      },
    ];
    const handoffs = [
      {
        id: 'h1',
        stepIndex: 1,
        timestamp: '2026-12-21T01:00:02Z',
        fromPhase: 'planning',
        toPhase: 'executing',
        trigger: 'exit_plan_mode',
      },
    ];

    const data = buildSwimlanes(root, timeline, handoffs, [], true, Date.parse('2026-12-21T01:00:10Z'));
    assert.equal(data.lanes.length, 3); // Planner, Executor, Browser Tester
    assert.equal(data.handoffMarkers.length, 1);
    assert.ok(data.peakConcurrency >= 2, `expected concurrency >= 2, got ${data.peakConcurrency}`);
    assert.ok(data.plannerActiveMs > 0);
    assert.ok(data.executorActiveMs > 0);
    assert.ok(data.subagentActiveMs > 0);
  });

  it('aggregates tool hotspots with hook average durations', () => {
    const timeline = [
      {
        id: 't1',
        conversationId: 'root-1',
        agentLabel: 'Orchestrator',
        agentRole: 'Orchestrator',
        isSubagent: false,
        stepIndex: 1,
        timestamp: '2026-12-21T01:00:00Z',
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        phase: 'executing',
        toolCalls: [
          { name: 'read_file', argsSummary: 'a' },
          { name: 'read_file', argsSummary: 'b' },
          { name: 'run_command', argsSummary: 'test' },
        ],
        isError: true,
      },
    ];
    const durs = new Map([['run_command', { totalMs: 420, count: 2, maxMs: 300 }]]);
    const stats = buildToolStats(timeline, durs);
    assert.equal(stats[0].name, 'read_file');
    assert.equal(stats[0].count, 2);
    assert.equal(stats[0].errorCount, 2);
    const runStat = stats.find((s) => s.name === 'run_command');
    assert.equal(runStat.avgDurationMs, 210);
    assert.equal(runStat.maxDurationMs, 300);
  });
});
