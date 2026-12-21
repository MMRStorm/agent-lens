import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  DEFAULT_UI_SETTINGS,
  type AgentNode,
  type AgentTraceResponse,
  type DashboardSnapshot,
  type MonitorPayload,
  type SessionDetail,
  type UiSettings,
} from '../shared/types';
import { getStrings, resolveLang } from './i18n';
import { TopBar } from './components/TopBar';
import { OrchestratorCard } from './components/OrchestratorCard';
import { AgentTree } from './components/AgentTree';
import { TimelineView, type TraceFilter } from './components/TimelineView';
import { MessagesView } from './components/MessagesView';
import { GlobalRadar } from './components/GlobalRadar';

type TabId = 'agents' | 'timeline' | 'messages' | 'radar';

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

  const [connected, setConnected] = useState(false);
  const [hostLocale, setHostLocale] = useState<string | undefined>(undefined);
  const [dashboard, setDashboard] = useState<DashboardSnapshot | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [settings, setSettings] = useState<UiSettings>(DEFAULT_UI_SETTINGS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('agents');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

          const chosenId = targetId ?? selectedId ?? dash.sessions[0]?.id ?? null;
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
    [activeTab, callTool, loadTrace, selectedId, traceFilter, traceLimit, traceSearch],
  );

  // Initialize MCP App connection once
  useEffect(() => {
    const app = new McpApp({ name: 'Agent Lens', version: '1.0.0' }, {});
    appRef.current = app;

    // Register handlers BEFORE connect() so no notification is missed
    app.ontoolresult = (result) => {
      const payload = extractStructured<MonitorPayload>(result);
      if (payload?.dashboard) {
        setDashboard(payload.dashboard);
        setSettings(payload.settings ?? DEFAULT_UI_SETTINGS);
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

  // Fetch initial state once connected (in case opened without ontoolresult payload)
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
      try {
        await callTool<UiSettings>('app_save_settings', patch as Record<string, unknown>);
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
  }, [persistSettings, refreshAll, settings.pollIntervalMs]);

  const handleSelectSession = (id: string) => {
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
        localePref={settings.locale}
        dashboard={dashboard}
        selectedId={selectedId}
        pollIntervalMs={settings.pollIntervalMs}
        isRefreshing={isRefreshing}
        onSelectSession={handleSelectSession}
        onChangePollInterval={(ms) => void persistSettings({ pollIntervalMs: ms })}
        onRefresh={() => void refreshAll()}
        onToggleLang={() => void persistSettings({ locale: lang === 'fr' ? 'en' : 'fr' })}
      />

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
        </>
      )}
    </div>
  );
};
