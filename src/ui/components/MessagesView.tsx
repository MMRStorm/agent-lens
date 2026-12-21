import React from 'react';
import type { SessionDetail } from '../../shared/types';
import { formatRelativeTime, type Lang, type Strings } from '../i18n';

interface MessagesViewProps {
  t: Strings;
  lang: Lang;
  detail: SessionDetail;
}

export const MessagesView: React.FC<MessagesViewProps> = ({ t, lang, detail }) => {
  const { handoffs, messages } = detail;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.handoffLogTitle}</div>
          <span className="pill pill-plan">{handoffs.length}</span>
        </div>
        {handoffs.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>{t.noHandoffs}</div>
        ) : (
          handoffs.map((h) => (
            <div key={h.id} className="msg-item" style={{ borderLeft: '3px solid var(--accent-plan)' }}>
              <div className="msg-route">
                <span className="pill pill-plan">{h.fromPhase}</span>
                <span>→</span>
                <span className={`pill ${h.toPhase === 'executing' ? 'pill-exec' : 'pill-plan'}`}>
                  {h.toPhase}
                </span>
                <span className="muted mono">{h.trigger}</span>
                <span className="muted" style={{ marginLeft: 'auto' }}>
                  #{h.stepIndex} · {formatRelativeTime(h.timestamp, lang)}
                </span>
              </div>
              {(h.fromModel || h.toModel) && (
                <div className="muted mono" style={{ fontSize: 11, marginTop: 4 }}>
                  {h.fromModel?.label ?? '—'} → {h.toModel?.label ?? '—'}
                </div>
              )}
              {(h.reason || h.planPreview) && (
                <div className="plan-preview" style={{ marginTop: 6 }}>
                  {h.reason || h.planPreview}
                </div>
              )}
            </div>
          ))
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.messagesTitle}</div>
          <span className="pill">{messages.length}</span>
        </div>
        {messages.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>{t.noMessages}</div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="msg-item">
              <div className="msg-route">
                <span className="pill pill-sub">{m.senderLabel}</span>
                <span>→</span>
                <span className="pill">{m.recipientLabel}</span>
                {m.title && <span className="muted">{m.title}</span>}
                <span className="muted" style={{ marginLeft: 'auto' }}>
                  {formatRelativeTime(m.timestamp, lang)}
                </span>
              </div>
              {m.preview && <div className="msg-body">{m.preview}</div>}
            </div>
          ))
        )}
      </section>
    </div>
  );
};
