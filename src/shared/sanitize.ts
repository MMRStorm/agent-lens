import type { FormattedModel, ModelTier } from './types.js';

const SECRET_TOKEN_PATTERNS: RegExp[] = [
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

export function isSafeId(id: string): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function redactSecrets(input: string): string {
  if (!input) return '';
  let out = input;
  for (const rx of SECRET_TOKEN_PATTERNS) {
    out = out.replace(rx, (match) => {
      if (match.toLowerCase().startsWith('bearer ')) {
        return 'Bearer [REDACTED]';
      }
      return `${match.slice(0, 4)}[REDACTED]`;
    });
  }
  out = out.replace(SENSITIVE_KV_PATTERN, (_full, prefix: string) => `${prefix}[REDACTED]`);
  return out;
}

export function truncateText(text: string, maxLen = 240): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1))}…`;
}

/**
 * Antigravity transcript.jsonl sometimes stores tool argument values as
 * JSON-encoded strings (e.g. `"\"C:\\\\path\""` or `"{\"key\":\"val\"}"`).
 * Safely unwrap up to 2 levels.
 */
export function unwrapJsonValue(value: unknown): unknown {
  let current = value;
  for (let i = 0; i < 2; i++) {
    if (typeof current !== 'string') break;
    const trimmed = current.trim();
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        current = JSON.parse(trimmed);
      } catch {
        break;
      }
    } else {
      break;
    }
  }
  return current;
}

export function normalizeArgsObject(rawArgs: unknown): Record<string, unknown> {
  const unwrapped = unwrapJsonValue(rawArgs);
  if (unwrapped && typeof unwrapped === 'object' && !Array.isArray(unwrapped)) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(unwrapped as Record<string, unknown>)) {
      if (SENSITIVE_ARG_KEYS.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = unwrapJsonValue(val);
      }
    }
    return out;
  }
  return {};
}

function shortPath(p: string): string {
  const normalized = p.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 3) return normalized;
  return `…/${parts.slice(-3).join('/')}`;
}

export function summarizeToolArgs(toolName: string, rawArgs: unknown, maxLen = 180): string {
  const args = normalizeArgsObject(rawArgs);
  const str = (key: string): string | undefined => {
    const v = args[key];
    return typeof v === 'string' && v.trim() ? v.trim() : undefined;
  };

  let rawSummary = '';

  switch (toolName) {
    case 'run_command':
      rawSummary = str('toolSummary') || str('CommandLine') || '';
      if (str('toolSummary') && str('CommandLine')) {
        rawSummary = `${str('toolSummary')} · ${str('CommandLine')}`;
      }
      break;
    case 'read_file':
    case 'edit_file':
    case 'write_file': {
      const p = str('Path');
      if (p) rawSummary = shortPath(p);
      const start = args['StartLine'];
      const end = args['EndLine'];
      if (typeof start === 'number' && typeof end === 'number') {
        rawSummary += ` (L${start}-${end})`;
      }
      break;
    }
    case 'update_focus':
      rawSummary = str('focus') || '';
      break;
    case 'update_steps': {
      const steps = args['steps'];
      if (Array.isArray(steps)) {
        const done = steps.filter((s) => s && typeof s === 'object' && (s as Record<string, unknown>)['status'] === 'done').length;
        const active = steps.find((s) => s && typeof s === 'object' && (s as Record<string, unknown>)['status'] === 'in_progress') as Record<string, unknown> | undefined;
        rawSummary = `${done}/${steps.length} done${active && typeof active['title'] === 'string' ? ` · ${active['title']}` : ''}`;
      }
      break;
    }
    case 'invoke_subagent': {
      const role = str('Role') || str('TypeName') || 'subagent';
      const typeName = str('TypeName');
      rawSummary = typeName && role !== typeName ? `${role} (${typeName})` : role;
      break;
    }
    case 'send_message': {
      const rec = str('Recipient');
      const msg = str('Message');
      rawSummary = `${rec ? `→ ${rec.slice(0, 8)}` : 'message'}${msg ? `: ${msg}` : ''}`;
      break;
    }
    case 'exit_plan_mode': {
      const plan = str('plan') || '';
      const firstLine = plan
        .split('\n')
        .map((l) => l.replace(/^#+\s*/, '').trim())
        .find(Boolean);
      rawSummary = firstLine || 'Plan finalized → Execution';
      break;
    }
    case 'enter_plan_mode':
      rawSummary = str('reason') || 'Returning to planning';
      break;
    case 'search_web':
      rawSummary = str('query') || '';
      break;
    case 'call_mcp_tool': {
      const srv = str('ServerName') || '';
      const tn = str('ToolName') || '';
      rawSummary = [srv, tn].filter(Boolean).join('.');
      break;
    }
    default: {
      const entries = Object.entries(args).slice(0, 3);
      rawSummary = entries
        .map(([k, v]) => {
          const valStr = typeof v === 'string' ? v : JSON.stringify(v);
          return `${k}=${truncateText(String(valStr ?? ''), 60)}`;
        })
        .join(', ');
      break;
    }
  }

  return truncateText(redactSecrets(rawSummary), maxLen);
}

const EFFORT_MAP: Record<string, string> = {
  xhigh: 'XHigh',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export function formatModelName(raw?: string): FormattedModel | undefined {
  if (!raw || !raw.trim()) return undefined;
  const id = raw.trim();
  const lower = id.toLowerCase();

  let tier: ModelTier = 'other';
  if (lower.includes('neon') || lower.includes('opus') || lower.includes('carbon') || lower.includes('pro')) {
    tier = 'planner';
  } else if (lower.includes('helium') || lower.includes('hydrogen')) {
    tier = 'executor';
  } else if (lower.includes('flash')) {
    tier = 'flash';
  }

  let label = id;
  const m = lower.match(/^gemini-(?:(\d+(?:\.\d+)?)-)?(neon|helium|hydrogen|carbon|flash(?:[-_]?lite)?)(?:-(tiered))?(?:-(xhigh|high|medium|low))?$/);
  if (m) {
    const family = m[2] === 'flash_lite' || m[2] === 'flash-lite'
      ? 'Flash Lite'
      : (m[2] ?? '').charAt(0).toUpperCase() + (m[2] ?? '').slice(1);
    const effort = m[4] ? ` ${EFFORT_MAP[m[4]] ?? m[4]}` : '';
    label = `${family}${effort}`;
  } else {
    const claude = lower.match(/^claude-(opus|sonnet|haiku)-(\d+)-(\d+)(?:-(xhigh|high|medium|low))?$/);
    if (claude) {
      const fam = (claude[1] ?? '').charAt(0).toUpperCase() + (claude[1] ?? '').slice(1);
      const effort = claude[4] ? ` ${EFFORT_MAP[claude[4]] ?? claude[4]}` : '';
      label = `${fam} ${claude[2]}.${claude[3]}${effort}`;
    } else if (lower.includes('orchestrator')) {
      label = id;
    }
  }

  return { raw: id, label, tier };
}

/**
 * Decodes protobuf text-format escaped UTF-8 strings (e.g. `C\303\251dric` or `\u00e9`).
 */
export function decodePbtxtString(escaped: string): string {
  const bytes: number[] = [];
  let i = 0;
  while (i < escaped.length) {
    const ch = escaped[i]!;
    if (ch === '\\' && i + 1 < escaped.length) {
      const next = escaped[i + 1]!;
      if (/[0-7]/.test(next)) {
        const oct = escaped.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next;
        bytes.push(parseInt(oct, 8));
        i += 1 + oct.length;
        continue;
      }
      if (next === 'n') { bytes.push(10); i += 2; continue; }
      if (next === 'r') { bytes.push(13); i += 2; continue; }
      if (next === 't') { bytes.push(9); i += 2; continue; }
      if (next === '\\' || next === '"' || next === "'") {
        bytes.push(next.charCodeAt(0));
        i += 2;
        continue;
      }
      if (next === 'u' && i + 5 < escaped.length) {
        const hex = escaped.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          const decoded = String.fromCharCode(parseInt(hex, 16));
          for (const b of Buffer.from(decoded, 'utf8')) bytes.push(b);
          i += 6;
          continue;
        }
      }
    }
    for (const b of Buffer.from(ch, 'utf8')) bytes.push(b);
    i += 1;
  }
  return Buffer.from(bytes).toString('utf8');
}
