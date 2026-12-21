import React from 'react';
import type { DashboardSnapshot, LocalePreference } from '../../shared/types';
import type { Lang, Strings } from '../i18n';

interface TopBarProps {
  t: Strings;
  lang: Lang;
  localePref: LocalePreference;
  dashboard: DashboardSnapshot | null;
  selectedId: string | null;
  pollIntervalMs: number;
  isRefreshing: boolean;
  onSelectSession: (id: string) => void;
  onChangePollInterval: (ms: number) => void;
  onRefresh: () => void;
  onToggleLang: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  t,
  lang,
  dashboard,
  selectedId,
  pollIntervalMs,
  isRefreshing,
  onSelectSession,
  onChangePollInterval,
  onRefresh,
  onToggleLang,
}) => {
  const activeAgents = dashboard?.totalActiveAgents ?? 0;
  const hooksActive = dashboard?.hooksActive ?? false;

  return (
    <header className="topbar">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 128 128" fill="none" aria-hidden="true">
          <circle cx="64" cy="64" r="46" stroke="var(--accent-exec)" strokeWidth="7" strokeOpacity="0.85" />
          <circle cx="64" cy="64" r="24" stroke="var(--accent-plan)" strokeWidth="6" strokeDasharray="16 8" />
          <circle cx="64" cy="64" r="9" fill="var(--accent-plan)" />
          <circle cx="64" cy="18" r="8" fill="var(--accent-sub)" />
          <circle cx="104" cy="87" r="8" fill="var(--accent-exec)" />
          <circle cx="24" cy="87" r="8" fill="var(--accent-ok)" />
        </svg>
        <span className="brand-title">Agent Lens</span>
        <div className="brand-pills">
          <span
            className={`pill ${hooksActive ? 'pill-live' : 'pill-warn'}`}
            title={hooksActive ? t.hooksTipLive : t.hooksTipFallback}
          >
            <span className={`dot ${hooksActive ? 'dot-ok' : 'dot-waiting'}`} />
            {hooksActive ? t.hooksLive : t.hooksFallback}
          </span>
          <span className={`pill ${activeAgents > 0 ? 'pill-exec' : ''}`}>
            {t.activeCount(activeAgents)}
          </span>
        </div>
      </div>

      <div className="topbar-controls">
        {dashboard && dashboard.sessions.length > 0 && (
          <select
            className="select-control"
            aria-label={t.selectSession}
            value={selectedId ?? ''}
            onChange={(e) => onSelectSession(e.target.value)}
          >
            {dashboard.sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.activeAgentsCount > 0 ? '● ' : ''}
                {s.title}
              </option>
            ))}
          </select>
        )}

        <select
          className="select-control select-compact"
          aria-label="Polling interval"
          value={String(pollIntervalMs)}
          onChange={(e) => onChangePollInterval(Number(e.target.value))}
        >
          <option value="1500">1.5s</option>
          <option value="2000">2s</option>
          <option value="3000">3s</option>
          <option value="5000">5s</option>
          <option value="0">{t.pause}</option>
        </select>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onRefresh}
          disabled={isRefreshing}
          title={`${t.refresh} (R)`}
          aria-label={t.refresh}
        >
          {isRefreshing ? '…' : '↻'}
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleLang}
          title="FR / EN"
          aria-label="Toggle language"
        >
          {lang.toUpperCase()}
        </button>
      </div>
    </header>
  );
};
