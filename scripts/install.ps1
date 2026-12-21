# Agent Lens — 1-command installer for Windows (PowerShell)
$ErrorActionPreference = 'Stop'

$RepoUrl = 'https://github.com/MMRStorm/agent-lens.git'
$PluginsRoot = Join-Path $env:USERPROFILE '.gemini\config\plugins'
$TargetDir = Join-Path $PluginsRoot 'agent-lens'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js >= 20 is required. Install it from https://nodejs.org/'
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw 'Git is required. Install it from https://git-scm.com/'
}

New-Item -ItemType Directory -Force -Path $PluginsRoot | Out-Null

if (Test-Path (Join-Path $TargetDir '.git')) {
  Write-Host '[agent-lens] Updating existing installation...'
  git -C $TargetDir pull --ff-only
} else {
  Write-Host "[agent-lens] Cloning $RepoUrl into $TargetDir..."
  git clone --depth 1 $RepoUrl $TargetDir
}

Write-Host '[agent-lens] Installed successfully! Open Antigravity and ask: "Open Agent Lens"'
