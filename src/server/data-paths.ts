import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSafeId } from '../shared/sanitize.js';

export interface AntigravityRoot {
  label: string;
  baseDir: string;
  brainDir: string;
  annotationsDir: string;
}

export function getPluginDataDir(): string {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data_dir=')) {
      const val = arg.slice('--data_dir='.length).trim();
      if (val) return path.resolve(val);
    }
  }
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return path.resolve(process.env.PLUGIN_DATA.trim());
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'agent-lens');
}

export function discoverAntigravityRoots(): AntigravityRoot[] {
  const roots: AntigravityRoot[] = [];
  const seen = new Set<string>();

  const candidates: Array<{ label: string; baseDir: string }> = [];
  if (process.env.ANTIGRAVITY_DATA_DIR && process.env.ANTIGRAVITY_DATA_DIR.trim()) {
    candidates.push({
      label: 'custom',
      baseDir: path.resolve(process.env.ANTIGRAVITY_DATA_DIR.trim()),
    });
  } else {
    const geminiDir = path.join(os.homedir(), '.gemini');
    candidates.push(
      { label: 'antigravity', baseDir: path.join(geminiDir, 'antigravity') },
      { label: 'antigravity-ide', baseDir: path.join(geminiDir, 'antigravity-ide') },
      { label: 'antigravity-cli', baseDir: path.join(geminiDir, 'antigravity-cli') },
    );
  }

  for (const cand of candidates) {
    const key = path.normalize(cand.baseDir).toLowerCase();
    if (seen.has(key)) continue;
    const brainDir = path.join(cand.baseDir, 'brain');
    if (fs.existsSync(brainDir)) {
      seen.add(key);
      roots.push({
        label: cand.label,
        baseDir: cand.baseDir,
        brainDir,
        annotationsDir: path.join(cand.baseDir, 'annotations'),
      });
    }
  }

  return roots;
}

export function resolveConversationDir(
  roots: AntigravityRoot[],
  conversationId: string,
): { root: AntigravityRoot; convDir: string } | null {
  if (!isSafeId(conversationId)) return null;
  for (const root of roots) {
    const convDir = path.join(root.brainDir, conversationId);
    const resolved = path.resolve(convDir);
    const parentResolved = path.resolve(root.brainDir);
    if (!resolved.startsWith(parentResolved + path.sep)) continue;
    if (fs.existsSync(resolved)) {
      try {
        if (fs.statSync(resolved).isDirectory()) {
          return { root, convDir: resolved };
        }
      } catch {
        continue;
      }
    }
  }
  return null;
}

export function getAnnotationFile(root: AntigravityRoot, conversationId: string): string | null {
  if (!isSafeId(conversationId)) return null;
  const candidate = path.join(root.annotationsDir, `${conversationId}.pbtxt`);
  return fs.existsSync(candidate) ? candidate : null;
}
