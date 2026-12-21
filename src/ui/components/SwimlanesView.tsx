import React, { useMemo, useState } from 'react';
import type { SessionDetail, SwimlaneSpan } from '../../shared/types';
import { formatDuration, type Strings } from '../i18n';

interface SwimlanesViewProps {
  t: Strings;
  detail: SessionDetail;
  onJumpToTimeline: (search?: string, onlyErrors?: boolean) => void;
}

export const SwimlanesView: React.FC<SwimlanesViewProps> = ({
  t,
  detail,
  onJumpToTimeline,
}) => {
  const { swimlanes, toolStats } = detail;
  const [zoom, setZoom] = useState<1 | 2 | 4>(1);
  const [selectedSpan, setSelectedSpan] = useState<{
    laneLabel: string;
    span: SwimlaneSpan;
  } | null>(null);

  const rangeMs = Math.max(swimlanes.totalDurationMs, 1000);
  const maxToolCount = Math.max(...toolStats.map((ts) => ts.count), 1);

  const ticks = useMemo(() => {
    const count = 4;
    const out: Array<{ pct: number; label: string }> = [];
    for (let i = 0; i <= count; i++) {
      const pct = (i / count) * 100;
      const offsetMs = (rangeMs * i) / count;
      out.push({
        pct,
        label: i === 0 ? '0s' : formatDuration(offsetMs),
      });
    }
    return out;
  }, [rangeMs]);

  const toPct = (ms: number) =>
    Math.min(100, Math.max(0, ((ms - swimlanes.sessionStartMs) / rangeMs) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.swimlanesTitle}</div>
          <div className="filter-chips" role="group" aria-label={t.zoomLabel}>
            {([1, 2, 4] as const).map((z) => (
              <button
                key={z}
                type="button"
                className={`btn btn-icon ${zoom === z ? 'btn-active' : ''}`}
                onClick={() => setZoom(z)}
              >
                {z}x
              </button>
            ))}
          </div>
        </div>

        <div className="kpi-grid">
          <div className="kpi-chip">
            <span className="kpi-label">{t.wallDuration}</span>
            <span className="kpi-value">{formatDuration(swimlanes.totalDurationMs)}</span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">{t.peakConcurrency}</span>
            <span className="kpi-value">{swimlanes.peakConcurrency}x</span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">{t.plannerTime}</span>
            <span className="kpi-value" style={{ color: 'var(--accent-plan)' }}>
              {formatDuration(swimlanes.plannerActiveMs) || '0s'}
            </span>
          </div>
          <div className="kpi-chip">
            <span className="kpi-label">{t.executorTime}</span>
            <span className="kpi-value" style={{ color: 'var(--accent-exec)' }}>
              {formatDuration(swimlanes.executorActiveMs) || '0s'}
            </span>
          </div>
          {swimlanes.subagentActiveMs > 0 && (
            <div className="kpi-chip">
              <span className="kpi-label">{t.subagentTime}</span>
              <span className="kpi-value" style={{ color: 'var(--accent-sub)' }}>
                {formatDuration(swimlanes.subagentActiveMs)}
              </span>
            </div>
          )}
        </div>

        {swimlanes.lanes.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 10 }}>
            <div className="empty-title">{t.noSwimlanes}</div>
          </div>
        ) : (
          <div className="swimlane-scroll">
            <div
              className="swimlane-canvas"
              style={{ width: `${zoom * 100}%`, minWidth: zoom === 1 ? '100%' : `${zoom * 420}px` }}
            >
              <div className="swimlane-axis">
                <div className="swimlane-label-col" />
                <div className="swimlane-track-col swimlane-axis-ticks">
                  {ticks.map((tk) => (
                    <span
                      key={tk.label}
                      className="axis-tick"
                      style={{ left: `${tk.pct}%` }}
                    >
                      {tk.label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="swimlane-body">
                {swimlanes.lanes.map((lane) => (
                  <div key={lane.id} className="swimlane-row">
                    <div
                      className="swimlane-label-col"
                      style={{ paddingLeft: lane.depth > 1 ? 14 : 4 }}
                      title={lane.sublabel ? `${lane.label} (${lane.sublabel})` : lane.label}
                    >
                      <span className={`dot dot-${lane.status}`} />
                      <span className="swimlane-lane-name">{lane.label}</span>
                    </div>

                    <div className="swimlane-track-col">
                      {swimlanes.handoffMarkers.map((mk) => (
                        <div
                          key={mk.id}
                          className="handoff-line"
                          style={{ left: `${toPct(mk.timestampMs)}%` }}
                          title={`${mk.label} (step #${mk.stepIndex})`}
                        />
                      ))}
                      {lane.spans.map((span) => {
                        const left = toPct(span.startMs);
                        const rawW = ((span.endMs - span.startMs) / rangeMs) * 100;
                        const width = Math.min(100 - left, Math.max(1.2, rawW));
                        const isSelected = selectedSpan?.span.id === span.id;
                        return (
                          <button
                            key={span.id}
                            type="button"
                            className={`swimlane-span span-${span.kind} ${isSelected ? 'is-selected' : ''}`}
                            style={{ left: `${left}%`, width: `${width}%` }}
                            title={`${span.label} · ${formatDuration(span.durationMs)} (${span.toolCount} tools)`}
                            onClick={() =>
                              setSelectedSpan(isSelected ? null : { laneLabel: lane.label, span })
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}

                {swimlanes.handoffMarkers.length > 0 && (
                  <div className="swimlane-row swimlane-marker-row">
                    <div className="swimlane-label-col muted" style={{ fontSize: 10 }}>
                      {t.handoffs}
                    </div>
                    <div className="swimlane-track-col" style={{ background: 'transparent', border: 'none' }}>
                      {swimlanes.handoffMarkers.map((mk) => (
                        <span
                          key={mk.id}
                          className="handoff-marker-badge"
                          style={{ left: `${toPct(mk.timestampMs)}%` }}
                        >
                          {mk.label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {selectedSpan && (
          <div className="span-inspector">
            <div style={{ minWidth: 0 }}>
              <strong>{selectedSpan.laneLabel}</strong> ·{' '}
              <span className="mono">{selectedSpan.span.label}</span>
              <div className="muted mono" style={{ fontSize: 11, marginTop: 2 }}>
                {formatDuration(selectedSpan.span.durationMs)} · {selectedSpan.span.toolCount}{' '}
                {t.toolsShort}
                {selectedSpan.span.stepIndex !== undefined
                  ? ` · step #${selectedSpan.span.stepIndex}`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const firstTool = selectedSpan.span.label
                  .split(',')[0]
                  ?.replace(/\s*\(live\)$/i, '')
                  .trim();
                onJumpToTimeline(firstTool, selectedSpan.span.isError);
              }}
            >
              {t.viewInTimeline}
            </button>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div className="card-title">{t.toolHotspotsTitle}</div>
          <span className="pill">{toolStats.length}</span>
        </div>

        {toolStats.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>
            {t.noToolStats}
          </div>
        ) : (
          <div className="hotspot-list">
            {toolStats.slice(0, 8).map((ts) => (
              <button
                key={ts.name}
                type="button"
                className="hotspot-row"
                onClick={() => onJumpToTimeline(ts.name, false)}
                title={`${ts.name}: ${ts.count} calls`}
              >
                <div className="hotspot-top">
                  <span className="tool-chip-name">{ts.name}</span>
                  <div className="hotspot-meta">
                    {ts.avgDurationMs !== undefined && (
                      <span className="muted mono">
                        {t.avgDurShort} {formatDuration(ts.avgDurationMs)}
                      </span>
                    )}
                    {ts.errorCount > 0 && (
                      <span className="pill pill-err">
                        {ts.errorCount} {t.errorsShort}
                      </span>
                    )}
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {ts.count}
                    </span>
                  </div>
                </div>
                <div className="hotspot-bar-track">
                  <div
                    className={`hotspot-bar-fill ${ts.errorCount > 0 ? 'has-err' : ''}`}
                    style={{ width: `${Math.max(4, (ts.count / maxToolCount) * 100)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
