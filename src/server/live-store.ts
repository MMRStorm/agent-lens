import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_UI_SETTINGS,
  type LiveConvState,
  type LiveHookEvent,
  type UiSettings,
} from '../shared/types.js';
import { isSafeId } from '../shared/sanitize.js';

const FRESH_HOOK_ACTIVE_MS = 10 * 60 * 1000;
const STALE_LIVE_FILE_MS = 24 * 60 * 60 * 1000;

function writeAtomicJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

export class LiveStore {
  private readonly dataDir: string;
  private readonly liveDir: string;
  private readonly telemetryFile: string;
  private readonly settingsFile: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.liveDir = path.join(dataDir, 'live');
    this.telemetryFile = path.join(dataDir, 'telemetry.jsonl');
    this.settingsFile = path.join(dataDir, 'ui-settings.json');
  }

  getAllLiveStates(): Map<string, LiveConvState> {
    const map = new Map<string, LiveConvState>();
    if (!fs.existsSync(this.liveDir)) return map;

    const now = Date.now();
    let files: string[] = [];
    try {
      files = fs.readdirSync(this.liveDir);
    } catch {
      return map;
    }

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const convId = file.slice(0, -5);
      if (!isSafeId(convId)) continue;
      const fullPath = path.join(this.liveDir, file);
      try {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs > STALE_LIVE_FILE_MS) continue;
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as LiveConvState;
        if (parsed && typeof parsed === 'object' && parsed.conversationId === convId) {
          parsed.inFlightTools = Array.isArray(parsed.inFlightTools)
            ? parsed.inFlightTools.filter((t) => {
                if (!t || typeof t.startedAt !== 'string') return false;
                const age = now - Date.parse(t.startedAt);
                return Number.isFinite(age) && age < FRESH_HOOK_ACTIVE_MS;
              })
            : [];
          map.set(convId, parsed);
        }
      } catch {
        // Ignore transient write/parse errors
      }
    }

    return map;
  }

  getRecentHookEvents(limit = 60): LiveHookEvent[] {
    if (!fs.existsSync(this.telemetryFile)) return [];
    try {
      const stat = fs.statSync(this.telemetryFile);
      const readSize = Math.min(stat.size, 256 * 1024);
      const fd = fs.openSync(this.telemetryFile, 'r');
      const buf = Buffer.alloc(readSize);
      fs.readSync(fd, buf, 0, readSize, Math.max(0, stat.size - readSize));
      fs.closeSync(fd);

      const text = buf.toString('utf8');
      const lines = text.split('\n').filter(Boolean);
      const events: LiveHookEvent[] = [];
      for (let i = lines.length - 1; i >= 0 && events.length < limit; i--) {
        const line = lines[i]!;
        try {
          const ev = JSON.parse(line) as LiveHookEvent;
          if (ev && ev.timestamp && ev.event && ev.conversationId) {
            events.push(ev);
          }
        } catch {
          // Skip truncated leading line or malformed entry
        }
      }
      return events;
    } catch {
      return [];
    }
  }

  getHooksStatus(): { active: boolean; lastEventAt?: string } {
    const recent = this.getRecentHookEvents(1);
    const latest = recent[0];
    if (!latest) return { active: false };
    const age = Date.now() - Date.parse(latest.timestamp);
    return {
      active: Number.isFinite(age) && age < FRESH_HOOK_ACTIVE_MS,
      lastEventAt: latest.timestamp,
    };
  }

  getExportsDir(): string {
    return path.join(this.dataDir, 'exports');
  }

  getToolDurationStats(
    conversationId?: string,
  ): Map<string, { totalMs: number; count: number; maxMs: number }> {
    const stats = new Map<string, { totalMs: number; count: number; maxMs: number }>();
    const events = this.getRecentHookEvents(300);
    for (const ev of events) {
      if (ev.event !== 'PostToolUse' || !ev.toolName || typeof ev.durationMs !== 'number') {
        continue;
      }
      if (conversationId && ev.conversationId !== conversationId) continue;
      if (!Number.isFinite(ev.durationMs) || ev.durationMs < 0) continue;
      const cur = stats.get(ev.toolName) ?? { totalMs: 0, count: 0, maxMs: 0 };
      cur.totalMs += ev.durationMs;
      cur.count += 1;
      cur.maxMs = Math.max(cur.maxMs, ev.durationMs);
      stats.set(ev.toolName, cur);
    }
    return stats;
  }

  getSettings(): UiSettings {
    if (!fs.existsSync(this.settingsFile)) {
      return { ...DEFAULT_UI_SETTINGS };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8')) as Partial<UiSettings>;
      return {
        pollIntervalMs:
          typeof raw.pollIntervalMs === 'number' &&
          (raw.pollIntervalMs === 0 || (raw.pollIntervalMs >= 1000 && raw.pollIntervalMs <= 60000))
            ? raw.pollIntervalMs
            : DEFAULT_UI_SETTINGS.pollIntervalMs,
        autoFollowActive:
          typeof raw.autoFollowActive === 'boolean'
            ? raw.autoFollowActive
            : DEFAULT_UI_SETTINGS.autoFollowActive,
        showThinking:
          typeof raw.showThinking === 'boolean'
            ? raw.showThinking
            : DEFAULT_UI_SETTINGS.showThinking,
        locale:
          raw.locale === 'fr' || raw.locale === 'en' || raw.locale === 'auto'
            ? raw.locale
            : DEFAULT_UI_SETTINGS.locale,
        tokenBudget:
          typeof raw.tokenBudget === 'number' &&
          (raw.tokenBudget === 0 || (raw.tokenBudget >= 50_000 && raw.tokenBudget <= 50_000_000))
            ? raw.tokenBudget
            : DEFAULT_UI_SETTINGS.tokenBudget,
        errorLoopThreshold:
          typeof raw.errorLoopThreshold === 'number' &&
          raw.errorLoopThreshold >= 2 &&
          raw.errorLoopThreshold <= 20
            ? Math.round(raw.errorLoopThreshold)
            : DEFAULT_UI_SETTINGS.errorLoopThreshold,
        stuckToolSeconds:
          typeof raw.stuckToolSeconds === 'number' &&
          raw.stuckToolSeconds >= 15 &&
          raw.stuckToolSeconds <= 3600
            ? Math.round(raw.stuckToolSeconds)
            : DEFAULT_UI_SETTINGS.stuckToolSeconds,
      };
    } catch {
      return { ...DEFAULT_UI_SETTINGS };
    }
  }

  saveSettings(patch: Partial<UiSettings>): UiSettings {
    const current = this.getSettings();
    const next: UiSettings = {
      pollIntervalMs:
        typeof patch.pollIntervalMs === 'number' &&
        (patch.pollIntervalMs === 0 ||
          (patch.pollIntervalMs >= 1000 && patch.pollIntervalMs <= 60000))
          ? patch.pollIntervalMs
          : current.pollIntervalMs,
      autoFollowActive:
        typeof patch.autoFollowActive === 'boolean'
          ? patch.autoFollowActive
          : current.autoFollowActive,
      showThinking:
        typeof patch.showThinking === 'boolean' ? patch.showThinking : current.showThinking,
      locale:
        patch.locale === 'fr' || patch.locale === 'en' || patch.locale === 'auto'
          ? patch.locale
          : current.locale,
      tokenBudget:
        typeof patch.tokenBudget === 'number' &&
        (patch.tokenBudget === 0 || (patch.tokenBudget >= 50_000 && patch.tokenBudget <= 50_000_000))
          ? patch.tokenBudget
          : current.tokenBudget,
      errorLoopThreshold:
        typeof patch.errorLoopThreshold === 'number' &&
        patch.errorLoopThreshold >= 2 &&
        patch.errorLoopThreshold <= 20
          ? Math.round(patch.errorLoopThreshold)
          : current.errorLoopThreshold,
      stuckToolSeconds:
        typeof patch.stuckToolSeconds === 'number' &&
        patch.stuckToolSeconds >= 15 &&
        patch.stuckToolSeconds <= 3600
          ? Math.round(patch.stuckToolSeconds)
          : current.stuckToolSeconds,
    };
    writeAtomicJson(this.settingsFile, next);
    return next;
  }
}
