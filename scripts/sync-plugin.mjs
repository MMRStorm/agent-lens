import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agent-lens');

const ITEMS_TO_SYNC = [
  'plugin.json',
  'mcp_config.json',
  'hooks.json',
  'README.md',
  'LICENSE',
  'assets',
  'hooks',
  'skills',
  'rules',
  'dist',
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

if (!fs.existsSync(path.join(repoRoot, 'dist', 'server.mjs')) || !fs.existsSync(path.join(repoRoot, 'dist', 'ui.html'))) {
  console.error('[sync-plugin] Missing dist/ artifacts. Run `npm run build` first.');
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });
for (const item of ITEMS_TO_SYNC) {
  const src = path.join(repoRoot, item);
  if (!fs.existsSync(src)) continue;
  const dest = path.join(targetDir, item);
  if (fs.existsSync(dest)) {
    fs.rmSync(dest, { recursive: true, force: true });
  }
  copyRecursive(src, dest);
}

console.log(`[sync-plugin] Installed Agent Lens to ${targetDir}`);
