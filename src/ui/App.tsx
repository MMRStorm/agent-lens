import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import {
  DEFAULT_UI_SETTINGS,
  type AgentNode,
  type AgentTraceResponse,
  type DashboardSnapshot,
  type ExportFormat,
  type ExportResult,
  type MonitorPayload,
  type SessionAlert,
  type SessionDetail,
  type UiSettings,
} from '../shared/types';
import { getStrings, resolveLang } from './i18n';
import { TopBar } from './components/TopBar';
import { OrchestratorCard } from './components/OrchestratorCard';
import { AgentTree } from './components/AgentTree';
import { SwimlanesView } from './components/SwimlanesView';
import { TimelineView, type TraceFilter } from './components/TimelineView';
import { MessagesView } from './components/MessagesView';
import { GlobalRadar } from './components/GlobalRadar';
import { AlertsBar, SettingsPanel } from './components/AlertsBar';
import { ExportModal } from './components/ExportModal';

type TabId = 'agents' | 'swimlanes' | 'timeline' | 'messages' | 'radar';

const ToggleAuxPaneResultSchema = z
  .object({ isError: z.boolean().optional() })
  .passthrough();

function extractStructured<T>(result: unknown): T | null {
  if (!result || typeof result !== 'object') return null;
  const r = result as { structuredContent?: unknown };
  if (r.structuredContent && typeof r.structuredContent === 'object') {
    return r.structuredContent as T;
  }
  return null;
}

export const App: React.FC = () => {
  const appRef = useRef<McpApp | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const manualPinRef = useRef<boolean>(false);

  const [connected, setConnected] = useState(false);
  const [canUpdateModelContext, setCanUpdateModelContext] = useState(false);
  const [hostLocale, setHostLocale] = useState<string | undefined>(undefined);
  const [dashboard, setDashboard] = useState<DashboardSnapshot | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [settings, setSettings] = useState<UiSettings>(DEFAULT_UI_SETTINGS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('agents');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(() => new Set());

  // Timeline state
  const [traceFilter, setTraceFilter] = useState<TraceFilter>('all');
  const [traceSearch, setTraceSearch] = useState('');
  const [trace, setTrace] = useState<AgentTraceResponse | null>(null);
  const [traceLimit, setTraceLimit] = useState(60);

  const lang = resolveLang(settings.locale, hostLocale);
  const t = getStrings(lang);

  const callTool = useCallback(async <T,>(name: string, args: Record<string, unknown>): Promise<T | null> => {
    const app = appRef.current;
    if (!app) return null;
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) {
      const text = res.content?.find((c) => c.type === 'text');
      throw new Error(text && 'text' in text ? text.text : `Tool ${name} failed`);
    }
    return extractStructured<T>(res);
  }, []);

  const loadTrace = useCallback(
    async (convId: string, limitVal: number, filterVal: TraceFilter, searchVal: string) => {
      try {
        const res = await callTool<AgentTraceResponse>('app_get_agent_trace', {
          conversationId: convId,
          limit: limitVal,
          offset: 0,
          filter: filterVal,
          search: searchVal || undefined,
        });
        if (res) setTrace(res);
      } catch {
        // Non-fatal; keep existing trace
      }
    },
    [callTool],
  );

  const refreshAll = useCallback(
    async (targetId?: string) => {
      if (!appRef.current) return;
      setIsRefreshing(true);
      try {
        const dash = await callTool<DashboardSnapshot>('app_get_dashboard', { limit: 25 });
        if (dash) {
          setDashboard(dash);
          setErrorMsg(null);

          let chosenId = targetId ?? selectedId ?? dash.sessions[0]?.id ?? null;

          // Auto-follow active session when enabled and user hasn't manually pinned an idle session
          if (!targetId && settings.autoFollowActive && !manualPinRef.current) {
            const currentSummary = dash.sessions.find((s) => s.id === chosenId);
            const activeSession = dash.sessions.find((s) => s.activeAgentsCount > 0);
            if (activeSession && (!currentSummary || currentSummary.activeAgentsCount === 0)) {
              chosenId = activeSession.id;
            }
          }

          if (chosenId) {
            setSelectedId(chosenId);
            const det = await callTool<SessionDetail>('app_get_session_detail', {
              conversationId: chosenId,
            });
            if (det) setDetail(det);
            if (activeTab === 'timeline' || traceFilter !== 'all' || traceSearch.trim()) {
              await loadTrace(chosenId, traceLimit, traceFilter, traceSearch);
            }
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setIsRefreshing(false);
      }
    },
    [activeTab, callTool, loadTrace, selectedId, settings.autoFollowActive, traceFilter, traceLimit, traceSearch],
  );

  // Initialize MCP App connection once
  useEffect(() => {
    const app = new McpApp({ name: 'Agent Lens', version: '1.1.1' }, {});
    appRef.current = app;

    // Register handlers BEFORE connect() so no notification is missed
    app.ontoolresult = (result) => {
      const payload = extractStructured<MonitorPayload>(result);
      if (payload?.dashboard) {
        setDashboard(payload.dashboard);
        setSettings({ ...DEFAULT_UI_SETTINGS, ...(payload.settings ?? {}) });
        if (payload.selectedSession) {
          setDetail(payload.selectedSession);
          setSelectedId(payload.selectedSession.summary.id);
        } else if (payload.dashboard.sessions[0]?.id) {
          setSelectedId(payload.dashboard.sessions[0].id);
        }
        setErrorMsg(null);
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      if (ctx.locale) setHostLocale(ctx.locale);
    };

    app
      .connect()
      .then(() => {
        const ctx = app.getHostContext();
        const caps = app.getHostCapabilities();
        setCanUpdateModelContext(Boolean(caps?.updateModelContext));
        if (ctx?.theme) applyDocumentTheme(ctx.theme);
        if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
        if (ctx?.locale) setHostLocale(ctx.locale);
        setConnected(true);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      });

    return () => {
      appRef.current = null;
    };
  }, []);

  // Fetch initial state once connected
  useEffect(() => {
    if (!connected) return;
    if (!dashboard) {
      void refreshAll();
    }
  }, [connected, dashboard, refreshAll]);

  // Adaptive polling loop
  useEffect(() => {
    if (!connected || settings.pollIntervalMs <= 0) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void refreshAll();
    }, settings.pollIntervalMs);
    return () => window.clearInterval(id);
  }, [connected, refreshAll, settings.pollIntervalMs]);

  // Fetch trace when switching to Timeline or changing filter/search
  useEffect(() => {
    if (!connected || !selectedId) return;
    if (activeTab !== 'timeline') return;
    void loadTrace(selectedId, traceLimit, traceFilter, traceSearch);
  }, [activeTab, connected, loadTrace, selectedId, traceFilter, traceLimit, traceSearch]);

  const persistSettings = useCallback(
    async (patch: Partial<UiSettings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      if (patch.autoFollowActive === true) {
        manualPinRef.current = false;
      }
      try {
        const saved = await callTool<UiSettings>('app_save_settings', patch as Record<string, unknown>);
        if (saved) setSettings(saved);
      } catch {
        // Non-fatal
      }
    },
    [callTool, settings],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (showExport) return;
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        void refreshAll();
      } else if (e.key === '/') {
        e.preventDefault();
        setActiveTab('timeline');
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (e.key === ' ') {
        e.preventDefault();
        void persistSettings({ pollIntervalMs: settings.pollIntervalMs === 0 ? 2000 : 0 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [persistSettings, refreshAll, settings.pollIntervalMs, showExport]);

  const handleSelectSession = (id: string) => {
    const target = dashboard?.sessions.find((s) => s.id === id);
    manualPinRef.current = target ? target.activeAgentsCount === 0 : true;
    setSelectedId(id);
    setTraceLimit(60);
    setTrace(null);
    void refreshAll(id);
    if (activeTab === 'radar') setActiveTab('agents');
  };

  const handleInspectAgent = (node: AgentNode) => {
    setTraceFilter(node.isRoot ? 'orchestrator' : 'subagents');
    setTraceSearch(node.isRoot ? '' : node.role);
    setActiveTab('timeline');
  };

  const handleJumpToTimeline = (searchQuery?: string, onlyErrors?: boolean) => {
    setTraceFilter(onlyErrors ? 'errors' : 'all');
    setTraceSearch(searchQuery ?? '');
    setActiveTab('timeline');
  };

  const handleInspectAlert = (alert: SessionAlert) => {
    if (alert.kind === 'error_loop') {
      setTraceFilter('errors');
      setTraceSearch(alert.toolName ?? alert.agentLabel ?? '');
    } else if (alert.kind === 'stuck_tool') {
      setTraceFilter('tools');
      setTraceSearch(alert.toolName ?? '');
    }
    setActiveTab('timeline');
  };

  const handleGenerateExport = useCallback(
    async (format: ExportFormat, saveToDisk: boolean): Promise<ExportResult | null> => {
      if (!selectedId) return null;
      return callTool<ExportResult>('app_export_session', {
        conversationId: selectedId,
        format,
        saveToDisk,
      });
    },
    [callTool, selectedId],
  );

  const handleOpenInPane = useCallback(async (fileUri: string): Promise<boolean> => {
    const app = appRef.current;
    if (!app) return false;
    try {
      const requestCustom = app.request.bind(app) as unknown as (
        req: { method: string; params: Record<string, unknown> },
        schema: typeof ToggleAuxPaneResultSchema,
      ) => Promise<{ isError?: boolean }>;
      const res = await requestCustom(
        {
          method: 'com.google.antigravity/toggle-aux-pane',
          params: { tabType: 'fileView', uri: fileUri },
        },
        ToggleAuxPaneResultSchema,
      );
      return !res.isError;
    } catch {
      return false;
    }
  }, []);

  const handleAttachToChat = useCallback(async (result: ExportResult): Promise<boolean> => {
    const app = appRef.current;
    if (!app || !canUpdateModelContext) return false;
    try {
      await app.updateModelContext({
        content: [
          {
            type: 'text',
            text: result.content.slice(0, 60_000),
            _meta: {
              'com.google.antigravity/ui': {
                label: `Agent Lens: ${result.fileName}`,
              },
            },
          } as { type: 'text'; text: string },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }, [canUpdateModelContext]);

  const timelineSteps =
    trace && trace.conversationId === selectedId
      ? trace.steps
      : detail?.recentTimeline ?? [];
  const timelineTotal =
    trace && trace.conversationId === selectedId
      ? trace.total
      : detail?.totalTimelineSteps ?? timelineSteps.length;

  return (
    <div className="app-shell">
      <TopBar
        t={t}
        lang={lang}
        dashboard={dashboard}
        selectedId={selectedId}
        pollIntervalMs={settings.pollIntervalMs}
        isRefreshing={isRefreshing}
        hasSelectedSession={Boolean(detail)}
        showSettings={showSettings}
        autoFollowActive={settings.autoFollowActive}
        onSelectSession={handleSelectSession}
        onChangePollInterval={(ms) => void persistSettings({ pollIntervalMs: ms })}
        onRefresh={() => void refreshAll()}
        onToggleLang={() => void persistSettings({ locale: lang === 'fr' ? 'en' : 'fr' })}
        onOpenExport={() => setShowExport(true)}
        onToggleSettings={() => setShowSettings((v) => !v)}
      />

      {showSettings && (
        <SettingsPanel
          t={t}
          settings={settings}
          onChange={(patch) => void persistSettings(patch)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {errorMsg && (
        <div className="error-banner" role="alert">
          <span>
            <strong>{t.errorTitle}:</strong> {errorMsg}
          </span>
          <button type="button" className="btn" onClick={() => void refreshAll()}>
            {t.retry}
          </button>
        </div>
      )}

      {!dashboard && !errorMsg && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="skeleton" />
          <div className="skeleton" style={{ height: 140 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      )}

      {dashboard && dashboard.sessions.length === 0 && (
        <div className="empty-state">
          <div className="empty-title">{t.noSessions}</div>
          <div>{t.noSessionsHint}</div>
        </div>
      )}

      {dashboard && detail && (
        <>
          <AlertsBar
            t={t}
            alerts={detail.alerts}
            dismissedIds={dismissedAlertIds}
            onDismiss={(id) =>
              setDismissedAlertIds((prev) => {
                const next = new Set(prev);
                next.add(id);
                return next;
              })
            }
            onInspect={handleInspectAlert}
          />

          <OrchestratorCard t={t} lang={lang} detail={detail} />

          <nav className="tabs" role="tablist" aria-label="Agent Lens views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'agents'}
              className={`tab-btn ${activeTab === 'agents' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('agents')}
            >
              {t.tabAgents}
              <span className="tab-badge">{detail.summary.subagentCount + 1}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'swimlanes'}
              className={`tab-btn ${activeTab === 'swimlanes' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('swimlanes')}
            >
              {t.tabSwimlanes}
              <span className="tab-badge">{detail.swimlanes.lanes.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              className={`tab-btn ${activeTab === 'timeline' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('timeline')}
            >
              {t.tabTimeline}
              <span className="tab-badge">{detail.totalTimelineSteps}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'messages'}
              className={`tab-btn ${activeTab === 'messages' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('messages')}
            >
              {t.tabMessages}
              <span className="tab-badge">{detail.messages.length + detail.handoffs.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'radar'}
              className={`tab-btn ${activeTab === 'radar' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('radar')}
            >
              {t.tabRadar}
              <span className="tab-badge">{dashboard.sessions.length}</span>
            </button>
          </nav>

          {activeTab === 'agents' && (
            <div className="workspace-grid has-side">
              <AgentTree t={t} lang={lang} detail={detail} onInspectAgent={handleInspectAgent} />
              <TimelineView
                t={t}
                lang={lang}
                steps={timelineSteps.slice(0, 25)}
                total={timelineTotal}
                filter={traceFilter}
                search={traceSearch}
                showThinking={settings.showThinking}
                isLoading={isRefreshing}
                searchInputRef={searchInputRef}
                onFilterChange={(f) => {
                  setTraceFilter(f);
                  setActiveTab('timeline');
                }}
                onSearchChange={(q) => {
                  setTraceSearch(q);
                  setActiveTab('timeline');
                }}
                onToggleThinking={() => void persistSettings({ showThinking: !settings.showThinking })}
                onLoadMore={() => setActiveTab('timeline')}
              />
            </div>
          )}

          {activeTab === 'swimlanes' && (
            <SwimlanesView
              t={t}
              detail={detail}
              onJumpToTimeline={handleJumpToTimeline}
            />
          )}

          {activeTab === 'timeline' && (
            <TimelineView
              t={t}
              lang={lang}
              steps={timelineSteps}
              total={timelineTotal}
              filter={traceFilter}
              search={traceSearch}
              showThinking={settings.showThinking}
              isLoading={isRefreshing}
              searchInputRef={searchInputRef}
              onFilterChange={setTraceFilter}
              onSearchChange={setTraceSearch}
              onToggleThinking={() => void persistSettings({ showThinking: !settings.showThinking })}
              onLoadMore={() => setTraceLimit((n) => n + 60)}
            />
          )}

          {activeTab === 'messages' && <MessagesView t={t} lang={lang} detail={detail} />}

          {activeTab === 'radar' && (
            <GlobalRadar
              t={t}
              lang={lang}
              dashboard={dashboard}
              selectedId={selectedId}
              onSelectSession={handleSelectSession}
            />
          )}

          {showExport && (
            <ExportModal
              t={t}
              sessionTitle={detail.summary.title}
              canUpdateModelContext={canUpdateModelContext}
              onGenerate={handleGenerateExport}
              onOpenInPane={handleOpenInPane}
              onAttachToChat={handleAttachToChat}
              onClose={() => setShowExport(false)}
            />
          )}
        </>
      )}
    </div>
  );
};
