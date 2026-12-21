# Agent Lens

<p align="center">
  <img src="assets/logo.svg" alt="Agent Lens Logo" width="88" height="88" />
</p>

**Real-time observability dashboard & MCP App plugin for Google Antigravity.**

See exactly what every **agent**, **subagent**, **swarm worker**, **background task**, and the **Plan ↔ Execute Orchestrator** are doing — live inside Antigravity's Side Pane or full-page Global view.

---

## Features

- **Plan ↔ Execute Orchestrator View**
  - Visual state machine (`Planner ⇄ Executor → Subagents`) with glowing active node
  - Live handoff timeline (`exit_plan_mode`, `enter_plan_mode`, `[plan review due]`) with expandable plan excerpts
  - Live `update_focus` banner and active in-flight tool calls with real-time elapsed timers
  - Proportional token & cache hit breakdown across **Planner**, **Executor**, and **Subagents**
- **Agent Hierarchy & Tasks**
  - Recursive tree: `Root Orchestrator → Subagents → Nested Subagents`
  - Live status (`thinking`, `running_tool`, `waiting`, `idle`, `error`, `cancelled`), model badges, step/tool/error counts
  - Live checklist progress (`update_steps`), Swarm plan (`swarm/plan.json`), and background task logs with tail previews
- **Parallel Swimlanes / Gantt & Tool Hotspots**
  - Concurrent horizontal lanes for **Planner**, **Executor**, every **Subagent**, and **Background Tasks**
  - Vertical dashed **Plan ↔ Execute** handoff markers, zoom (`1x` / `2x` / `4x`), peak concurrency & active-time KPIs
  - Clickable span inspector with 1-click jump to the filtered Timeline
  - **Tool Hotspots** ranking tools by call count, error count, and live average hook latency
- **Smart Alerts, Error-Loop Guard & Token Budgets**
  - Detects consecutive tool error loops, error bursts, token budget thresholds (80% warning / 100% critical), stuck in-flight tools, handoff churn, and low cache hit ratios
  - Configurable thresholds & `auto-follow` persisted in `PLUGIN_DATA/ui-settings.json` via the `⚙` settings panel
- **1-Click Export (Markdown & JSON)**
  - Secret-redacted **Markdown** (Obsidian/GitHub-ready with YAML frontmatter) and **JSON** trace previews
  - **Copy**, **Save to disk** (`PLUGIN_DATA/exports/`), **Open in Side Pane**, and **Attach to Chat** context pill
- **Unified Multi-Agent Timeline**
  - Chronological activity feed across all agents with instant filters (`All`, `Orchestrator`, `Subagents`, `Tools`, `Errors`, `Thinking`)
  - Expandable step details (full tool args + token breakdown), searchable, paginated, toggleable thinking previews
- **Messages & Global Radar**
  - Inter-agent message stream (`sender → recipient`) + full handoff history
  - Cross-conversation radar (active sessions first) + live hook event ticker
- **Zero-Latency & Privacy-First**
  - 100% local & offline — zero external network requests, zero CDN assets
  - Automatic secret redaction (`gho_`, `ghp_`, `sk-`, `AIza`, `AKIA`, JWTs, `Bearer`, `password`/`token`/`api_key` args)
  - Read-only telemetry hooks (`stdout` is always `{}`) — never blocks or interferes with your agents
  - Native Antigravity Light/Dark theme integration + **FR / EN** bilingual UI

---

## Architecture

```mermaid
flowchart LR
  AG["Antigravity Runtime"] -->|Lifecycle Hooks| H["hooks/telemetry-hook.mjs"]
  H -->|Atomic JSON + JSONL| D["PLUGIN_DATA/live + telemetry.jsonl"]
  AG -->|Transcripts & Subagents| B["~/.gemini/antigravity*/brain"]
  D --> S["dist/server.mjs (Stdio MCP Server)"]
  B --> S
  S -->|MCP App Resource ui://agent-lens/app.html| UI["dist/ui.html (Single-File React UI)"]
```

---

## Quick Install (Zero Build Step)

Pre-built `dist/server.mjs` and `dist/ui.html` are committed so cloning works out of the box with **Node.js >= 20** and **Git**.

### Windows (PowerShell)
```powershell
git clone --depth 1 https://github.com/MMRStorm/agent-lens.git "$env:USERPROFILE\.gemini\config\plugins\agent-lens"
```
Or run the installer script:
```powershell
irm https://raw.githubusercontent.com/MMRStorm/agent-lens/main/scripts/install.ps1 | iex
```

### macOS / Linux
```bash
git clone --depth 1 https://github.com/MMRStorm/agent-lens.git ~/.gemini/config/plugins/agent-lens
```
Or run the installer script:
```bash
curl -fsSL https://raw.githubusercontent.com/MMRStorm/agent-lens/main/scripts/install.sh | bash
```

---

## Usage

Ask Antigravity:
- *"Open Agent Lens so I can monitor all active agents and the orchestrator"*
- *"Summarize what the orchestrator and every subagent are currently doing"*
- *"Show the latest Plan/Execute handoffs and token breakdown for this session"*

Or open **Agent Lens** directly from:
- Side Pane **`+`** menu (`aux_pane` entrypoint)
- Left Sidebar (`global` full-page view)

### Keyboard Shortcuts
- `/` — jump to Timeline search
- `R` — force refresh
- `Space` — pause / resume live polling

---

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
npm run sync:plugin
```

### Project Structure
- `hooks/telemetry-hook.mjs` — zero-dep lifecycle hook writer (fail-open, secret-redacting)
- `src/server/` — Antigravity transcript/subagent/swarm parser + LiveStore + stdio MCP server
- `src/ui/` — React + `@modelcontextprotocol/ext-apps` single-file dashboard
- `tests/` — unit tests (parser, sanitizer, hook) + real stdio MCP JSON-RPC E2E tests

---

## Privacy & Security

- All data stays strictly on your machine inside your Antigravity profile and `PLUGIN_DATA` directory.
- No telemetry is ever sent over the network.
- All tool arguments, errors, logs, and previews pass through regex & key-based secret redaction before being stored or displayed.
- The MCP App HTML bundle obeys `default-src 'none'` CSP with zero external scripts, styles, or fonts.

## License

[MIT](LICENSE)
