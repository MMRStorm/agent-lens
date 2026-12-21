export type Lang = 'fr' | 'en';

export interface Strings {
  brandSub: string;
  hooksLive: string;
  hooksFallback: string;
  hooksTipLive: string;
  hooksTipFallback: string;
  activeCount: (n: number) => string;
  selectSession: string;
  searchSessions: string;
  pause: string;
  resume: string;
  refresh: string;
  noSessions: string;
  noSessionsHint: string;
  errorTitle: string;
  retry: string;
  tabAgents: string;
  tabTimeline: string;
  tabMessages: string;
  tabRadar: string;
  orchTitle: string;
  orchSingle: string;
  orchPlanExec: string;
  phasePlanning: string;
  phaseExecuting: string;
  phaseReviewing: string;
  phaseSingle: string;
  planner: string;
  executor: string;
  subagents: string;
  inFlightNow: string;
  currentFocus: string;
  handoffs: string;
  noHandoffs: string;
  planPreview: string;
  closePreview: string;
  tokenBreakdown: string;
  cacheHit: string;
  totalTokens: string;
  checklistTitle: string;
  swarmPlanTitle: string;
  bgTasksTitle: string;
  noBgTasks: string;
  noSubagentsHint: string;
  filterAll: string;
  filterOrch: string;
  filterSub: string;
  filterTools: string;
  filterErrors: string;
  filterThinking: string;
  searchTimeline: string;
  loadMore: string;
  showThinking: string;
  emptyTimeline: string;
  messagesTitle: string;
  noMessages: string;
  handoffLogTitle: string;
  radarTitle: string;
  onlyActive: string;
  hookTickerTitle: string;
  noHookEvents: string;
  autoFollow: string;
  loading: string;
  statusThinking: string;
  statusTool: string;
  statusWaiting: string;
  statusIdle: string;
  statusError: string;
  statusCancelled: string;
  stepsShort: string;
  toolsShort: string;
  errorsShort: string;
  recentBadge: string;
  tabSwimlanes: string;
  swimlanesTitle: string;
  wallDuration: string;
  peakConcurrency: string;
  plannerTime: string;
  executorTime: string;
  subagentTime: string;
  zoomLabel: string;
  viewInTimeline: string;
  noSwimlanes: string;
  toolHotspotsTitle: string;
  noToolStats: string;
  avgDurShort: string;
  alertsLabel: (n: number) => string;
  inspectAlert: string;
  dismissAlert: string;
  settingsTitle: string;
  tokenBudgetLabel: string;
  budgetOff: string;
  errorLoopLabel: string;
  stuckToolLabel: string;
  exportBtn: string;
  exportTitle: string;
  exportSave: string;
  exportSaved: string;
  exportOpenPane: string;
  exportCopy: string;
  exportCopied: string;
  exportAttach: string;
  exportAttached: string;
  exportClose: string;
  exportGenerating: string;
  exportTruncated: string;
  autoFollowOn: string;
  expandDetails: string;
  collapseDetails: string;
}

const FR: Strings = {
  brandSub: 'Observabilité live',
  hooksLive: 'Hooks live',
  hooksFallback: 'Polling logs',
  hooksTipLive: 'Télémétrie temps réel via hooks de cycle de vie (outils en cours & timers exacts).',
  hooksTipFallback: 'En attente du prochain événement hook — lecture directe des transcripts en cours.',
  activeCount: (n) => (n === 0 ? 'Aucun actif' : n === 1 ? '1 actif' : `${n} actifs`),
  selectSession: 'Session',
  searchSessions: 'Rechercher une session…',
  pause: 'Pause',
  resume: 'Reprendre',
  refresh: 'Actualiser',
  noSessions: 'Aucune session détectée',
  noSessionsHint: 'Lancez une tâche dans Antigravity pour voir les agents et l’orchestrateur apparaître ici.',
  errorTitle: 'Actualisation interrompue',
  retry: 'Réessayer',
  tabAgents: 'Agents',
  tabTimeline: 'Timeline',
  tabMessages: 'Messages',
  tabRadar: 'Radar',
  orchTitle: 'Orchestrateur',
  orchSingle: 'Mode simple',
  orchPlanExec: 'Plan ↔ Execute',
  phasePlanning: 'Planification',
  phaseExecuting: 'Exécution',
  phaseReviewing: 'Revue de plan',
  phaseSingle: 'Agent unique',
  planner: 'Planner',
  executor: 'Executor',
  subagents: 'Sous-agents',
  inFlightNow: 'En cours d’exécution',
  currentFocus: 'Focus actuel',
  handoffs: 'Transitions',
  noHandoffs: 'Aucune transition Plan/Execute détectée sur cette session.',
  planPreview: 'Aperçu du plan transmis',
  closePreview: 'Fermer',
  tokenBreakdown: 'Tokens & Cache',
  cacheHit: 'cache',
  totalTokens: 'total',
  checklistTitle: 'Checklist en cours',
  swarmPlanTitle: 'Plan Swarm',
  bgTasksTitle: 'Tâches en arrière-plan',
  noBgTasks: 'Aucune tâche de fond',
  noSubagentsHint: 'Aucun sous-agent lancé dans cette session pour le moment.',
  filterAll: 'Tout',
  filterOrch: 'Orchestrateur',
  filterSub: 'Sous-agents',
  filterTools: 'Outils',
  filterErrors: 'Erreurs',
  filterThinking: 'Pensées',
  searchTimeline: 'Filtrer par outil, rôle, texte…',
  loadMore: 'Charger plus',
  showThinking: 'Afficher les pensées',
  emptyTimeline: 'Aucun événement ne correspond à ce filtre.',
  messagesTitle: 'Flux inter-agents',
  noMessages: 'Aucun message inter-agents pour cette session.',
  handoffLogTitle: 'Historique Plan ↔ Execute',
  radarTitle: 'Toutes les sessions récentes',
  onlyActive: 'Actives seulement',
  hookTickerTitle: 'Flux hooks temps réel',
  noHookEvents: 'Aucun événement hook reçu pour l’instant. Ils apparaîtront dès le prochain appel d’outil.',
  autoFollow: 'Suivre l’actif',
  loading: 'Connexion à Agent Lens…',
  statusThinking: 'Réflexion',
  statusTool: 'Outil actif',
  statusWaiting: 'En attente',
  statusIdle: 'Inactif',
  statusError: 'Erreur',
  statusCancelled: 'Annulé',
  stepsShort: 'étapes',
  toolsShort: 'outils',
  errorsShort: 'err.',
  recentBadge: 'ACTIF',
  tabSwimlanes: 'Gantt',
  swimlanesTitle: 'Swimlanes parallèles',
  wallDuration: 'Durée totale',
  peakConcurrency: 'Pic parallèle',
  plannerTime: 'Planner',
  executorTime: 'Executor',
  subagentTime: 'Sous-agents',
  zoomLabel: 'Zoom',
  viewInTimeline: 'Voir dans Timeline',
  noSwimlanes: 'Pas assez d’événements horodatés pour tracer les pistes.',
  toolHotspotsTitle: 'Outils les plus sollicités',
  noToolStats: 'Aucun appel d’outil enregistré.',
  avgDurShort: 'moy.',
  alertsLabel: (n) => (n === 1 ? '1 alerte' : `${n} alertes`),
  inspectAlert: 'Inspecter',
  dismissAlert: 'Ignorer',
  settingsTitle: 'Alertes & préférences',
  tokenBudgetLabel: 'Budget tokens (hors cache)',
  budgetOff: 'Désactivé',
  errorLoopLabel: 'Seuil boucle d’erreur',
  stuckToolLabel: 'Outil bloqué après',
  exportBtn: 'Export',
  exportTitle: 'Exporter la session',
  exportSave: 'Enregistrer',
  exportSaved: 'Fichier enregistré',
  exportOpenPane: 'Ouvrir dans le panneau',
  exportCopy: 'Copier',
  exportCopied: 'Copié !',
  exportAttach: 'Joindre au chat',
  exportAttached: 'Joint au contexte !',
  exportClose: 'Fermer',
  exportGenerating: 'Génération du rapport…',
  exportTruncated: 'Aperçu tronqué — enregistrez le fichier pour le rapport complet.',
  autoFollowOn: 'Suivi auto',
  expandDetails: 'Détails',
  collapseDetails: 'Réduire',
};

const EN: Strings = {
  brandSub: 'Live observability',
  hooksLive: 'Hooks live',
  hooksFallback: 'Log polling',
  hooksTipLive: 'Real-time lifecycle hook telemetry active (exact in-flight tools & timers).',
  hooksTipFallback: 'Waiting for next hook event — reading Antigravity transcripts directly.',
  activeCount: (n) => (n === 0 ? 'None active' : n === 1 ? '1 active' : `${n} active`),
  selectSession: 'Session',
  searchSessions: 'Search sessions…',
  pause: 'Pause',
  resume: 'Resume',
  refresh: 'Refresh',
  noSessions: 'No sessions found',
  noSessionsHint: 'Start a task in Antigravity to inspect agents and the orchestrator in real time.',
  errorTitle: 'Refresh interrupted',
  retry: 'Retry',
  tabAgents: 'Agents',
  tabTimeline: 'Timeline',
  tabMessages: 'Messages',
  tabRadar: 'Radar',
  orchTitle: 'Orchestrator',
  orchSingle: 'Single mode',
  orchPlanExec: 'Plan ↔ Execute',
  phasePlanning: 'Planning',
  phaseExecuting: 'Executing',
  phaseReviewing: 'Plan review',
  phaseSingle: 'Single agent',
  planner: 'Planner',
  executor: 'Executor',
  subagents: 'Subagents',
  inFlightNow: 'Running right now',
  currentFocus: 'Current focus',
  handoffs: 'Handoffs',
  noHandoffs: 'No Plan/Execute handoffs recorded in this session.',
  planPreview: 'Transferred plan excerpt',
  closePreview: 'Close',
  tokenBreakdown: 'Tokens & Cache',
  cacheHit: 'cache',
  totalTokens: 'total',
  checklistTitle: 'Live checklist',
  swarmPlanTitle: 'Swarm plan',
  bgTasksTitle: 'Background tasks',
  noBgTasks: 'No background tasks',
  noSubagentsHint: 'No subagents spawned in this session yet.',
  filterAll: 'All',
  filterOrch: 'Orchestrator',
  filterSub: 'Subagents',
  filterTools: 'Tools',
  filterErrors: 'Errors',
  filterThinking: 'Thinking',
  searchTimeline: 'Filter by tool, role, text…',
  loadMore: 'Load more',
  showThinking: 'Show thinking',
  emptyTimeline: 'No steps match this filter.',
  messagesTitle: 'Inter-agent messages',
  noMessages: 'No inter-agent messages in this session.',
  handoffLogTitle: 'Plan ↔ Execute handoffs',
  radarTitle: 'All recent sessions',
  onlyActive: 'Active only',
  hookTickerTitle: 'Live hook stream',
  noHookEvents: 'No hook events received yet. Events appear automatically on the next tool call.',
  autoFollow: 'Follow active',
  loading: 'Connecting to Agent Lens…',
  statusThinking: 'Thinking',
  statusTool: 'Running tool',
  statusWaiting: 'Waiting',
  statusIdle: 'Idle',
  statusError: 'Error',
  statusCancelled: 'Cancelled',
  stepsShort: 'steps',
  toolsShort: 'tools',
  errorsShort: 'err',
  recentBadge: 'LIVE',
  tabSwimlanes: 'Gantt',
  swimlanesTitle: 'Parallel swimlanes',
  wallDuration: 'Wall time',
  peakConcurrency: 'Peak parallel',
  plannerTime: 'Planner',
  executorTime: 'Executor',
  subagentTime: 'Subagents',
  zoomLabel: 'Zoom',
  viewInTimeline: 'View in Timeline',
  noSwimlanes: 'Not enough timestamped events to plot lanes yet.',
  toolHotspotsTitle: 'Tool hotspots',
  noToolStats: 'No tool calls recorded yet.',
  avgDurShort: 'avg',
  alertsLabel: (n) => (n === 1 ? '1 alert' : `${n} alerts`),
  inspectAlert: 'Inspect',
  dismissAlert: 'Dismiss',
  settingsTitle: 'Alerts & preferences',
  tokenBudgetLabel: 'Token budget (non-cached)',
  budgetOff: 'Off',
  errorLoopLabel: 'Error-loop threshold',
  stuckToolLabel: 'Stuck tool after',
  exportBtn: 'Export',
  exportTitle: 'Export session',
  exportSave: 'Save file',
  exportSaved: 'File saved',
  exportOpenPane: 'Open in side pane',
  exportCopy: 'Copy',
  exportCopied: 'Copied!',
  exportAttach: 'Attach to chat',
  exportAttached: 'Attached!',
  exportClose: 'Close',
  exportGenerating: 'Generating report…',
  exportTruncated: 'Preview truncated — save file for the full report.',
  autoFollowOn: 'Auto-follow',
  expandDetails: 'Details',
  collapseDetails: 'Collapse',
};

export function getStrings(lang: Lang): Strings {
  return lang === 'fr' ? FR : EN;
}

export function resolveLang(pref: 'auto' | 'fr' | 'en', hostLocale?: string): Lang {
  if (pref === 'fr' || pref === 'en') return pref;
  const loc = (hostLocale || (typeof navigator !== 'undefined' ? navigator.language : 'en')).toLowerCase();
  return loc.startsWith('fr') ? 'fr' : 'en';
}

export function formatRelativeTime(iso: string, lang: Lang): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 5) return lang === 'fr' ? 'à l’instant' : 'just now';
  if (diffSec < 60) return lang === 'fr' ? `il y a ${diffSec}s` : `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return lang === 'fr' ? `il y a ${min} min` : `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return lang === 'fr' ? `il y a ${hr}h` : `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return lang === 'fr' ? `il y a ${days}j` : `${days}d ago`;
}

export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function formatDuration(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}m${String(s).padStart(2, '0')}s`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
