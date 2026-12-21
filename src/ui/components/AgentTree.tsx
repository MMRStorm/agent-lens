import React from 'react';
import type { AgentNode, SessionDetail } from '../../shared/types';
import { formatBytes, formatRelativeTime, formatTokens, type Lang, type Strings } from '../i18n';

interface AgentTreeProps {
  t: Strings;
  lang: Lang;
  detail: SessionDetail;
  onInspectAgent: (node: AgentNode) => void;
}

function statusLabel(status: AgentNode['status'], t: Strings): string {
  switch (status) {
    case 'thinking':
      return t.statusThinking;
    case 'running_tool':
      return t.statusTool;
    case 'waiting':
      return t.statusWaiting;
    case 'error':
      return t.statusError;
    case 'cancelled':
      return t.statusCancelled;
    default:
      return t.statusIdle;
  }
}

const NodeItem: React.FC<{
  node: AgentNode;
  t: Strings;
  lang: Lang;
  onInspect: (node: AgentNode) => void;
}> = ({ node, t, lang, onInspect }) => {
  const totalTok = node.tokens.input + node.tokens.cacheRead + node.tokens.output;

  return (
    <div className="agent-node-wrap">
      <button
        type="button"
        className={`agent-card ${node.isRoot ? 'is-root' : 'is-sub'}`}
        onClick={() => onInspect(node)}
      >
        <div className="agent-card-top">
          <span className={`dot dot-${node.status}`} />
          <span className="agent-role">{node.role}</span>
          {!node.isRoot && <span className="pill pill-sub">{node.typeName}</span>}
          {node.model && (
            <span className={`pill ${node.model.tier === 'planner' ? 'pill-plan' : node.model.tier === 'executor' ? 'pill-exec' : ''}`}>
              {node.model.label}
            </span>
          )}
          <span className="pill" style={{ marginLeft: 'auto' }}>
            {statusLabel(node.status, t)}
          </span>
        </div>

        <div className="agent-stats">
          <span>{node.stepCount} {t.stepsShort}</span>
          <span>{node.toolCallCount} {t.toolsShort}</span>
          {node.errorCount > 0 && (
            <span style={{ color: 'var(--accent-err)' }}>
              {node.errorCount} {t.errorsShort}
            </span>
          )}
          {totalTok > 0 && <span>{formatTokens(totalTok)} tok</span>}
          <span>{formatRelativeTime(node.lastActivityAt, lang)}</span>
        </div>

        {node.currentTool && (
          <div className="agent-tool-line">
            ▸ {node.currentTool.name} {node.currentTool.argsSummary}
          </div>
        )}
        {!node.currentTool && node.currentFocus && (
          <div className="agent-tool-line" style={{ color: 'var(--fg-2)' }}>
            ◎ {node.currentFocus}
          </div>
        )}
      </button>

      {node.children.length > 0 && (
        <div className="agent-children">
          {node.children.map((child) => (
            <NodeItem key={child.id} node={child} t={t} lang={lang} onInspect={onInspect} />
          ))}
        </div>
      )}
    </div>
  );
};

export const AgentTree: React.FC<AgentTreeProps> = ({ t, lang, detail, onInspectAgent }) => {
  const { rootAgent, checklist, swarmPlan, backgroundTasks } = detail;
  const doneCount = checklist.filter((s) => s.status === 'done').length;
  const pct = checklist.length > 0 ? Math.round((doneCount / checklist.length) * 100) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.tabAgents}</div>
          <span className="pill">{detail.summary.subagentCount + 1} total</span>
        </div>
        <NodeItem node={rootAgent} t={t} lang={lang} onInspect={onInspectAgent} />
        {rootAgent.children.length === 0 && (
          <p className="muted" style={{ fontSize: 11.5, margin: '8px 0 0' }}>
            {t.noSubagentsHint}
          </p>
        )}
      </section>

      {checklist.length > 0 && (
        <section className="card">
          <div className="card-header">
            <div className="card-title">{t.checklistTitle}</div>
            <span className="pill pill-live mono">
              {doneCount}/{checklist.length} ({pct}%)
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="checklist">
            {checklist.map((step, i) => {
              const icon =
                step.status === 'done'
                  ? '✓'
                  : step.status === 'in_progress'
                    ? '▸'
                    : step.status === 'failed'
                      ? '✕'
                      : step.status === 'skipped'
                        ? '–'
                        : '○';
              return (
                <div key={`${step.title}-${i}`} className={`check-item is-${step.status}`}>
                  <span className="check-icon">{icon}</span>
                  <span>{step.title}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {swarmPlan && (
        <section className="card">
          <div className="card-header">
            <div className="card-title">{t.swarmPlanTitle}</div>
            {swarmPlan.goal?.title && <span className="pill pill-sub">{swarmPlan.goal.title}</span>}
          </div>
          {swarmPlan.goal?.line && (
            <p style={{ margin: '0 0 8px', color: 'var(--fg-2)', fontSize: 12 }}>
              {swarmPlan.goal.line}
            </p>
          )}
          {swarmPlan.tasks && (
            <div className="checklist">
              {Object.entries(swarmPlan.tasks).map(([worker, desc]) => (
                <div key={worker} className="check-item">
                  <span className="pill pill-sub mono">{worker}</span>
                  <span>{desc}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.bgTasksTitle}</div>
          <span className="pill">{backgroundTasks.length}</span>
        </div>
        {backgroundTasks.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>{t.noBgTasks}</div>
        ) : (
          backgroundTasks.map((task) => (
            <div key={task.taskId} className="task-row">
              <div className="task-row-head">
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className={`dot ${task.isRecent ? 'dot-running_tool' : 'dot-idle'}`} />
                  <strong>{task.taskId}</strong>
                  {task.isRecent && <span className="pill pill-exec">{t.recentBadge}</span>}
                </span>
                <span className="muted">
                  {formatBytes(task.sizeBytes)} · {formatRelativeTime(task.updatedAt, lang)}
                </span>
              </div>
              {task.tailPreview.length > 0 && (
                <div className="task-tail">{task.tailPreview.join('\n')}</div>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
};
