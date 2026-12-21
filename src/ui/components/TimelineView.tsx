import React, { useState } from 'react';
import type { TimelineStep } from '../../shared/types';
import { formatRelativeTime, formatTokens, type Lang, type Strings } from '../i18n';

export type TraceFilter = 'all' | 'orchestrator' | 'subagents' | 'tools' | 'errors' | 'thinking';

interface TimelineViewProps {
  t: Strings;
  lang: Lang;
  steps: TimelineStep[];
  total: number;
  filter: TraceFilter;
  search: string;
  showThinking: boolean;
  isLoading: boolean;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  onFilterChange: (f: TraceFilter) => void;
  onSearchChange: (q: string) => void;
  onToggleThinking: () => void;
  onLoadMore: () => void;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  t,
  lang,
  steps,
  total,
  filter,
  search,
  showThinking,
  isLoading,
  searchInputRef,
  onFilterChange,
  onSearchChange,
  onToggleThinking,
  onLoadMore,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const filters: Array<{ id: TraceFilter; label: string }> = [
    { id: 'all', label: t.filterAll },
    { id: 'orchestrator', label: t.filterOrch },
    { id: 'subagents', label: t.filterSub },
    { id: 'tools', label: t.filterTools },
    { id: 'errors', label: t.filterErrors },
    { id: 'thinking', label: t.filterThinking },
  ];

  return (
    <section className="card">
      <div className="toolbar">
        <input
          ref={searchInputRef}
          type="search"
          className="search-input"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t.searchTimeline}
          aria-label={t.searchTimeline}
        />
        <button
          type="button"
          className={`btn ${showThinking ? 'btn-active' : ''}`}
          onClick={onToggleThinking}
        >
          💭 {t.showThinking}
        </button>
      </div>

      <div className="filter-chips" style={{ marginBottom: 10 }}>
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`btn ${filter === f.id ? 'btn-active' : ''}`}
            onClick={() => onFilterChange(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {steps.length === 0 ? (
        <div className="empty-state">
          <div className="empty-title">{t.emptyTimeline}</div>
        </div>
      ) : (
        <div className="timeline-list">
          {steps.map((step) => {
            const cls = [
              'step-card',
              step.isSubagent ? 'is-subagent' : `phase-${step.phase}`,
              step.isError ? 'is-error' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const tok = (step.inputTokens ?? 0) + (step.cacheReadTokens ?? 0) + (step.outputTokens ?? 0);
            const isExpanded = expandedId === step.id;
            const hasExtra =
              Boolean(step.thinkingPreview) ||
              step.toolCalls.length > 0 ||
              Boolean(step.contentPreview);

            return (
              <article
                key={step.id}
                className={`${cls} ${hasExtra ? 'is-expandable' : ''} ${isExpanded ? 'is-expanded' : ''}`}
                onClick={() => hasExtra && setExpandedId(isExpanded ? null : step.id)}
              >
                <div className="step-head">
                  <span className="step-idx">#{step.stepIndex}</span>
                  <span className={`pill ${step.isSubagent ? 'pill-sub' : step.phase === 'planning' || step.phase === 'reviewing' ? 'pill-plan' : step.phase === 'executing' ? 'pill-exec' : ''}`}>
                    {step.agentLabel}
                  </span>
                  {step.model && <span className="muted mono">{step.model.label}</span>}
                  {step.isError && <span className="pill pill-err">ERR</span>}
                  {tok > 0 && <span className="muted mono">{formatTokens(tok)}t</span>}
                  <span className="step-time">{formatRelativeTime(step.timestamp, lang)}</span>
                </div>

                {step.contentPreview && <div className="step-content">{step.contentPreview}</div>}

                {(showThinking || isExpanded) && step.thinkingPreview && (
                  <div className="step-thinking">💭 {step.thinkingPreview}</div>
                )}

                {step.toolCalls.length > 0 && (
                  <div className="step-tools">
                    {step.toolCalls.map((tc, i) => (
                      <div key={`${tc.name}-${i}`} className="tool-chip">
                        <span className="tool-chip-name">{tc.name}</span>
                        <span
                          className={isExpanded ? 'tool-chip-arg-full' : 'tool-chip-arg'}
                          title={tc.argsSummary}
                        >
                          {tc.argsSummary}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isExpanded && (
                  <div className="step-meta-footer muted mono">
                    <span>{step.type}</span>
                    {step.source && <span>· {step.source}</span>}
                    {step.inputTokens !== undefined && <span>· in {step.inputTokens}</span>}
                    {step.cacheReadTokens !== undefined && <span>· cache {step.cacheReadTokens}</span>}
                    {step.outputTokens !== undefined && <span>· out {step.outputTokens}</span>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {steps.length < total && (
        <div style={{ marginTop: 10, textAlign: 'center' }}>
          <button type="button" className="btn" onClick={onLoadMore} disabled={isLoading}>
            {t.loadMore} ({steps.length}/{total})
          </button>
        </div>
      )}
    </section>
  );
};
