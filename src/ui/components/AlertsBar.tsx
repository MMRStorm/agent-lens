import React from 'react';
import type { SessionAlert, UiSettings } from '../../shared/types';
import type { Strings } from '../i18n';

interface AlertsBarProps {
  t: Strings;
  alerts: SessionAlert[];
  dismissedIds: Set<string>;
  onDismiss: (id: string) => void;
  onInspect: (alert: SessionAlert) => void;
}

export const AlertsBar: React.FC<AlertsBarProps> = ({
  t,
  alerts,
  dismissedIds,
  onDismiss,
  onInspect,
}) => {
  const visible = alerts.filter((a) => !dismissedIds.has(a.id));
  if (visible.length === 0) return null;

  return (
    <div className="alerts-stack" role="region" aria-label="Alerts">
      {visible.slice(0, 3).map((alert) => (
        <div key={alert.id} className={`alert-item alert-${alert.severity}`}>
          <div className="alert-text">
            <strong>{alert.title}</strong>
            <span>{alert.detail}</span>
          </div>
          <div className="alert-actions">
            {(alert.kind === 'error_loop' || alert.kind === 'stuck_tool') && (
              <button
                type="button"
                className="btn"
                onClick={() => onInspect(alert)}
              >
                {t.inspectAlert}
              </button>
            )}
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => onDismiss(alert.id)}
              title={t.dismissAlert}
              aria-label={t.dismissAlert}
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

interface SettingsPanelProps {
  t: Strings;
  settings: UiSettings;
  onChange: (patch: Partial<UiSettings>) => void;
  onClose: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  t,
  settings,
  onChange,
  onClose,
}) => {
  return (
    <section className="card settings-panel" aria-label={t.settingsTitle}>
      <div className="card-header" style={{ marginBottom: 8 }}>
        <div className="card-title">⚙ {t.settingsTitle}</div>
        <button type="button" className="btn btn-icon" onClick={onClose} aria-label={t.exportClose}>
          ×
        </button>
      </div>

      <div className="settings-grid">
        <label className="setting-field">
          <span>{t.tokenBudgetLabel}</span>
          <select
            className="select-control"
            value={String(settings.tokenBudget)}
            onChange={(e) => onChange({ tokenBudget: Number(e.target.value) })}
          >
            <option value="0">{t.budgetOff}</option>
            <option value="100000">100k</option>
            <option value="250000">250k</option>
            <option value="500000">500k</option>
            <option value="1000000">1M</option>
            <option value="2000000">2M</option>
            <option value="5000000">5M</option>
          </select>
        </label>

        <label className="setting-field">
          <span>{t.errorLoopLabel}</span>
          <select
            className="select-control"
            value={String(settings.errorLoopThreshold)}
            onChange={(e) => onChange({ errorLoopThreshold: Number(e.target.value) })}
          >
            <option value="2">2</option>
            <option value="3">3</option>
            <option value="5">5</option>
          </select>
        </label>

        <label className="setting-field">
          <span>{t.stuckToolLabel}</span>
          <select
            className="select-control"
            value={String(settings.stuckToolSeconds)}
            onChange={(e) => onChange({ stuckToolSeconds: Number(e.target.value) })}
          >
            <option value="60">60s</option>
            <option value="90">90s</option>
            <option value="180">3m</option>
            <option value="300">5m</option>
          </select>
        </label>

        <label className="setting-check">
          <input
            type="checkbox"
            checked={settings.autoFollowActive}
            onChange={(e) => onChange({ autoFollowActive: e.target.checked })}
          />
          <span>{t.autoFollow}</span>
        </label>

        <label className="setting-check">
          <input
            type="checkbox"
            checked={settings.showThinking}
            onChange={(e) => onChange({ showThinking: e.target.checked })}
          />
          <span>{t.showThinking}</span>
        </label>
      </div>
    </section>
  );
};
