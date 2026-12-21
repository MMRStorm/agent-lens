#!/usr/bin/env node
/**
 * Agent Lens — Passive Lifecycle Telemetry Hook (zero external dependencies)
 *
 * CRITICAL CONTRACT:
 * - Always writes `{}\n` to stdout and exits 0 (fail-open, never blocks agent loop).
 * - Never writes logs/warnings to stdout (strict protojson decoding on host).
 * - Redacts secrets before persisting any tool argument or error preview.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_TELEMETRY_BYTES = 2 * 1024 * 1024;
const KEEP_TELEMETRY_LINES = 1000;
const STDIN_TIMEOUT_MS = 1500;

const SECRET_TOKEN_PATTERNS = [
  /\b(gho|ghp|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b/g,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

const SENSITIVE_KV_PATTERN =
  /((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret|authorization|cookie|private[_-]?key|csrf[_-]?token)["']?\s*[:=]\s*["']?)([^\s"',;}&]+)/gi;

const SENSITIVE_ARG_KEYS =
  /password|passwd|secret|token|api[_-]?key|access[_-]?key|authorization|cookie|private[_-]?key|credential|csrf/i;

function isSafeId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function redactSecrets(input) {
  if (typeof input !== 'string' || !input) return '';
  let out = input;
  for (const rx of SECRET_TOKEN_PATTERNS) {
    out = out.replace(rx, (m) => (m.toLowerCase().startsWith('bearer ') ? 'Bearer [REDACTED]' : `${m.slice(0, 4)}[REDACTED]`));
  }
  out = out.replace(SENSITIVE_KV_PATTERN, (_full, prefix) => `${prefix}[REDACTED]`);
  return out;
}

function truncate(str, maxLen = 180) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1)}…`;
}

function summarizeArgs(toolName, args) {
  if (!args || typeof args !== 'object') return '';
  const safe = {};
  for (const [k, v] of Object.entries(args)) {
    safe[k] = SENSITIVE_ARG_KEYS.test(k) ? '[REDACTED]' : v;
  }
  const str = (k) => (typeof safe[k] === 'string' && safe[k].trim() ? safe[k].trim() : '');
  let summary = '';
  switch (toolName) {
    case 'run_command':
      summary = str('toolSummary') && str('CommandLine')
        ? `${str('toolSummary')} · ${str('CommandLine')}`
        : str('toolSummary') || str('CommandLine');
      break;
    case 'read_file':
    case 'edit_file':
    case 'write_file': {
      const p = str('Path').replace(/\\/g, '/');
      const parts = p.split('/').filter(Boolean);
      summary = parts.length > 3 ? `…/${parts.slice(-3).join('/')}` : p;
      break;
    }
    case 'update_focus':
      summary = str('focus');
      break;
    case 'update_steps':
      if (Array.isArray(safe.steps)) {
        const done = safe.steps.filter((s) => s && s.status === 'done').length;
        const active = safe.steps.find((s) => s && s.status === 'in_progress');
        summary = `${done}/${safe.steps.length} done${active && active.title ? ` · ${active.title}` : ''}`;
      }
      break;
    case 'invoke_subagent':
      summary = str('Role') ? `${str('Role')}${str('TypeName') ? ` (${str('TypeName')})` : ''}` : str('TypeName');
      break;
    case 'exit_plan_mode': {
      const firstLine = str('plan').split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean);
      summary = firstLine || 'Plan finalized → Execution';
      break;
    }
    case 'enter_plan_mode':
      summary = str('reason') || 'Returning to planning';
      break;
    case 'search_web':
      summary = str('query');
      break;
    default:
      summary = Object.entries(safe)
        .slice(0, 3)
        .map(([k, v]) => `${k}=${truncate(typeof v === 'string' ? v : JSON.stringify(v), 50)}`)
        .join(', ');
  }
  return truncate(redactSecrets(summary), 180);
}

function getDataDir() {
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'agent-lens');
}

function writeAtomicJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, filePath);
}

function appendTelemetryEvent(dataDir, eventObj) {
  const logFile = path.join(dataDir, 'telemetry.jsonl');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.appendFileSync(logFile, `${JSON.stringify(eventObj)}\n`, 'utf8');

  try {
    const stat = fs.statSync(logFile);
    if (stat.size > MAX_TELEMETRY_BYTES) {
      const lines = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
      const trimmed = lines.slice(-KEEP_TELEMETRY_LINES).join('\n') + '\n';
      const tmp = `${logFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, trimmed, 'utf8');
      fs.renameSync(tmp, logFile);
    }
  } catch {
    // Non-fatal trimming failure
  }
}

function readStdin() {
  return new Promise((resolve) => {
    let buf = '';
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(buf), STDIN_TIMEOUT_MS);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buf += chunk;
    });
    process.stdin.on('end', () => {
      clearTimeout(timer);
      finish(buf);
    });
    process.stdin.on('error', () => {
      clearTimeout(timer);
      finish('');
    });
    process.stdin.resume();
  });
}

function processPayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  const convId = payload.conversationId;
  if (!isSafeId(convId)) return;

  const eventName = typeof payload.hookEventName === 'string' ? payload.hookEventName : 'Unknown';
  const nowIso = new Date().toISOString();
  const dataDir = getDataDir();
  const liveFile = path.join(dataDir, 'live', `${convId}.json`);

  let state = {
    conversationId: convId,
    status: 'idle',
    lastEvent: eventName,
    lastEventAt: nowIso,
    inFlightTools: [],
  };

  if (fs.existsSync(liveFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(liveFile, 'utf8'));
      if (existing && typeof existing === 'object') {
        state = {
          ...state,
          ...existing,
          inFlightTools: Array.isArray(existing.inFlightTools) ? existing.inFlightTools : [],
        };
      }
    } catch {
      // Ignore corrupt prior state
    }
  }

  state.lastEvent = eventName;
  state.lastEventAt = nowIso;
  if (typeof payload.modelName === 'string' && payload.modelName.trim()) {
    state.modelName = payload.modelName.trim();
  }
  if (typeof payload.artifactDirectoryPath === 'string') {
    state.artifactDirectoryPath = payload.artifactDirectoryPath;
  }
  if (typeof payload.transcriptPath === 'string') {
    state.transcriptPath = payload.transcriptPath;
  }
  if (typeof payload.cwd === 'string') {
    state.cwd = payload.cwd;
  }

  const telemetry = {
    id: `${convId.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso,
    event: eventName,
    conversationId: convId,
    modelName: state.modelName,
  };

  const toolCall = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : null;
  const toolId = toolCall && typeof toolCall.id === 'string' ? toolCall.id : undefined;
  const toolName = toolCall && typeof toolCall.name === 'string' ? toolCall.name : undefined;
  const argsSummary = toolName ? summarizeArgs(toolName, toolCall.args) : '';

  switch (eventName) {
    case 'SessionStart':
      state.status = 'thinking';
      state.inFlightTools = [];
      delete state.lastError;
      delete state.terminationReason;
      break;
    case 'PreInvocation':
      state.status = state.inFlightTools.length > 0 ? 'running_tool' : 'thinking';
      if (typeof payload.invocationNum === 'number') {
        state.invocationNum = payload.invocationNum;
      }
      break;
    case 'PreToolUse':
      if (toolName) {
        const entry = {
          id: toolId || `${toolName}-${Date.now()}`,
          name: toolName,
          argsSummary,
          startedAt: nowIso,
          stepIdx: typeof payload.stepIdx === 'number' ? payload.stepIdx : undefined,
        };
        state.inFlightTools = state.inFlightTools.filter((t) => t && t.id !== entry.id);
        state.inFlightTools.push(entry);
        // Keep bounded
        if (state.inFlightTools.length > 32) {
          state.inFlightTools = state.inFlightTools.slice(-32);
        }
        state.status = 'running_tool';
        telemetry.toolName = toolName;
        telemetry.argsSummary = argsSummary;
      }
      break;
    case 'PostToolUse':
      if (toolName) {
        const matchIdx = toolId
          ? state.inFlightTools.findIndex((t) => t && t.id === toolId)
          : state.inFlightTools.findIndex((t) => t && t.name === toolName);
        let durationMs;
        if (matchIdx >= 0) {
          const started = state.inFlightTools[matchIdx];
          if (started && started.startedAt) {
            const diff = Date.now() - Date.parse(started.startedAt);
            if (Number.isFinite(diff) && diff >= 0) durationMs = diff;
          }
          state.inFlightTools.splice(matchIdx, 1);
        }
        const safeErr = typeof payload.error === 'string' && payload.error.trim()
          ? truncate(redactSecrets(payload.error), 200)
          : undefined;
        state.lastCompletedTool = {
          id: toolId || `${toolName}-${Date.now()}`,
          name: toolName,
          argsSummary,
          completedAt: nowIso,
          durationMs,
          error: safeErr,
        };
        if (safeErr) {
          state.lastError = safeErr;
        }
        state.status = state.inFlightTools.length > 0 ? 'running_tool' : 'thinking';
        telemetry.toolName = toolName;
        telemetry.argsSummary = argsSummary;
        if (durationMs !== undefined) telemetry.durationMs = durationMs;
        if (safeErr) telemetry.error = safeErr;
      }
      break;
    case 'PostInvocation':
      state.status = state.inFlightTools.length > 0 ? 'running_tool' : 'thinking';
      break;
    case 'Stop': {
      state.inFlightTools = [];
      const reason = typeof payload.terminationReason === 'string' ? payload.terminationReason : '';
      state.terminationReason = reason || undefined;
      state.fullyIdle = typeof payload.fullyIdle === 'boolean' ? payload.fullyIdle : true;
      if (typeof payload.error === 'string' && payload.error.trim()) {
        state.lastError = truncate(redactSecrets(payload.error), 200);
        telemetry.error = state.lastError;
      }
      if (reason === 'ERROR') {
        state.status = 'error';
      } else if (reason === 'USER_CANCELED') {
        state.status = 'cancelled';
      } else if (state.fullyIdle === false) {
        state.status = 'waiting';
      } else {
        state.status = 'idle';
      }
      if (reason) telemetry.terminationReason = reason;
      break;
    }
    default:
      break;
  }

  writeAtomicJson(liveFile, state);
  appendTelemetryEvent(dataDir, telemetry);
}

async function main() {
  try {
    const raw = await readStdin();
    if (raw && raw.trim()) {
      const payload = JSON.parse(raw);
      processPayload(payload);
    }
  } catch {
    // Always fail open so hooks never disrupt the agent loop.
  } finally {
    process.stdout.write('{}\n', () => {
      process.exit(0);
    });
  }
}

main();
