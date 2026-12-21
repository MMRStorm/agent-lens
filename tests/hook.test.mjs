import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const hookScript = path.join(repoRoot, 'hooks', 'telemetry-hook.mjs');

function runHook(payload, dataDir) {
  const stdout = execFileSync(process.execPath, [hookScript], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    env: { ...process.env, PLUGIN_DATA: dataDir },
    encoding: 'utf8',
    timeout: 5000,
  });
  return stdout;
}

describe('telemetry-hook.mjs', () => {
  let tmpDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-lens-hook-'));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('always outputs exact {} on malformed stdin and exits 0', () => {
    const out = runHook('{not valid json', tmpDir);
    assert.equal(out.trim(), '{}');
  });

  it('tracks PreToolUse -> PostToolUse with secret redaction and parallel tools', () => {
    const convId = '11111111-2222-3333-4444-555555555555';
    const fakeGhToken = ['ghp', 'abcdefghijklmnopqrstuvwxyz1234'].join('_');

    const out1 = runHook({
      hookEventName: 'PreToolUse',
      conversationId: convId,
      modelName: 'gemini-4-neon-high',
      stepIdx: 12,
      toolCall: {
        id: 'tc-1',
        name: 'run_command',
        args: {
          toolSummary: 'Deploy API',
          CommandLine: `curl -H "Authorization: Bearer supersecretvalue12345" --token ${fakeGhToken}`,
          api_key: 'should_be_redacted',
        },
      },
    }, tmpDir);
    assert.equal(out1.trim(), '{}');

    const out2 = runHook({
      hookEventName: 'PreToolUse',
      conversationId: convId,
      stepIdx: 13,
      toolCall: {
        id: 'tc-2',
        name: 'read_file',
        args: { Path: '/workspace/src/app.ts' },
      },
    }, tmpDir);
    assert.equal(out2.trim(), '{}');

    const livePath = path.join(tmpDir, 'live', `${convId}.json`);
    const stateMid = JSON.parse(fs.readFileSync(livePath, 'utf8'));
    assert.equal(stateMid.status, 'running_tool');
    assert.equal(stateMid.inFlightTools.length, 2);
    assert.ok(!JSON.stringify(stateMid).includes('supersecretvalue12345'));
    assert.ok(!JSON.stringify(stateMid).includes(fakeGhToken));
    assert.ok(!JSON.stringify(stateMid).includes('should_be_redacted'));
    assert.ok(JSON.stringify(stateMid).includes('[REDACTED]'));

    const out3 = runHook({
      hookEventName: 'PostToolUse',
      conversationId: convId,
      toolCall: { id: 'tc-1', name: 'run_command', args: {} },
    }, tmpDir);
    assert.equal(out3.trim(), '{}');

    const stateAfterOne = JSON.parse(fs.readFileSync(livePath, 'utf8'));
    assert.equal(stateAfterOne.status, 'running_tool');
    assert.equal(stateAfterOne.inFlightTools.length, 1);
    assert.equal(stateAfterOne.inFlightTools[0].id, 'tc-2');
    assert.equal(stateAfterOne.lastCompletedTool.name, 'run_command');
    assert.equal(typeof stateAfterOne.lastCompletedTool.durationMs, 'number');

    const out4 = runHook({
      hookEventName: 'Stop',
      conversationId: convId,
      terminationReason: 'NO_TOOL_CALL',
      fullyIdle: true,
    }, tmpDir);
    assert.equal(out4.trim(), '{}');

    const stateFinal = JSON.parse(fs.readFileSync(livePath, 'utf8'));
    assert.equal(stateFinal.status, 'idle');
    assert.equal(stateFinal.inFlightTools.length, 0);

    const logLines = fs.readFileSync(path.join(tmpDir, 'telemetry.jsonl'), 'utf8').trim().split('\n');
    assert.equal(logLines.length, 4);
  });

  it('rejects path traversal conversation IDs cleanly', () => {
    const out = runHook({
      hookEventName: 'PreToolUse',
      conversationId: '../../evil',
      toolCall: { id: 'x', name: 'read_file', args: {} },
    }, tmpDir);
    assert.equal(out.trim(), '{}');
    assert.ok(!fs.existsSync(path.join(tmpDir, 'evil.json')));
  });
});
