import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const serverOnly = process.argv.includes('--server-only');

fs.mkdirSync(distDir, { recursive: true });

if (!serverOnly) {
  console.log('[build] Building single-file MCP App UI via Vite...');
  execSync('npx vite build', { cwd: rootDir, stdio: 'inherit' });

  // vite-plugin-singlefile outputs index.html inside distDir -> rename cleanly to ui.html
  const builtIndex = path.join(distDir, 'index.html');
  const targetUi = path.join(distDir, 'ui.html');
  if (fs.existsSync(builtIndex)) {
    fs.copyFileSync(builtIndex, targetUi);
    fs.unlinkSync(builtIndex);
  }

  // Assert CSP & size invariants
  if (!fs.existsSync(targetUi)) {
    throw new Error('Build failed: dist/ui.html was not generated');
  }
  const html = fs.readFileSync(targetUi, 'utf8');
  const sizeBytes = Buffer.byteLength(html, 'utf8');
  console.log(`[build] dist/ui.html size: ${(sizeBytes / 1024).toFixed(1)} KB`);
  if (sizeBytes > 1024 * 1024) {
    throw new Error(`dist/ui.html exceeds 1 MiB safety budget (${sizeBytes} bytes)`);
  }
  if (/<script[^>]+src=["']https?:\/\//i.test(html) || /<link[^>]+href=["']https?:\/\//i.test(html)) {
    throw new Error('dist/ui.html contains forbidden external http(s) script/link references');
  }
}

console.log('[build] Bundling zero-runtime-dependency MCP server via esbuild...');
await esbuild({
  entryPoints: [path.join(rootDir, 'src/server/index.ts')],
  outfile: path.join(distDir, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  minify: false,
  sourcemap: false,
  banner: {
    js: [
      '#!/usr/bin/env node',
      'import { createRequire as __agentLensCreateRequire } from "node:module";',
      'const require = __agentLensCreateRequire(import.meta.url);',
    ].join('\n'),
  },
});

const serverSize = fs.statSync(path.join(distDir, 'server.mjs')).size;
console.log(`[build] dist/server.mjs size: ${(serverSize / 1024).toFixed(1)} KB`);
console.log('[build] Done.');
