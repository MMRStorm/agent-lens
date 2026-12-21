---
name: agent-lens
description: Open the Agent Lens real-time observability dashboard or inspect what active Antigravity agents, subagents, swarms, background tasks, and the Plan/Execute orchestrator are doing.
---

# Agent Lens

Use the Agent Lens MCP tools whenever the user wants visibility into:
- What active agents, subagents, swarm workers, or background tasks are currently doing.
- Which phase the Plan/Execute Orchestrator is in (`planning`, `executing`, `reviewing`, or `single`).
- Recent handoffs between Planner and Executor models, plan excerpts, live checklist progress, errors, or token/cache usage.

## Tools
- `open_agent_monitor`: Opens the interactive **Agent Lens** MCP App dashboard (Side Pane or full-page global view). Pass `conversation_id` only when focusing a specific session; omit it to show the most active/recent session.
- `get_agents_status`: Returns a fast, concise markdown summary of active agents, orchestrator phase, in-flight tools, and errors without opening a pane.
