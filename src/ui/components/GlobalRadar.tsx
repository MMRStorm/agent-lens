import React, { useState } from 'react';
import type { DashboardSnapshot } from '../../shared/types';
import { formatDuration, formatRelativeTime, formatTokens, type Lang, type Strings } from '../i18n';

interface GlobalRadarProps {
  t: Strings;
  lang: Lang;
  dashboard: DashboardSnapshot;
  selectedId: string | null;
  onSelectSession: (id: string) => void;
}

export const GlobalRadar: React.FC<GlobalRadarProps> = ({
  t,
  lang,
  dashboard,
  selectedId,
  onSelectSession,
}) => {
  const [onlyActive, setOnlyActive] = useState(false);
  const [query, setQuery] = useState('');

  const sessions = dashboard.sessions.filter((s) => {
    if (onlyActive && s.activeAgentsCount === 0) return false;
    if (query.trim()) {
      const hay = `${s.title} ${s.id} ${s.activeModel?.label ?? ''} ${s.currentFocus ?? ''}`.toLowerCase();
      return hay.includes(query.trim().toLowerCase());
    }
    return true;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.radarTitle}</div>
          <span className="pill">{sessions.length}</span>
        </div>

        <div className="toolbar">
          <input
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchSessions}
          />
          <button
            type="button"
            className={`btn ${onlyActive ? 'btn-active' : ''}`}
            onClick={() => setOnlyActive((v) => !v)}
          >
            {t.onlyActive}
          </button>
        </div>

        {sessions.length === 0 ? (
          <div className="empty-state">
            <div className="empty-title">{t.noSessions}</div>
          </div>
        ) : (
          sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`radar-item ${selectedId === s.id ? 'is-selected' : ''}`}
              onClick={() => onSelectSession(s.id)}
            >
              <div className="agent-card-top">
                <span className={`dot dot-${s.status}`} />
                <span className="agent-role" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {s.title}
                </span>
                {s.isOrchestrated && <span className="pill pill-plan">Plan↔Exec</span>}
                {s.subagentCount > 0 && <span className="pill pill-sub">{s.subagentCount} sub</span>}
                {s.alertCount > 0 && (
                  <span className={`pill ${s.criticalAlertCount > 0 ? 'pill-err' : 'pill-warn'}`}>
                    {t.alertsLabel(s.alertCount)}
                  </span>
                )}
                <span className="muted" style={{ marginLeft: 'auto', fontSize: 10.5 }}>
                  {formatRelativeTime(s.lastActivityAt, lang)}
                </span>
              </div>
              <div className="agent-stats">
                <span>{s.activeModel?.label ?? '—'}</span>
                <span>{s.toolCallCount} {t.toolsShort}</span>
                {s.totalTokens > 0 && <span>{formatTokens(s.totalTokens)} tok</span>}
                {s.errorCount > 0 && (
                  <span style={{ color: 'var(--accent-err)' }}>{s.errorCount} {t.errorsShort}</span>
                )}
              </div>
            </button>
          ))
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.hookTickerTitle}</div>
          <span className={`pill ${dashboard.hooksActive ? 'pill-live' : 'pill-warn'}`}>
            {dashboard.recentHookEvents.length}
          </span>
        </div>

        {dashboard.recentHookEvents.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>{t.noHookEvents}</div>
        ) : (
          <div style={{ maxHeight: 280, overflowY: 'auto' }}>
            {dashboard.recentHookEvents.slice(0, 30).map((ev) => (
              <div key={ev.id} className="ticker-row">
                <span className={`dot ${ev.error ? 'dot-error' : ev.event === 'PreToolUse' ? 'dot-running_tool' : ev.event === 'Stop' ? 'dot-idle' : 'dot-ok'}`} />
                <span style={{ fontWeight: 700, minWidth: 94 }}>{ev.event}</span>
                <span className="muted">{ev.conversationId.slice(0, 6)}</span>
                <span style={{ color: 'var(--accent-exec)', fontWeight: 600 }}>
                  {ev.toolName || ev.terminationReason || ''}
                </span>
                <span className="ticker-args" title={ev.argsSummary || ev.error}>
                  {ev.error ? `ERR: ${ev.error}` : ev.argsSummary || ''}
                </span>
                {ev.durationMs !== undefined && (
                  <span className="muted">{formatDuration(ev.durationMs)}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
