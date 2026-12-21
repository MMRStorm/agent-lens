import React, { useEffect, useState } from 'react';
import type { OrchestratorHandoff, SessionDetail } from '../../shared/types';
import { formatDuration, formatRelativeTime, formatTokens, type Lang, type Strings } from '../i18n';

interface OrchestratorCardProps {
  t: Strings;
  lang: Lang;
  detail: SessionDetail;
}

export const OrchestratorCard: React.FC<OrchestratorCardProps> = ({ t, lang, detail }) => {
  const { summary, rootAgent, handoffs, phaseTokens } = detail;
  const [selectedHandoff, setSelectedHandoff] = useState<OrchestratorHandoff | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasInFlight = rootAgent.inFlightTools.length > 0;

  useEffect(() => {
    if (!hasInFlight) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [hasInFlight]);

  useEffect(() => {
    setSelectedHandoff(null);
  }, [summary.id]);

  const phaseLabel =
    summary.phase === 'planning'
      ? t.phasePlanning
      : summary.phase === 'executing'
        ? t.phaseExecuting
        : summary.phase === 'reviewing'
          ? t.phaseReviewing
          : t.phaseSingle;

  const isPlanActive =
    (summary.phase === 'planning' || summary.phase === 'reviewing' || summary.phase === 'single') &&
    (summary.status === 'thinking' || summary.status === 'running_tool');
  const isExecActive =
    summary.phase === 'executing' &&
    (summary.status === 'thinking' || summary.status === 'running_tool');

  const countActiveSubs = (node = rootAgent): number => {
    let n = 0;
    for (const c of node.children) {
      if (c.status === 'thinking' || c.status === 'running_tool' || c.status === 'waiting') n += 1;
      n += countActiveSubs(c);
    }
    return n;
  };
  const activeSubs = countActiveSubs();

  const planTot = phaseTokens.planner.input + phaseTokens.planner.cacheRead + phaseTokens.planner.output;
  const execTot = phaseTokens.executor.input + phaseTokens.executor.cacheRead + phaseTokens.executor.output;
  const subTot = phaseTokens.subagents.input + phaseTokens.subagents.cacheRead + phaseTokens.subagents.output;
  const otherTot = phaseTokens.other.input + phaseTokens.other.cacheRead + phaseTokens.other.output;
  const grandTot = Math.max(planTot + execTot + subTot + otherTot, 1);

  return (
    <section className="card" aria-label={t.orchTitle}>
      <div className="card-header">
        <div className="card-title">
          <span className={`dot dot-${summary.status}`} />
          {t.orchTitle}
        </div>
        <div className="brand-pills">
          <span className={`pill ${summary.isOrchestrated ? 'pill-plan' : ''}`}>
            {summary.isOrchestrated ? t.orchPlanExec : t.orchSingle}
          </span>
          <span
            className={`pill ${
              summary.phase === 'planning' || summary.phase === 'reviewing'
                ? 'pill-plan'
                : summary.phase === 'executing'
                  ? 'pill-exec'
                  : ''
            }`}
          >
            {phaseLabel}
          </span>
          {summary.errorCount > 0 && (
            <span className="pill pill-err">
              {summary.errorCount} {t.errorsShort}
            </span>
          )}
        </div>
      </div>

      <div className="orch-flow">
        <div className={`orch-node orch-node-plan ${isPlanActive ? 'is-active' : ''}`}>
          <div className="orch-node-label">
            <span>{t.planner}</span>
            {isPlanActive && <span className="dot dot-thinking" />}
          </div>
          <div className="orch-node-value" title={summary.plannerModel?.raw || summary.activeModel?.raw}>
            {summary.plannerModel?.label ?? (summary.isOrchestrated ? '—' : summary.activeModel?.label ?? '—')}
          </div>
        </div>

        <div className="orch-arrow" aria-hidden="true">
          ⇄
        </div>

        <div className={`orch-node orch-node-exec ${isExecActive ? 'is-active' : ''}`}>
          <div className="orch-node-label">
            <span>{t.executor}</span>
            {isExecActive && <span className="dot dot-running_tool" />}
          </div>
          <div className="orch-node-value" title={summary.executorModel?.raw}>
            {summary.executorModel?.label ?? '—'}
          </div>
        </div>

        <div className="orch-arrow" aria-hidden="true">
          →
        </div>

        <div className={`orch-node orch-node-sub ${activeSubs > 0 ? 'is-active' : ''}`}>
          <div className="orch-node-label">
            <span>{t.subagents}</span>
            {activeSubs > 0 && <span className="dot dot-ok" />}
          </div>
          <div className="orch-node-value">
            {activeSubs} / {summary.subagentCount}
          </div>
        </div>
      </div>

      {(summary.currentFocus || rootAgent.inFlightTools.length > 0) && (
        <div className="live-banner">
          {summary.currentFocus && (
            <div className="focus-line">
              <span className="focus-label">{t.currentFocus}</span>
              <span>{summary.currentFocus}</span>
            </div>
          )}
          {rootAgent.inFlightTools.length > 0 && (
            <div className="inflight-list">
              {rootAgent.inFlightTools.map((tool) => {
                const elapsed = Math.max(0, nowMs - Date.parse(tool.startedAt));
                return (
                  <div key={tool.id} className="inflight-item">
                    <span className="dot dot-running_tool" />
                    <span className="inflight-tool">{tool.name}</span>
                    <span className="inflight-args" title={tool.argsSummary}>
                      {tool.argsSummary}
                    </span>
                    <span className="inflight-timer">{formatDuration(elapsed)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {handoffs.length > 0 && (
        <>
          <div className="handoff-strip" role="list" aria-label={t.handoffs}>
            <span className="focus-label">{t.handoffs}</span>
            {handoffs.map((h, i) => {
              const label =
                h.toPhase === 'executing'
                  ? `Exec #${i + 1}`
                  : h.toPhase === 'reviewing'
                    ? `Review #${i + 1}`
                    : `Plan #${i + 1}`;
              const isSelected = selectedHandoff?.id === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  role="listitem"
                  className={`handoff-chip ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => setSelectedHandoff(isSelected ? null : h)}
                  title={`${h.fromPhase} → ${h.toPhase} (step ${h.stepIndex})`}
                >
                  <span>{h.toPhase === 'executing' ? '▶' : h.toPhase === 'reviewing' ? '◎' : '◈'}</span>
                  <span>{label}</span>
                  <span className="muted">#{h.stepIndex}</span>
                </button>
              );
            })}
          </div>

          {selectedHandoff && (
            <div className="plan-preview">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <strong>
                  {selectedHandoff.trigger} · step #{selectedHandoff.stepIndex} (
                  {formatRelativeTime(selectedHandoff.timestamp, lang)})
                </strong>
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => setSelectedHandoff(null)}
                >
                  {t.closePreview}
                </button>
              </div>
              {selectedHandoff.planPreview || selectedHandoff.reason || `${selectedHandoff.fromPhase} → ${selectedHandoff.toPhase}`}
            </div>
          )}
        </>
      )}

      {summary.totalTokens > 0 && (
        <div className="token-section">
          <div className="token-meta">
            <span>
              <strong>{t.tokenBreakdown}</strong> · {formatTokens(summary.totalTokens)} {t.totalTokens}
            </span>
            <span className="mono">
              {summary.cacheHitPct}% {t.cacheHit}
            </span>
          </div>
          <div className="token-bar" aria-hidden="true">
            {planTot > 0 && <div className="tok-plan" style={{ width: `${(planTot / grandTot) * 100}%` }} />}
            {execTot > 0 && <div className="tok-exec" style={{ width: `${(execTot / grandTot) * 100}%` }} />}
            {subTot > 0 && <div className="tok-sub" style={{ width: `${(subTot / grandTot) * 100}%` }} />}
            {otherTot > 0 && <div className="tok-other" style={{ width: `${(otherTot / grandTot) * 100}%` }} />}
          </div>
          <div className="token-legend">
            {planTot > 0 && (
              <span className="legend-item">
                <span className="legend-swatch tok-plan" /> {t.planner}: {formatTokens(planTot)}
              </span>
            )}
            {execTot > 0 && (
              <span className="legend-item">
                <span className="legend-swatch tok-exec" /> {t.executor}: {formatTokens(execTot)}
              </span>
            )}
            {subTot > 0 && (
              <span className="legend-item">
                <span className="legend-swatch tok-sub" /> {t.subagents}: {formatTokens(subTot)}
              </span>
            )}
            {otherTot > 0 && (
              <span className="legend-item">
                <span className="legend-swatch tok-other" /> Core: {formatTokens(otherTot)}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
