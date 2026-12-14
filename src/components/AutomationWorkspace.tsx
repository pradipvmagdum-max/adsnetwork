import { useState, type FormEvent, type RefObject } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Code2,
  Crosshair,
  Globe,
  Layers,
  ListPlus,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  StepForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  AUTOMATION_MODES,
  normalizeHttpUrl,
  QUICK_PRESET_URLS,
} from '../data/releaseData';
import type {
  ActivityLogEntry,
  BrowserProfile,
  BrowserTab,
  EngineSettings,
  ModeId,
  NetworkGuardState,
  ProxyProtocol,
  ShizukuState,
  VpnRegionFilter,
} from '../types/autopilot';

interface AutomationWorkspaceProps {
  tabs: BrowserTab[];
  activeTabId: string;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  settings: EngineSettings;
  network: NetworkGuardState;
  shizuku: ShizukuState;
  isProcessingAll: boolean;
  isVerifyingVpn: boolean;
  isLoadingFreeProxies: boolean;
  processIndex: number;
  totalClicks: number;
  totalRefreshes: number;
  lastDelayMs: number | null;
  logs: ActivityLogEntry[];
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onAddTab: (url?: string) => void;
  onAddMultipleTabs: (count: number) => void;
  onRemoveMultipleTabs: (count: number) => void;
  onSetTabCount: (targetCount: number) => void;
  onOpenBulkModal: () => void;
  onNavigateActiveTab: (url: string) => void;
  onHistoryBack: () => void;
  onHistoryForward: () => void;
  onRefreshActiveTab: () => void;
  onSelectMode: (modeId: ModeId) => void;
  onUpdateSettings: (patch: Partial<EngineSettings>) => void;
  onStepEngine: () => void;
  onProcessAllTabs: () => void;
  onSmartClickNow: () => void;
  onScrollPageNow: () => void;
  onRunCustomJsNow: () => void;
  onDeadTunnelRecover: () => void;
  onOpenVpnView: () => void;
  onFetchFreeProxies: (regionOverride?: VpnRegionFilter) => void;
  onChangeRegionFilter: (region: VpnRegionFilter) => void;
  onQuickConnectProxy: (
    rawEndpoint: string,
    defaultProtocol: ProxyProtocol
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearLogs: () => void;
}

const LOG_FILTERS: ('All' | ActivityLogEntry['source'])[] = [
  'All',
  'Engine',
  'Tab',
  'Custom JS',
  'VPN',
  'Shizuku',
];

export function AutomationWorkspace({
  tabs,
  activeTabId,
  iframeRef,
  settings,
  network,
  shizuku,
  isProcessingAll,
  isVerifyingVpn,
  isLoadingFreeProxies,
  processIndex,
  totalClicks,
  totalRefreshes,
  lastDelayMs,
  logs,
  onSelectTab,
  onCloseTab,
  onAddTab,
  onAddMultipleTabs,
  onRemoveMultipleTabs,
  onSetTabCount,
  onOpenBulkModal,
  onNavigateActiveTab,
  onHistoryBack,
  onHistoryForward,
  onRefreshActiveTab,
  onSelectMode,
  onUpdateSettings,
  onStepEngine,
  onProcessAllTabs,
  onSmartClickNow,
  onScrollPageNow,
  onRunCustomJsNow,
  onDeadTunnelRecover,
  onOpenVpnView,
  onFetchFreeProxies,
  onChangeRegionFilter,
  onQuickConnectProxy,
  onClearLogs,
}: AutomationWorkspaceProps) {
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeMode =
    AUTOMATION_MODES.find((m) => m.id === settings.modeId) ?? AUTOMATION_MODES[0];

  const [urlDraft, setUrlDraft] = useState<string>(activeTab?.url ?? '');
  const [prevTrackKey, setPrevTrackKey] = useState<string>(
    `${activeTab?.id ?? ''}:${activeTab?.url ?? ''}`
  );
  const [logFilter, setLogFilter] = useState<'All' | ActivityLogEntry['source']>('All');
  const [showSettingsPanel, setShowSettingsPanel] = useState<boolean>(false);
  const [showQuickVpnBar, setShowQuickVpnBar] = useState<boolean>(false);
  const [quickProxyInput, setQuickProxyInput] = useState<string>('');
  const [quickProxyProtocol, setQuickProxyProtocol] = useState<ProxyProtocol>('socks5');
  const [quickProxyError, setQuickProxyError] = useState<string | null>(null);
  const [expandedBrowser, setExpandedBrowser] = useState<boolean>(false);
  const [customTabNum, setCustomTabNum] = useState<string>('5');

  const currentTrackKey = `${activeTab?.id ?? ''}:${activeTab?.url ?? ''}`;
  if (activeTab && currentTrackKey !== prevTrackKey) {
    setPrevTrackKey(currentTrackKey);
    setUrlDraft(activeTab.url);
  }

  function handleUrlSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const normalized = normalizeHttpUrl(urlDraft);
    if (!normalized) return;
    onNavigateActiveTab(normalized);
    setUrlDraft(normalized);
  }

  async function handleQuickProxySubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setQuickProxyError(null);
    const trimmed = quickProxyInput.trim();
    if (!trimmed) {
      setQuickProxyError('Enter a Residential VPN or Proxy endpoint (host:port:user:pass or socks5://...)');
      return;
    }
    const result = await onQuickConnectProxy(trimmed, quickProxyProtocol);
    if (!result.ok) {
      setQuickProxyError(result.error || 'Could not connect to that VPN / Proxy endpoint.');
    } else {
      setQuickProxyInput('');
      setQuickProxyError(null);
      setShowQuickVpnBar(false);
    }
  }

  const hasActiveProxy = network.proxies.some(
    (p) =>
      p.enabled &&
      p.health !== 'dead' &&
      (network.regionFilter === 'ALL' || p.country.toUpperCase() === network.regionFilter)
  );

  const canGoBack = Boolean(activeTab && activeTab.historyIndex > 0);
  const canGoForward = Boolean(
    activeTab && activeTab.historyIndex < activeTab.history.length - 1
  );

  const doneCount = tabs.filter((t) => t.processState === 'done').length;
  const filteredLogs =
    logFilter === 'All' ? logs : logs.filter((entry) => entry.source === logFilter);

  const browserHeightClass = expandedBrowser
    ? 'h-[calc(100vh-140px)] min-h-[700px]'
    : 'h-[calc(100vh-235px)] min-h-[600px]';

  return (
    <div className="w-full space-y-4 p-3 lg:p-5">
      {/* Compact Top Mode & Runtime Bar (hidden when browser is expanded) */}
      {!expandedBrowser ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Automation modes"
            className="flex flex-wrap gap-1 rounded-lg bg-[#F7F8FA] p-1"
          >
            {AUTOMATION_MODES.map((mode) => {
              const active = mode.id === settings.modeId;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectMode(mode.id)}
                  className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-white text-[#1D4ED8] shadow-xs ring-1 ring-[#CBD5E1]'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {mode.name}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#475569] tabular-nums">
            <span>
              Open Tabs: <strong className="text-[#1D4ED8]">{tabs.length}</strong>
            </span>
            <span>
              Clicks: <strong className="text-[#0F172A]">{totalClicks}</strong>
            </span>
            <span>
              Refreshes: <strong className="text-[#0F172A]">{totalRefreshes}</strong>
            </span>
            <span>
              Batch: <strong className="text-[#0F172A]">{doneCount}/{tabs.length}</strong>
            </span>
            <span>
              Dwell:{' '}
              <strong className="text-[#0F172A]">
                {lastDelayMs !== null ? `${lastDelayMs} ms` : `${settings.minDelayMs} ms`}
              </strong>
            </span>
            <span
              className={`font-semibold ${
                network.vpnState === 'verified'
                  ? 'text-[#15803D]'
                  : network.vpnState === 'dead_tunnel'
                    ? 'text-[#DC2626]'
                    : 'text-[#B45309]'
              }`}
            >
              {network.regionFilter === 'ALL'
                ? 'Geo-Lock: US · DE · CA'
                : `Geo-Lock: ${network.regionFilter} Only`}
            </span>
          </div>
        </div>
      ) : null}

      {/* Full-Width Live Multi-Tab Embedded Browser + Optional Collapsible Settings Panel */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
        {/* Browser occupies 100% width by default */}
        <div className="min-w-0 flex-1 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {/* Tab Strip + Live Open Tab Count & Custom Add/Remove Controls */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0] bg-[#F1F5F9] px-3 pt-2 pb-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
              {tabs.map((tab) => {
                const isSelected = tab.id === activeTab?.id;
                const stateTag =
                  tab.processState === 'processing'
                    ? 'Run'
                    : tab.processState === 'done'
                      ? 'Done'
                      : tab.status === 'error_disconnected' || tab.status === 'error_load'
                        ? 'Err'
                        : null;

                return (
                  <div
                    key={tab.id}
                    className={`inline-flex items-center rounded-lg border text-xs transition-colors shrink-0 ${
                      isSelected
                        ? 'border-[#CBD5E1] bg-white text-[#0F172A]'
                        : 'border-transparent bg-transparent text-[#475569] hover:bg-white/60 hover:text-[#0F172A]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTab(tab.id)}
                      className="flex min-h-[34px] max-w-[210px] items-center gap-1.5 px-2.5 py-1 font-medium text-left"
                    >
                      <Globe className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
                      <span className="truncate">{tab.title}</span>
                      {stateTag ? (
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            stateTag === 'Done'
                              ? 'text-[#15803D]'
                              : stateTag === 'Err'
                                ? 'text-[#DC2626]'
                                : 'text-[#1D4ED8]'
                          }`}
                        >
                          {stateTag}
                        </span>
                      ) : null}
                    </button>
                    <button
                      type="button"
                      aria-label={`Close ${tab.title}`}
                      onClick={() => onCloseTab(tab.id)}
                      className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded text-[#64748B] transition-colors hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                aria-label="Open new browser tab"
                onClick={() => onAddTab()}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-dashed border-[#94A3B8] text-[#334155] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Live Open Tab Counter + Custom Number Add / Remove / Set */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="inline-flex min-h-[32px] items-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 font-mono text-xs font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                {tabs.length} {tabs.length === 1 ? 'Tab' : 'Tabs'} Open
              </span>

              <div className="inline-flex items-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-white">
                <label htmlFor="custom-tab-count-input" className="sr-only">
                  Custom number of tabs
                </label>
                <input
                  id="custom-tab-count-input"
                  type="number"
                  min={1}
                  max={50}
                  value={customTabNum}
                  onChange={(e) => setCustomTabNum(e.target.value)}
                  className="h-8 w-14 border-r border-[#E2E8F0] bg-[#F7F8FA] px-2 text-center font-mono text-xs font-semibold text-[#0F172A] tabular-nums focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  title="Add this many tabs"
                  onClick={() => {
                    const n = Math.max(1, Math.min(50, Number(customTabNum) || 1));
                    onAddMultipleTabs(n);
                  }}
                  className="inline-flex h-8 items-center gap-1 border-r border-[#E2E8F0] px-2 text-[11px] font-semibold text-[#15803D] whitespace-nowrap hover:bg-[#F0FDF4]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Add</span>
                </button>
                <button
                  type="button"
                  title="Remove this many tabs"
                  disabled={tabs.length === 0}
                  onClick={() => {
                    const n = Math.max(1, Math.min(50, Number(customTabNum) || 1));
                    onRemoveMultipleTabs(n);
                  }}
                  className="inline-flex h-8 items-center gap-1 border-r border-[#E2E8F0] px-2 text-[11px] font-semibold text-[#DC2626] whitespace-nowrap hover:bg-[#FEF2F2] disabled:opacity-40"
                >
                  <Minus className="h-3 w-3" aria-hidden="true" />
                  <span>Remove</span>
                </button>
                <button
                  type="button"
                  title="Set exact total open tabs to this number"
                  onClick={() => {
                    const n = Math.max(1, Math.min(50, Number(customTabNum) || 1));
                    onSetTabCount(n);
                  }}
                  className="inline-flex h-8 items-center px-2.5 text-[11px] font-semibold text-[#1D4ED8] whitespace-nowrap hover:bg-[#EFF6FF]"
                >
                  Set
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenBulkModal}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-[#F7F8FA]"
              >
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bulk URLs</span>
              </button>
            </div>
          </div>

          {/* Browser Navigation & Address Bar */}
          <form
            onSubmit={handleUrlSubmit}
            className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0] bg-white px-3 py-2"
          >
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Back"
                disabled={!canGoBack}
                onClick={onHistoryBack}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F7F8FA] disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Forward"
                disabled={!canGoForward}
                onClick={onHistoryForward}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F7F8FA] disabled:opacity-40"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Accurate URL refresh"
                onClick={onRefreshActiveTab}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F7F8FA]"
              >
                <RefreshCw
                  className={`h-4 w-4 ${activeTab?.status === 'loading' ? 'animate-spin text-[#1D4ED8]' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            <label htmlFor="browser-url-bar" className="sr-only">
              Browser address bar
            </label>
            <input
              id="browser-url-bar"
              type="text"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              placeholder="https://tinyurl.com/2dvdej2a"
              className="min-h-[38px] min-w-[220px] flex-1 rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-1.5 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            />

            <button
              type="submit"
              className="inline-flex min-h-[38px] items-center rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:bg-[#1E293B]"
            >
              Go
            </button>

            {/* Quick US / DE / CA Geo-Lock VPN toggle */}
            <button
              type="button"
              aria-pressed={showQuickVpnBar}
              onClick={() => setShowQuickVpnBar((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                hasActiveProxy
                  ? 'border-[#86EFAC] bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7]'
                  : showQuickVpnBar
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#FCD34D] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]'
              }`}
            >
              {hasActiveProxy ? (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{hasActiveProxy ? 'US/DE/CA VPN' : 'Connect VPN'}</span>
            </button>

            {/* Strict Country Filter (USA, Germany & Canada ONLY) */}
            <label htmlFor="browser-region-filter" className="sr-only">
              VPN location filter
            </label>
            <select
              id="browser-region-filter"
              value={network.regionFilter}
              onChange={(e) => onChangeRegionFilter(e.target.value as VpnRegionFilter)}
              className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 font-mono text-xs font-semibold text-[#0F172A] shrink-0 hover:bg-white focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            >
              <option value="ALL">US · DE · CA</option>
              <option value="US">USA Only</option>
              <option value="DE">Germany Only</option>
              <option value="CA">Canada Only</option>
            </select>

            {/* Desktop / Mobile toggle */}
            <div className="flex items-center rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] p-0.5 shrink-0">
              <button
                type="button"
                aria-label="Full desktop browser width"
                onClick={() => onUpdateSettings({ viewportMode: 'desktop' })}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md ${
                  settings.viewportMode === 'desktop'
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Mobile Android width"
                onClick={() => onUpdateSettings({ viewportMode: 'mobile' })}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md ${
                  settings.viewportMode === 'mobile'
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Expand height & Settings drawer toggles */}
            <button
              type="button"
              aria-label={expandedBrowser ? 'Restore browser height' : 'Expand browser viewport'}
              onClick={() => setExpandedBrowser((prev) => !prev)}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                expandedBrowser
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F7F8FA]'
              }`}
            >
              {expandedBrowser ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              aria-pressed={showSettingsPanel}
              onClick={() => setShowSettingsPanel((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                showSettingsPanel
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F7F8FA]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </button>
          </form>

          {/* Inline Quick Residential VPN / Proxy Connect Bar */}
          {showQuickVpnBar ? (
            <div className="border-b border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2.5">
              <form
                onSubmit={(e) => void handleQuickProxySubmit(e)}
                className="flex flex-wrap items-center gap-2"
              >
                <span className="text-xs font-semibold text-[#1E3A8A] whitespace-nowrap">
                  Residential VPN / Proxy:
                </span>
                <select
                  aria-label="Quick VPN proxy protocol"
                  value={quickProxyProtocol}
                  onChange={(e) => setQuickProxyProtocol(e.target.value as ProxyProtocol)}
                  className="min-h-[34px] rounded-lg border border-[#BFDBFE] bg-white px-2.5 font-mono text-xs text-[#0F172A]"
                >
                  <option value="socks5">SOCKS5</option>
                  <option value="http">HTTP</option>
                  <option value="https">HTTPS</option>
                </select>
                <input
                  type="text"
                  value={quickProxyInput}
                  onChange={(e) => setQuickProxyInput(e.target.value)}
                  placeholder="socks5://user:pass@res-gateway:1080 or host:port:user:pass"
                  className="min-h-[34px] min-w-[240px] flex-1 rounded-lg border border-[#BFDBFE] bg-white px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isVerifyingVpn}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isVerifyingVpn ? 'Verifying...' : 'Connect & Reload'}</span>
                </button>
                <button
                  type="button"
                  disabled={isLoadingFreeProxies}
                  onClick={() => onFetchFreeProxies()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E293B] disabled:opacity-60"
                >
                  <Globe
                    className={`h-3.5 w-3.5 ${isLoadingFreeProxies ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isLoadingFreeProxies ? 'Scanning US/DE/CA...' : 'Auto-Add US/DE/CA VPN'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenVpnView}
                  className="inline-flex min-h-[34px] items-center rounded-lg border border-[#93C5FD] bg-white px-2.5 py-1 text-xs font-semibold text-[#1E3A8A] whitespace-nowrap hover:bg-[#DBEAFE]"
                >
                  VPN Pool ({network.proxies.length})
                </button>
              </form>
              {quickProxyError ? (
                <p className="mt-1.5 font-mono text-[11px] text-[#DC2626]">{quickProxyError}</p>
              ) : (
                <p className="mt-1 font-mono text-[11px] text-[#1E40AF]">
                  Active route: {network.tunnelInterface} · Egress IP: {network.egressIp}
                  {network.latencyMs !== null ? ` (${network.latencyMs} ms)` : ''}
                </p>
              )}
            </div>
          ) : null}

          {/* Quick Sites + Live Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F7F8FA] px-3 py-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_PRESET_URLS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => onAddTab(preset.url)}
                  className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-[#334155] whitespace-nowrap hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onStepEngine}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <StepForward className="h-3 w-3" aria-hidden="true" />
                <span>Step</span>
              </button>
              <button
                type="button"
                onClick={onSmartClickNow}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <Crosshair className="h-3 w-3" aria-hidden="true" />
                <span>Smart Click</span>
              </button>
              <button
                type="button"
                onClick={onScrollPageNow}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <ArrowDown className="h-3 w-3" aria-hidden="true" />
                <span>Scroll</span>
              </button>
              <button
                type="button"
                onClick={onRunCustomJsNow}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] whitespace-nowrap hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <Code2 className="h-3 w-3" aria-hidden="true" />
                <span>Run JS</span>
              </button>
              <button
                type="button"
                onClick={onProcessAllTabs}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap ${
                  isProcessingAll
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                    : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                }`}
              >
                <Layers className="h-3 w-3" aria-hidden="true" />
                <span>{isProcessingAll ? 'Stop All' : 'Process All'}</span>
              </button>
            </div>
          </div>

          {isProcessingAll ? (
            <div className="flex items-center justify-between gap-4 border-b border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2 text-xs text-[#1E3A8A]">
              <span className="font-medium">
                Processing all open browser tabs — Tab {Math.min(processIndex + 1, tabs.length)} of{' '}
                {tabs.length} ({activeTab?.title ?? 'Loading'})
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {tabs.length > 0 ? Math.round(((processIndex + 1) / tabs.length) * 100) : 0}%
              </span>
            </div>
          ) : null}

          {/* Full-Width Tall Browser Viewport */}
          {activeTab ? (
            <div className="bg-[#E2E8F0]/50">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-3 py-1.5 font-mono text-[11px] text-[#64748B] tabular-nums">
                <div className="flex flex-wrap items-center gap-x-2">
                  <span className="font-semibold text-[#0F172A]">
                    {activeTab.status === 'loading'
                      ? 'Loading...'
                      : activeTab.httpStatus
                        ? `HTTP ${activeTab.httpStatus}`
                        : 'Ready'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="max-w-[260px] truncate">{activeTab.canonicalUrl}</span>
                  <span aria-hidden="true">·</span>
                  <span>Targets: {activeTab.targetCount}</span>
                  <span aria-hidden="true">·</span>
                  <span>Scroll: {activeTab.scrollPercent}%</span>
                </div>
                <div className="flex items-center gap-2">
                  {activeTab.lastClickedLabel ? (
                    <span className="max-w-[180px] truncate text-[#1D4ED8]">
                      Click: {activeTab.lastClickedLabel}
                    </span>
                  ) : null}
                  <span className="text-[#475569]">
                    Route: {activeTab.routedViaLabel || 'US · DE · CA VPN'}
                  </span>
                </div>
              </div>

              {activeTab.status === 'error_disconnected' ? (
                <div
                  className={`flex flex-col items-center justify-center bg-[#FEF2F2] px-6 py-12 text-center ${browserHeightClass}`}
                >
                  <AlertTriangle className="h-8 w-8 text-[#DC2626]" aria-hidden="true" />
                  <p className="mt-3 font-mono text-sm font-semibold text-[#991B1B]">
                    ERR_INTERNET_DISCONNECTED
                  </p>
                  <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#7F1D1D]">
                    {activeTab.errorMessage ||
                      `US/DE/CA VPN tunnel dropped for ${activeTab.url}. Run Cleanup or scan fresh USA, Germany & Canada VPN proxies.`}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={onDeadTunnelRecover}
                      className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#DC2626] px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#B91C1C]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cleanup &amp; Rotate Proxy</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingFreeProxies}
                      onClick={() => onFetchFreeProxies()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E293B] disabled:opacity-60"
                    >
                      <Globe
                        className={`h-3.5 w-3.5 ${isLoadingFreeProxies ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>
                        {isLoadingFreeProxies ? 'Scanning US/DE/CA...' : 'Scan US/DE/CA VPNs'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenVpnView}
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-[#F7F8FA]"
                    >
                      Open VPN Pool ({network.proxies.length})
                    </button>
                  </div>
                </div>
              ) : activeTab.status === 'error_load' ? (
                <div
                  className={`flex flex-col items-center justify-center bg-white px-6 py-12 text-center ${browserHeightClass}`}
                >
                  <AlertTriangle className="h-7 w-7 text-[#B45309]" aria-hidden="true" />
                  <p className="mt-3 font-display text-base font-semibold text-[#0F172A]">
                    Could not load {activeTab.entryUrl || activeTab.url}
                  </p>
                  <p className="mt-1 max-w-md font-mono text-xs text-[#64748B]">
                    {activeTab.errorMessage ||
                      'US/DE/CA VPN proxy timed out or rejected the connection. Rotate to another USA, Germany, or Canada node.'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={onRefreshActiveTab}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E40AF]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Rotate US/DE/CA Proxy</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingFreeProxies}
                      onClick={() => onFetchFreeProxies()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E293B] disabled:opacity-60"
                    >
                      <Globe
                        className={`h-3.5 w-3.5 ${isLoadingFreeProxies ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>
                        {isLoadingFreeProxies ? 'Scanning US/DE/CA...' : 'Scan US/DE/CA VPNs'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuickVpnBar(true)}
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-[#F7F8FA]"
                    >
                      Connect Custom US/DE/CA VPN
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`flex justify-center ${
                    settings.viewportMode === 'mobile' ? 'py-4' : ''
                  }`}
                >
                  <div
                    className={`relative bg-white ${
                      settings.viewportMode === 'mobile'
                        ? `${browserHeightClass} w-[412px] max-w-full overflow-hidden rounded-2xl border-2 border-[#334155] shadow-md`
                        : `${browserHeightClass} w-full`
                    }`}
                  >
                    {activeTab.status === 'loading' ? (
                      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-white/85">
                        <RefreshCw
                          className="h-6 w-6 animate-spin text-[#1D4ED8]"
                          aria-hidden="true"
                        />
                        <p className="mt-2 font-mono text-xs text-[#334155]">
                          {isLoadingFreeProxies && !hasActiveProxy
                            ? 'Connecting verified USA / Germany / Canada VPN...'
                            : `Loading ${activeTab.url} via US/DE/CA VPN...`}
                        </p>
                      </div>
                    ) : null}

                    {activeTab.emptyBody && activeTab.status === 'ready' ? (
                      <div className="flex h-full w-full flex-col items-center justify-center overflow-y-auto bg-[#F8FAFC] px-6 py-10">
                        <div className="w-full max-w-xl rounded-xl border border-[#CBD5E1] bg-white p-6">
                          <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
                              <Shield className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3 className="font-display text-base font-semibold text-[#0F172A]">
                                Target returned 0 bytes on this US/DE/CA node
                              </h3>
                              <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                                Direct egress is locked off so traffic stays strictly inside USA
                                (US), Germany (DE), or Canada (CA). Rotate to another verified
                                US/DE/CA IP or connect a Residential US/DE/CA proxy below.
                              </p>
                            </div>
                          </div>

                          <div className="mt-4 space-y-1.5 rounded-lg border border-[#E2E8F0] bg-[#F7F8FA] px-3.5 py-2.5 font-mono text-[11px] text-[#334155]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#64748B]">Entry URL</span>
                              <span className="truncate font-semibold text-[#0F172A]">
                                {activeTab.entryUrl}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#64748B]">
                                Resolved ({activeTab.redirectHops ?? 0}{' '}
                                {(activeTab.redirectHops ?? 0) === 1 ? 'hop' : 'hops'})
                              </span>
                              <span className="truncate text-[#1D4ED8]">
                                {activeTab.canonicalUrl}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#64748B]">Route / Response</span>
                              <span className="tabular-nums">
                                {activeTab.routedViaLabel || 'US/DE/CA VPN'} · HTTP{' '}
                                {activeTab.httpStatus ?? 200} (empty body)
                              </span>
                            </div>
                          </div>

                          <form
                            onSubmit={(e) => void handleQuickProxySubmit(e)}
                            className="mt-4 space-y-2.5"
                          >
                            <label
                              htmlFor="empty-body-vpn-input"
                              className="block text-xs font-semibold text-[#0F172A]"
                            >
                              Quick Connect USA / Germany / Canada Residential VPN
                            </label>
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <select
                                aria-label="VPN proxy protocol"
                                value={quickProxyProtocol}
                                onChange={(e) =>
                                  setQuickProxyProtocol(e.target.value as ProxyProtocol)
                                }
                                className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 font-mono text-xs text-[#0F172A]"
                              >
                                <option value="socks5">SOCKS5</option>
                                <option value="http">HTTP</option>
                                <option value="https">HTTPS</option>
                              </select>
                              <input
                                id="empty-body-vpn-input"
                                type="text"
                                value={quickProxyInput}
                                onChange={(e) => setQuickProxyInput(e.target.value)}
                                placeholder="socks5://user:pass@us-res-host:1080 or host:port:user:pass"
                                className="min-h-[38px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
                              />
                            </div>

                            {quickProxyError ? (
                              <p className="font-mono text-[11px] text-[#DC2626]">
                                {quickProxyError}
                              </p>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={onRefreshActiveTab}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E40AF]"
                              >
                                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Rotate US/DE/CA Proxy</span>
                              </button>
                              <button
                                type="button"
                                disabled={isLoadingFreeProxies}
                                onClick={() => onFetchFreeProxies()}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E293B] disabled:opacity-60"
                              >
                                <Globe
                                  className={`h-3.5 w-3.5 ${isLoadingFreeProxies ? 'animate-spin' : ''}`}
                                  aria-hidden="true"
                                />
                                <span>
                                  {isLoadingFreeProxies
                                    ? 'Testing US/DE/CA VPNs...'
                                    : 'Scan Fresh US/DE/CA VPNs'}
                                </span>
                              </button>
                              <button
                                type="submit"
                                disabled={isVerifyingVpn}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-[#F7F8FA] disabled:opacity-60"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {isVerifyingVpn ? 'Verifying...' : 'Connect Custom VPN'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={onOpenVpnView}
                                className="inline-flex min-h-[38px] items-center rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#334155] whitespace-nowrap hover:bg-[#F7F8FA] hover:text-[#0F172A]"
                              >
                                VPN Pool ({network.proxies.length})
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    ) : (
                      <iframe
                        key={`${activeTab.id}-${activeTab.reloadKey}`}
                        ref={iframeRef}
                        title={`AutoPilot browser tab: ${activeTab.title}`}
                        sandbox="allow-scripts allow-forms allow-popups"
                        scrolling="yes"
                        srcDoc={
                          activeTab.htmlContent ||
                          `<!doctype html><html><body style="font-family:sans-serif;padding:32px;color:#475569;font-size:14px;">Connecting USA / Germany / Canada VPN for ${activeTab.url}...</body></html>`
                        }
                        className="block h-full w-full border-0 bg-white"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex min-h-[420px] flex-col items-center justify-center p-10 text-center">
              <p className="text-sm font-semibold text-[#0F172A]">No browser tabs open</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onAddTab('https://tinyurl.com/2dvdej2a')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open tinyurl.com/2dvdej2a</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenBulkModal}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F7F8FA]"
                >
                  <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bulk Open URLs</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Settings Drawer (only occupies width when opened!) */}
        {showSettingsPanel ? (
          <aside className="w-full shrink-0 rounded-xl border border-[#E2E8F0] bg-white p-5 xl:w-[340px]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                  Engine &amp; Browser Settings
                </h2>
                <p className="text-[11px] text-[#64748B]">Mode: {activeMode.name}</p>
              </div>
              <button
                type="button"
                aria-label="Close settings panel"
                onClick={() => setShowSettingsPanel(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              {[
                {
                  key: 'smartAutoClick' as const,
                  label: 'Smart Auto-Click (All Modes)',
                  value: settings.smartAutoClick,
                },
                {
                  key: 'followSmartClickLinks' as const,
                  label: 'Follow clicked links',
                  value: settings.followSmartClickLinks,
                },
                {
                  key: 'humanLikeTiming' as const,
                  label: 'Human-like timing curves',
                  value: settings.humanLikeTiming,
                },
                {
                  key: 'accurateUrlRefresh' as const,
                  label: 'Accurate URL refresh',
                  value: settings.accurateUrlRefresh,
                },
                {
                  key: 'duplicateTabGuard' as const,
                  label: 'Duplicate tab guard',
                  value: settings.duplicateTabGuard,
                },
                {
                  key: 'requireLiveVpn' as const,
                  label: 'Require Live VPN gate',
                  value: settings.requireLiveVpn,
                },
              ].map((toggle) => (
                <div
                  key={toggle.key}
                  className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] pb-2.5 last:border-b-0 last:pb-0"
                >
                  <span className="text-xs font-medium text-[#0F172A]">{toggle.label}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={toggle.value}
                    aria-label={toggle.label}
                    onClick={() => onUpdateSettings({ [toggle.key]: !toggle.value })}
                    className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors ${
                      toggle.value ? 'bg-[#1D4ED8]' : 'bg-[#CBD5E1]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                        toggle.value ? 'translate-x-5.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-3 border-t border-[#E2E8F0] pt-4">
              <div>
                <label
                  htmlFor="target-selector-input"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Smart Auto-Click CSS Selector
                </label>
                <input
                  id="target-selector-input"
                  type="text"
                  value={settings.targetSelector}
                  onChange={(e) => onUpdateSettings({ targetSelector: e.target.value })}
                  className="mt-1 min-h-[36px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 font-mono text-xs text-[#0F172A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="min-delay-input"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Min dwell (ms)
                  </label>
                  <input
                    id="min-delay-input"
                    type="number"
                    min={400}
                    max={8000}
                    step={100}
                    value={settings.minDelayMs}
                    onChange={(e) => {
                      const val = Math.max(400, Number(e.target.value) || 400);
                      onUpdateSettings({
                        minDelayMs: val,
                        maxDelayMs: Math.max(val + 200, settings.maxDelayMs),
                      });
                    }}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 font-mono text-xs text-[#0F172A] tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="max-delay-input"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Max dwell (ms)
                  </label>
                  <input
                    id="max-delay-input"
                    type="number"
                    min={600}
                    max={12000}
                    step={100}
                    value={settings.maxDelayMs}
                    onChange={(e) => {
                      const val = Math.max(
                        settings.minDelayMs + 200,
                        Number(e.target.value) || 1000
                      );
                      onUpdateSettings({ maxDelayMs: val });
                    }}
                    className="mt-1 min-h-[36px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 font-mono text-xs text-[#0F172A] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="browser-profile-select"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Browser User-Agent
                </label>
                <select
                  id="browser-profile-select"
                  value={settings.browserProfile}
                  onChange={(e) =>
                    onUpdateSettings({ browserProfile: e.target.value as BrowserProfile })
                  }
                  className="mt-1 min-h-[36px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 text-xs text-[#0F172A]"
                >
                  <option value="Chromium Mobile 134">Chromium Mobile 134 (Android 14)</option>
                  <option value="Android WebView 134">Android WebView 134 (Shizuku)</option>
                  <option value="Desktop Linux Chrome">Desktop Linux Chrome 134</option>
                </select>
              </div>

              <div className="pt-1 font-mono text-[11px] text-[#64748B]">
                Device: {shizuku.deviceEnv}
              </div>
            </div>
          </aside>
        ) : null}
      </div>

      {/* Live Browser & Engine Log below the full-width browser */}
      {!expandedBrowser ? (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="mr-2 font-display text-sm font-semibold text-[#0F172A]">
                Live Activity Log
              </h3>
              {LOG_FILTERS.map((source) => (
                <button
                  key={source}
                  type="button"
                  onClick={() => setLogFilter(source)}
                  className={`min-h-[28px] rounded-md px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${
                    logFilter === source
                      ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {source}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[#64748B] hover:bg-[#F7F8FA] hover:text-[#0F172A]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#64748B]">
              No events recorded yet.
            </div>
          ) : (
            <div className="max-h-[200px] overflow-y-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F7F8FA] text-[#64748B]">
                  <tr>
                    <th className="px-4 py-2 font-medium">Time</th>
                    <th className="px-4 py-2 font-medium">Module</th>
                    <th className="px-4 py-2 font-medium">Event</th>
                    <th className="px-4 py-2 text-right font-medium">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredLogs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#F7F8FA]">
                      <td className="px-4 py-2 font-mono text-[11px] text-[#64748B] whitespace-nowrap tabular-nums">
                        {entry.timestamp}
                      </td>
                      <td className="px-4 py-2 font-medium text-[#334155] whitespace-nowrap">
                        {entry.source}
                      </td>
                      <td className="px-4 py-2 text-[#0F172A]">{entry.message}</td>
                      <td
                        className={`px-4 py-2 text-right font-mono text-[11px] font-semibold whitespace-nowrap ${
                          entry.outcome === 'ok'
                            ? 'text-[#15803D]'
                            : entry.outcome === 'warn'
                              ? 'text-[#B45309]'
                              : 'text-[#DC2626]'
                        }`}
                      >
                        {entry.outcome === 'ok'
                          ? 'OK'
                          : entry.outcome === 'warn'
                            ? 'WARN'
                            : 'ERROR'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
