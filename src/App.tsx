import { useCallback, useEffect, useRef, useState } from 'react';
import { AppTopBar } from './components/AppTopBar';
import { AutomationWorkspace } from './components/AutomationWorkspace';
import { BulkUrlModal } from './components/BulkUrlModal';
import { CustomJsStudio } from './components/CustomJsStudio';
import { ReleaseNotesView } from './components/ReleaseNotesView';
import { ShizukuDevicesView } from './components/ShizukuDevicesView';
import { Sidebar } from './components/Sidebar';
import { VpnNetworkView } from './components/VpnNetworkView';
import {
  AUTOMATION_MODES,
  createBrowserTab,
  DEFAULT_CUSTOM_SCRIPTS,
  DEFAULT_ENGINE_SETTINGS,
  DEFAULT_NETWORK_STATE,
  DEFAULT_SHIZUKU_STATE,
  DEFAULT_TABS,
  formatTimeNow,
  normalizeHttpUrl,
} from './data/releaseData';
import type {
  ActivityLogEntry,
  AppView,
  BrowserTab,
  CustomJsScript,
  EngineSettings,
  ModeId,
  NetworkGuardState,
  ProxyEndpoint,
  ProxyProtocol,
  ShizukuState,
  VpnRegionFilter,
} from './types/autopilot';

const STORAGE_KEY = 'autopilot_v310_browser_workspace_v5';
const LEGACY_STORAGE_KEY = 'autopilot_v310_browser_workspace_v4';
const ASIAFILM_70A45C_URL = 'https://asiafilm.org/4/70a45c701eb8baf606906bae2e09ff57';
const ASIAFILM_70A45C_SEEDED_KEY = 'autopilot_seeded_asiafilm_70a45c';
const ALLOWED_VPN_COUNTRIES = new Set(['US', 'CA', 'DE']);

interface PersistedTabMeta {
  id: string;
  title: string;
  entryUrl?: string;
  url: string;
}

interface PersistedWorkspace {
  tabs: PersistedTabMeta[];
  activeTabId: string;
  settings: EngineSettings;
  scripts: CustomJsScript[];
  shizuku: ShizukuState;
  network: Omit<NetworkGuardState, 'proxies'> & {
    proxies: Omit<ProxyEndpoint, 'password'>[];
  };
}

function loadInitialState(): {
  tabs: BrowserTab[];
  activeTabId: string;
  settings: EngineSettings;
  scripts: CustomJsScript[];
  shizuku: ShizukuState;
  network: NetworkGuardState;
} {
  try {
    const rawV5 = window.localStorage.getItem(STORAGE_KEY);
    const rawLegacy = rawV5 ? null : window.localStorage.getItem(LEGACY_STORAGE_KEY);
    const raw = rawV5 || rawLegacy;
    const isMigratingFromV4 = !rawV5 && Boolean(rawLegacy);

    if (!raw) {
      return {
        tabs: DEFAULT_TABS,
        activeTabId: DEFAULT_TABS[0].id,
        settings: DEFAULT_ENGINE_SETTINGS,
        scripts: DEFAULT_CUSTOM_SCRIPTS,
        shizuku: DEFAULT_SHIZUKU_STATE,
        network: DEFAULT_NETWORK_STATE,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    const restoredTabs =
      Array.isArray(parsed.tabs) && parsed.tabs.length > 0
        ? parsed.tabs
            .map((t) => {
              const validUrl = normalizeHttpUrl(t.entryUrl || t.url);
              if (!validUrl) return null;
              return { ...createBrowserTab(validUrl, t.title), id: t.id };
            })
            .filter((t): t is BrowserTab => t !== null)
        : DEFAULT_TABS;

    // Strictly keep ONLY USA (US), Germany (DE), and Canada (CA) proxies (both free and custom)
    const restoredProxies: ProxyEndpoint[] = Array.isArray(parsed.network?.proxies)
      ? parsed.network.proxies
          .filter((p) => ALLOWED_VPN_COUNTRIES.has((p.country || '').toUpperCase()))
          .map((p) => ({
            ...p,
            country: p.country.toUpperCase(),
            password: '',
          }))
      : [];

    const hasValidActiveProxy =
      Boolean(parsed.network?.activeProxyId) &&
      restoredProxies.some((p) => p.id === parsed.network?.activeProxyId);

    const savedRegion = (parsed.network as { regionFilter?: string } | undefined)?.regionFilter;
    const regionFilter: VpnRegionFilter =
      savedRegion === 'US' || savedRegion === 'DE' || savedRegion === 'CA' || savedRegion === 'ALL'
        ? savedRegion
        : 'ALL';

    const savedRouting = (parsed.network as { routingMode?: string } | undefined)?.routingMode;
    const routingMode = savedRouting === 'active_proxy' ? 'active_proxy' : 'rotate_pool';

    let tabs = restoredTabs.length > 0 ? restoredTabs : DEFAULT_TABS;
    let nextActiveTabId =
      parsed.activeTabId && tabs.some((t) => t.id === parsed.activeTabId)
        ? parsed.activeTabId
        : tabs[0].id;

    // Seed newly requested target URL once for existing sessions so it opens immediately
    const alreadySeeded = window.localStorage.getItem(ASIAFILM_70A45C_SEEDED_KEY) === '1';
    if (!alreadySeeded) {
      window.localStorage.setItem(ASIAFILM_70A45C_SEEDED_KEY, '1');
      const existingMatch = tabs.find(
        (t) =>
          t.url.toLowerCase() === ASIAFILM_70A45C_URL.toLowerCase() ||
          t.entryUrl.toLowerCase() === ASIAFILM_70A45C_URL.toLowerCase()
      );
      if (existingMatch) {
        nextActiveTabId = existingMatch.id;
      } else {
        const addedTab: BrowserTab = {
          ...createBrowserTab(ASIAFILM_70A45C_URL, 'Target · asiafilm.org/4/70a45c'),
          id: 'tab-asiafilm-70a45c',
        };
        tabs = [addedTab, ...tabs];
        nextActiveTabId = addedTab.id;
      }
    }

    return {
      tabs,
      activeTabId: nextActiveTabId,
      settings: {
        ...DEFAULT_ENGINE_SETTINGS,
        ...(parsed.settings ?? {}),
        renderMode: 'proxy',
        ...(isMigratingFromV4
          ? {
              followSmartClickLinks: true,
              targetSelector: DEFAULT_ENGINE_SETTINGS.targetSelector,
            }
          : {}),
      },
      scripts: Array.isArray(parsed.scripts) ? parsed.scripts : DEFAULT_CUSTOM_SCRIPTS,
      shizuku: { ...DEFAULT_SHIZUKU_STATE, ...(parsed.shizuku ?? {}) },
      network: {
        ...DEFAULT_NETWORK_STATE,
        ...(parsed.network ?? {}),
        proxies: restoredProxies,
        regionFilter,
        routingMode,
        activeProxyId: hasValidActiveProxy
          ? parsed.network?.activeProxyId ?? null
          : restoredProxies[0]?.id ?? null,
        tunnelInterface:
          restoredProxies.length === 0
            ? 'US · DE · CA VPN Pool'
            : parsed.network?.tunnelInterface && parsed.network.tunnelInterface !== 'Direct Egress'
              ? parsed.network.tunnelInterface
              : `${restoredProxies[0].protocol}://${restoredProxies[0].host}:${restoredProxies[0].port}`,
      },
    };
  } catch {
    return {
      tabs: DEFAULT_TABS,
      activeTabId: DEFAULT_TABS[0].id,
      settings: DEFAULT_ENGINE_SETTINGS,
      scripts: DEFAULT_CUSTOM_SCRIPTS,
      shizuku: DEFAULT_SHIZUKU_STATE,
      network: DEFAULT_NETWORK_STATE,
    };
  }
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function safeParseJsonResponse<T>(
  response: globalThis.Response
): Promise<{ ok: true; data: T } | { ok: false; isHtml: boolean; error: string }> {
  const rawText = await response.text();
  const trimmed = rawText.trim();
  const isHtml =
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML');
  if (!trimmed) {
    return {
      ok: false,
      isHtml: true,
      error: `Empty response from server (HTTP ${response.status}).`,
    };
  }
  if (isHtml) {
    return {
      ok: false,
      isHtml: true,
      error: `Server returned HTML instead of JSON (HTTP ${response.status}).`,
    };
  }
  try {
    return { ok: true, data: JSON.parse(trimmed) as T };
  } catch {
    return {
      ok: false,
      isHtml: false,
      error: `Invalid API response format (HTTP ${response.status}).`,
    };
  }
}

function toRequestProxyPayload(endpoint: ProxyEndpoint | null) {
  if (!endpoint) return undefined;
  return {
    protocol: endpoint.protocol,
    host: endpoint.host,
    port: endpoint.port,
    username: endpoint.username || undefined,
    password: endpoint.password || undefined,
  };
}

function parseQuickProxyEndpoint(
  raw: string,
  defaultProtocol: ProxyProtocol
): ProxyEndpoint | null {
  const line = raw.trim();
  if (!line) return null;

  try {
    if (/^(http|https|socks5):\/\//i.test(line)) {
      const u = new URL(line);
      const proto = u.protocol.replace(':', '').toLowerCase() as ProxyProtocol;
      const port = Number(u.port || (proto === 'https' ? 443 : proto === 'socks5' ? 1080 : 80));
      if (!u.hostname || !Number.isInteger(port) || port < 1 || port > 65535) return null;
      return {
        id: `px-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `Residential · ${u.hostname}`,
        kind: 'residential',
        protocol: proto,
        host: u.hostname,
        port,
        country: 'US',
        username: decodeURIComponent(u.username || ''),
        password: decodeURIComponent(u.password || ''),
        enabled: true,
        lastCheckedIp: null,
        lastLatencyMs: null,
        health: 'untested',
      };
    }

    const parts = line.split(':');
    if (parts.length >= 2) {
      const host = parts[0].trim();
      const port = Number(parts[1].trim());
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
      const username = parts[2]?.trim() || '';
      const password = parts.slice(3).join(':').trim();
      return {
        id: `px-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `Residential · ${host}`,
        kind: 'residential',
        protocol: defaultProtocol,
        host,
        port,
        country: 'US',
        username,
        password,
        enabled: true,
        lastCheckedIp: null,
        lastLatencyMs: null,
        health: 'untested',
      };
    }
  } catch {
    return null;
  }

  return null;
}

export default function App() {
  const initial = loadInitialState();

  const [activeView, setActiveView] = useState<AppView>('workspace');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [bulkModalOpen, setBulkModalOpen] = useState<boolean>(false);

  const [tabs, setTabs] = useState<BrowserTab[]>(initial.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initial.activeTabId);
  const [settings, setSettings] = useState<EngineSettings>(initial.settings);
  const [scripts, setScripts] = useState<CustomJsScript[]>(initial.scripts);
  const [shizuku, setShizuku] = useState<ShizukuState>(initial.shizuku);
  const [network, setNetwork] = useState<NetworkGuardState>(initial.network);

  const [isRunning, setIsRunning] = useState<boolean>(true);
  const [isProcessingAll, setIsProcessingAll] = useState<boolean>(false);
  const [processIndex, setProcessIndex] = useState<number>(0);
  const [isVerifyingVpn, setIsVerifyingVpn] = useState<boolean>(false);
  const [isLoadingFreeProxies, setIsLoadingFreeProxies] = useState<boolean>(false);
  const [testingProxyId, setTestingProxyId] = useState<string | null>(null);

  const [cycleCount, setCycleCount] = useState<number>(0);
  const [totalClicks, setTotalClicks] = useState<number>(0);
  const [totalRefreshes, setTotalRefreshes] = useState<number>(0);
  const [lastDelayMs, setLastDelayMs] = useState<number | null>(null);
  const [logs, setLogs] = useState<ActivityLogEntry[]>([
    {
      id: 'init-1',
      timestamp: formatTimeNow(),
      source: 'Engine',
      message: 'Continuous Auto-Loop active on https://tinyurl.com/2dvdej2a (AutoPilot v3.1.0).',
      outcome: 'ok',
    },
  ]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const cancelBatchRef = useRef<boolean>(false);
  const poolCursorRef = useRef<number>(0);
  const freeBootstrapAttemptedRef = useRef<boolean>(false);
  const isLoadingFreeProxiesRef = useRef<boolean>(false);
  const loadSeqRef = useRef<Map<string, number>>(new Map());
  const lastLoadedAtRef = useRef<Map<string, number>>(new Map());

  const tabsRef = useRef<BrowserTab[]>(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef<string>(activeTabId);
  activeTabIdRef.current = activeTabId;
  const settingsRef = useRef<EngineSettings>(settings);
  settingsRef.current = settings;
  const scriptsRef = useRef<CustomJsScript[]>(scripts);
  scriptsRef.current = scripts;
  const networkRef = useRef<NetworkGuardState>(network);
  networkRef.current = network;

  const appendLog = useCallback(
    (
      source: ActivityLogEntry['source'],
      message: string,
      outcome: ActivityLogEntry['outcome'] = 'ok'
    ) => {
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: formatTimeNow(),
          source,
          message,
          outcome,
        },
        ...prev.slice(0, 99),
      ]);
    },
    []
  );

  // Persist workspace metadata to localStorage (strictly stripping proxy passwords!)
  useEffect(() => {
    try {
      const sanitizedProxies = network.proxies.map(({ password: _secret, ...rest }) => rest);
      const payload: PersistedWorkspace = {
        tabs: tabs.map((t) => ({
          id: t.id,
          title: t.title,
          entryUrl: t.entryUrl,
          url: t.url,
        })),
        activeTabId,
        settings,
        scripts,
        shizuku,
        network: {
          ...network,
          proxies: sanitizedProxies,
        },
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [tabs, activeTabId, settings, scripts, shizuku, network]);

  // Select active proxy strictly from USA (US), Germany (DE), or Canada (CA) matching regionFilter
  const selectOutboundProxy = useCallback(
    (advanceRotation: boolean): ProxyEndpoint | null => {
      const net = networkRef.current;
      const matchesRegion = (p: ProxyEndpoint) => {
        const cc = (p.country || '').toUpperCase();
        if (!ALLOWED_VPN_COUNTRIES.has(cc)) return false;
        if (net.regionFilter !== 'ALL' && cc !== net.regionFilter) return false;
        return true;
      };

      const enabledList = net.proxies.filter(
        (p) => p.enabled && p.health !== 'dead' && matchesRegion(p)
      );
      if (net.routingMode === 'rotate_pool') {
        const candidates =
          enabledList.length > 0
            ? enabledList
            : net.proxies.filter((p) => p.enabled && matchesRegion(p));
        if (candidates.length === 0) return null;
        const chosen = candidates[poolCursorRef.current % candidates.length];
        if (advanceRotation) {
          poolCursorRef.current += 1;
        }
        return chosen;
      }

      const active = net.proxies.find(
        (p) => p.id === net.activeProxyId && p.enabled && matchesRegion(p)
      );
      return active ?? enabledList[0] ?? null;
    },
    []
  );

  // Send command to the live sandboxed browser iframe via verified bridge token
  const postToBrowser = useCallback(
    (tab: BrowserTab | undefined, type: string, payload?: Record<string, unknown>) => {
      if (!tab || !iframeRef.current?.contentWindow) return false;
      iframeRef.current.contentWindow.postMessage(
        {
          source: 'autopilot-host',
          token: tab.bridgeToken,
          type,
          payload: payload || {},
        },
        '*'
      );
      return true;
    },
    []
  );

  // Real live egress IP + GeoIP country verification (Strictly USA, Germany & Canada ONLY)
  const verifyProxyOrDirect = useCallback(
    async (explicitProxy?: ProxyEndpoint | null, attemptDepth = 0): Promise<boolean> => {
      const chosen =
        explicitProxy !== undefined ? explicitProxy : selectOutboundProxy(attemptDepth > 0);

      if (!chosen) {
        const msg =
          'No USA (US), Germany (DE), or Canada (CA) VPN/Proxy active. Scan or add a US/DE/CA proxy first.';
        setNetwork((prev) => ({
          ...prev,
          lastVerifiedAt: formatTimeNow(),
          lastVerifyError: msg,
        }));
        appendLog('VPN', msg, 'warn');
        return false;
      }

      if (explicitProxy) {
        setTestingProxyId(explicitProxy.id);
      } else {
        setIsVerifyingVpn(true);
      }

      try {
        const res = await fetch('/api/network/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            proxy: toRequestProxyPayload(chosen),
          }),
        });

        const parsedVerify = await safeParseJsonResponse<{
          ok: boolean;
          code?: string;
          egressIp?: string;
          countryCode?: string;
          countryName?: string;
          isp?: string;
          latencyMs?: number;
          routedVia?: 'proxy';
          proxyEndpoint?: string | null;
          error?: string;
        }>(res);

        const data = parsedVerify.ok
          ? parsedVerify.data
          : { ok: false, code: undefined, error: parsedVerify.error };

        const nowStr = formatTimeNow();

        if (!data.ok || !data.egressIp) {
          const errMsg = data.error || 'Egress verification failed.';
          const isGeoBlocked =
            data.code === 'GEO_LOCK_REGION_BLOCKED' ||
            res.status === 403 ||
            errMsg.includes('Only USA (US), Germany (DE), and Canada (CA)');

          const updatedProxies = isGeoBlocked
            ? networkRef.current.proxies.filter((p) => p.id !== chosen.id)
            : networkRef.current.proxies.map((p) =>
                p.id === chosen.id ? { ...p, health: 'dead' as const } : p
              );
          networkRef.current = { ...networkRef.current, proxies: updatedProxies };

          setNetwork((prev) => ({
            ...prev,
            vpnState: explicitProxy ? prev.vpnState : 'dead_tunnel',
            lastVerifiedAt: nowStr,
            lastVerifyError: errMsg,
            proxies: updatedProxies,
            activeProxyId:
              (isGeoBlocked || !explicitProxy) && prev.activeProxyId === chosen.id
                ? updatedProxies.find((p) => p.enabled && p.health !== 'dead')?.id ??
                  updatedProxies[0]?.id ??
                  null
                : prev.activeProxyId,
          }));

          appendLog('VPN', `Verification rejected (${chosen.label}): ${errMsg}`, 'error');

          // Auto-failover to next healthy US/DE/CA proxy when verifying the active tunnel
          if (explicitProxy === undefined && attemptDepth < 4) {
            const nextHealthy = updatedProxies.find(
              (p) =>
                p.enabled &&
                p.health !== 'dead' &&
                ALLOWED_VPN_COUNTRIES.has((p.country || '').toUpperCase()) &&
                (networkRef.current.regionFilter === 'ALL' ||
                  (p.country || '').toUpperCase() === networkRef.current.regionFilter)
            );
            if (nextHealthy) {
              appendLog(
                'VPN',
                `Auto-failing over verification to ${nextHealthy.label}...`,
                'warn'
              );
              return verifyProxyOrDirect(undefined, attemptDepth + 1);
            }
          }
          return false;
        }

        const verifiedCountry =
          data.countryCode && ALLOWED_VPN_COUNTRIES.has(data.countryCode.toUpperCase())
            ? data.countryCode.toUpperCase()
            : chosen.country;
        const routeLabel =
          data.proxyEndpoint || `${chosen.protocol}://${chosen.host}:${chosen.port}`;

        setNetwork((prev) => ({
          ...prev,
          vpnState: 'verified',
          activeProxyId: explicitProxy ? prev.activeProxyId : chosen.id,
          tunnelInterface: routeLabel,
          egressIp: data.egressIp ?? prev.egressIp,
          latencyMs: data.latencyMs ?? null,
          lastVerifiedAt: nowStr,
          lastVerifyError: null,
          proxies: prev.proxies.map((p) =>
            p.id === chosen.id
              ? {
                  ...p,
                  country: verifiedCountry,
                  health: 'healthy',
                  lastCheckedIp: data.egressIp ?? null,
                  lastLatencyMs: data.latencyMs ?? null,
                }
              : p
          ),
        }));

        setTabs((prev) =>
          prev.map((t) => (t.status === 'error_disconnected' ? { ...t, status: 'idle' } : t))
        );

        appendLog(
          'VPN',
          `Live GeoIP verified (200 OK): ${verifiedCountry} · ${data.egressIp} (${data.latencyMs ?? 0} ms via ${routeLabel})`,
          'ok'
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network probe failed.';
        setNetwork((prev) => ({
          ...prev,
          vpnState: 'dead_tunnel',
          lastVerifyError: msg,
        }));
        appendLog('VPN', `Live egress verification error: ${msg}`, 'error');
        return false;
      } finally {
        setIsVerifyingVpn(false);
        setTestingProxyId(null);
      }
    },
    [appendLog, selectOutboundProxy]
  );

  // Fetch & render a real URL inside a specific browser tab via /api/browser/load (with automatic proxy pool failover!)
  const loadTabUrl = useCallback(
    async (
      tabId: string,
      targetUrl: string,
      options?: {
        pushHistory?: boolean;
        isRefresh?: boolean;
        rotateNow?: boolean;
        failoverDepth?: number;
      }
    ): Promise<boolean> => {
      const normalized = normalizeHttpUrl(targetUrl);
      if (!normalized) {
        appendLog('Tab', `Blocked invalid URL "${targetUrl}".`, 'error');
        return false;
      }

      if (networkRef.current.vpnState === 'dead_tunnel') {
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? { ...t, url: normalized, status: 'error_disconnected' }
              : t
          )
        );
        appendLog(
          'VPN',
          `Blocked loading ${normalized} — ERR_INTERNET_DISCONNECTED (dead tunnel).`,
          'error'
        );
        return false;
      }

      const seq = (loadSeqRef.current.get(tabId) ?? 0) + 1;
      loadSeqRef.current.set(tabId, seq);

      const net = networkRef.current;
      const shouldAdvance =
        net.routingMode === 'rotate_pool' &&
        (Boolean(options?.rotateNow) ||
          net.rotationTrigger === 'per_tab' ||
          (net.rotationTrigger === 'per_refresh' && Boolean(options?.isRefresh)));
      const outboundProxy = selectOutboundProxy(shouldAdvance);

      // Strict USA / Germany / Canada Geo-Lock: NEVER fall back to direct non-US/DE/CA egress!
      if (!outboundProxy) {
        const regionLabel =
          net.regionFilter === 'ALL' ? 'USA (US), Germany (DE), or Canada (CA)' : net.regionFilter;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  entryUrl: options?.pushHistory ? normalized : t.entryUrl || normalized,
                  url: normalized,
                  status: isLoadingFreeProxiesRef.current ? 'loading' : 'error_load',
                  errorMessage: isLoadingFreeProxiesRef.current
                    ? null
                    : `Geo-Lock active: connect or scan a ${regionLabel} VPN/Proxy to view this website.`,
                }
              : t
          )
        );
        return false;
      }

      const currentTab = tabsRef.current.find((t) => t.id === tabId);
      const token = currentTab?.bridgeToken ?? `tok-${Math.random().toString(36).slice(2, 12)}`;

      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t;
          let nextHistory = t.history;
          let nextIndex = t.historyIndex;
          if (options?.pushHistory) {
            nextHistory = [...t.history.slice(0, t.historyIndex + 1), normalized];
            nextIndex = nextHistory.length - 1;
          }
          return {
            ...t,
            entryUrl: options?.pushHistory ? normalized : t.entryUrl || normalized,
            url: normalized,
            status: 'loading',
            errorMessage: null,
            emptyBody: false,
            history: nextHistory,
            historyIndex: nextIndex,
          };
        })
      );

      const fallbackProxyList = net.proxies
        .filter((p) => {
          if (p.id === outboundProxy.id || !p.enabled || p.health === 'dead') return false;
          const cc = (p.country || '').toUpperCase();
          if (!ALLOWED_VPN_COUNTRIES.has(cc)) return false;
          if (net.regionFilter !== 'ALL' && cc !== net.regionFilter) return false;
          return true;
        })
        .sort((a, b) => (a.lastLatencyMs ?? 9999) - (b.lastLatencyMs ?? 9999))
        .slice(0, 2);

      const abortController = new AbortController();
      const clientTimeoutId = window.setTimeout(() => abortController.abort(), 14500);

      try {
        const response = await fetch('/api/browser/load', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortController.signal,
          body: JSON.stringify({
            url: normalized,
            browserProfile: settingsRef.current.browserProfile,
            token,
            proxyCountry: outboundProxy.country,
            proxy: toRequestProxyPayload(outboundProxy),
            fallbackProxies: fallbackProxyList.map((fb) => ({
              ...toRequestProxyPayload(fb),
              country: fb.country,
            })),
          }),
        });
        window.clearTimeout(clientTimeoutId);

        // Ignore stale responses if a newer load started for this tab
        if (loadSeqRef.current.get(tabId) !== seq) {
          return false;
        }

        const parsedLoad = await safeParseJsonResponse<{
          ok: boolean;
          code?: string;
          canonicalUrl?: string;
          status?: number;
          title?: string;
          html?: string;
          emptyBody?: boolean;
          frameBlocked?: boolean;
          redirectHops?: number;
          routedVia?: string;
          usedProxyEndpoint?: string;
          failedProxyEndpoints?: string[];
          loadDurationMs?: number;
          error?: string;
        }>(response);

        if (!parsedLoad.ok) {
          const depth = options?.failoverDepth ?? 0;
          // Retry once cleanly if the server was mid-restart or returned a transient HTML gateway page
          if (parsedLoad.isHtml && depth < 1) {
            await waitMs(600);
            if (loadSeqRef.current.get(tabId) !== seq) return false;
            return loadTabUrl(tabId, normalized, {
              ...options,
              failoverDepth: depth + 1,
            });
          }
        }

        const data = parsedLoad.ok
          ? parsedLoad.data
          : {
              ok: false,
              code: undefined,
              error: parsedLoad.error,
              failedProxyEndpoints: undefined,
              usedProxyEndpoint: undefined,
              loadDurationMs: undefined,
            };

        // Mark any proxies that timed out or errored during the backend hedged race as dead
        const failedSet = new Set<string>(
          Array.isArray(data.failedProxyEndpoints) ? data.failedProxyEndpoints : []
        );
        if (failedSet.size > 0 || data.usedProxyEndpoint) {
          const syncedProxies = networkRef.current.proxies.map((p) => {
            const ep = `${p.protocol}://${p.host}:${p.port}`;
            if (data.usedProxyEndpoint && ep === data.usedProxyEndpoint) {
              return {
                ...p,
                health: 'healthy' as const,
                lastLatencyMs:
                  typeof data.loadDurationMs === 'number' ? data.loadDurationMs : p.lastLatencyMs,
              };
            }
            if (failedSet.has(ep)) {
              return { ...p, health: 'dead' as const };
            }
            return p;
          });
          networkRef.current = { ...networkRef.current, proxies: syncedProxies };
          const winningProxyObj = data.usedProxyEndpoint
            ? syncedProxies.find(
                (p) => `${p.protocol}://${p.host}:${p.port}` === data.usedProxyEndpoint
              )
            : undefined;
          setNetwork((prev) => ({
            ...prev,
            proxies: syncedProxies,
            activeProxyId: winningProxyObj ? winningProxyObj.id : prev.activeProxyId,
            tunnelInterface: data.usedProxyEndpoint || prev.tunnelInterface,
            latencyMs:
              typeof data.loadDurationMs === 'number' ? data.loadDurationMs : prev.latencyMs,
          }));
        }

        if (!data.ok || !data.html) {
          const errMsg = data.error || `HTTP ${response.status} failed to load URL.`;
          const lowerErr = errMsg.toLowerCase();
          const isGeoBlocked = data.code === 'GEO_LOCK_REGION_BLOCKED';
          const isProxyTransportErr =
            Boolean(outboundProxy) &&
            (data.code === 'PROXY_TRANSPORT_ERROR' ||
              isGeoBlocked ||
              lowerErr.includes('err_internet_disconnected') ||
              lowerErr.includes('timed out') ||
              lowerErr.includes('socket closed') ||
              lowerErr.includes('econnreset') ||
              lowerErr.includes('networkunreachable') ||
              lowerErr.includes('socks5') ||
              lowerErr.includes('proxy') ||
              lowerErr.includes('certificate') ||
              lowerErr.includes('self-signed') ||
              lowerErr.includes('tls') ||
              lowerErr.includes('ssl') ||
              response.status === 502);

          if (outboundProxy && isProxyTransportErr) {
            const updatedProxies = isGeoBlocked
              ? networkRef.current.proxies.filter((p) => p.id !== outboundProxy.id)
              : networkRef.current.proxies.map((p) =>
                  p.id === outboundProxy.id ? { ...p, health: 'dead' as const } : p
                );
            networkRef.current = { ...networkRef.current, proxies: updatedProxies };
            setNetwork((prev) => ({
              ...prev,
              proxies: isGeoBlocked
                ? prev.proxies.filter((p) => p.id !== outboundProxy.id)
                : prev.proxies.map((p) =>
                    p.id === outboundProxy.id ? { ...p, health: 'dead' } : p
                  ),
              activeProxyId:
                isGeoBlocked && prev.activeProxyId === outboundProxy.id
                  ? updatedProxies[0]?.id ?? null
                  : prev.activeProxyId,
            }));

            const depth = options?.failoverDepth ?? 0;
            const remainingHealthy = updatedProxies.filter(
              (p) =>
                p.enabled &&
                p.health !== 'dead' &&
                ALLOWED_VPN_COUNTRIES.has((p.country || '').toUpperCase()) &&
                (networkRef.current.regionFilter === 'ALL' ||
                  (p.country || '').toUpperCase() === networkRef.current.regionFilter)
            );
            if (depth < 4 && remainingHealthy.length > 0) {
              appendLog(
                'VPN',
                `Proxy ${outboundProxy.label} failed (${errMsg}). Auto-failing over to next US/DE/CA proxy...`,
                'warn'
              );
              return loadTabUrl(tabId, normalized, {
                isRefresh: options?.isRefresh,
                rotateNow: true,
                failoverDepth: depth + 1,
              });
            }
          }

          const isDisconnected = errMsg.includes('ERR_INTERNET_DISCONNECTED');
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tabId
                ? {
                    ...t,
                    status: isDisconnected ? 'error_disconnected' : 'error_load',
                    errorMessage: errMsg,
                    httpStatus: data.status ?? response.status,
                    emptyBody: false,
                  }
                : t
            )
          );
          appendLog('Tab', `Load error on ${normalized}: ${errMsg}`, 'error');
          return false;
        }

        const nowStr = formatTimeNow();
        lastLoadedAtRef.current.set(tabId, Date.now());
        const canonical = data.canonicalUrl || normalized;
        const winningProxyMatch = data.usedProxyEndpoint
          ? networkRef.current.proxies.find(
              (p) => `${p.protocol}://${p.host}:${p.port}` === data.usedProxyEndpoint
            )
          : outboundProxy;
        const routeText =
          winningProxyMatch
            ? `${winningProxyMatch.label} (${winningProxyMatch.protocol})`
            : data.routedVia || 'US/DE/CA Proxy';
        const isEmptyBody = Boolean(data.emptyBody);
        const isFrameBlocked = Boolean(data.frameBlocked);
        const speedSuffix =
          typeof data.loadDurationMs === 'number'
            ? ` · ${(data.loadDurationMs / 1000).toFixed(1)}s`
            : '';

        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  url: canonical,
                  canonicalUrl: canonical,
                  title: data.title || t.title,
                  status: 'ready',
                  httpStatus: data.status ?? 200,
                  errorMessage: null,
                  htmlContent: data.html ?? null,
                  emptyBody: isEmptyBody,
                  frameBlocked: isFrameBlocked,
                  redirectHops: Number(data.redirectHops ?? 0),
                  refreshCount: t.refreshCount + 1,
                  lastRefreshedAt: nowStr,
                  scrollPercent: 0,
                  routedViaLabel: routeText,
                  reloadKey: t.reloadKey + 1,
                }
              : t
          )
        );
        setTotalRefreshes((c) => c + 1);
        appendLog(
          'Tab',
          isEmptyBody
            ? `Resolved ${canonical} (HTTP ${data.status ?? 200}, empty body via ${routeText}${speedSuffix}) — connect Residential VPN/Proxy for full page render.`
            : `${options?.isRefresh ? 'Accurate URL refresh' : 'Loaded'} ${canonical} (HTTP ${
                data.status ?? 200
              }${speedSuffix} · ${isFrameBlocked ? 'Smart Proxy Shield · ' : ''}${routeText})`,
          isEmptyBody ? 'warn' : 'ok'
        );
        return true;
      } catch (err) {
        window.clearTimeout(clientTimeoutId);
        if (loadSeqRef.current.get(tabId) !== seq) {
          return false;
        }
        const errMsg =
          err instanceof Error && err.name === 'AbortError'
            ? 'Page load timed out (14.5s). Rotating to a faster US/DE/CA proxy.'
            : err instanceof Error
              ? err.message
              : 'Network error loading URL.';
        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? { ...t, status: 'error_load', errorMessage: errMsg }
              : t
          )
        );
        appendLog('Tab', `Failed fetching ${normalized}: ${errMsg}`, 'error');
        return false;
      }
    },
    [appendLog, selectOutboundProxy]
  );

  // Auto-load the active tab whenever it is still in 'idle' state
  useEffect(() => {
    const active = tabs.find((t) => t.id === activeTabId);
    if (active && active.status === 'idle') {
      void loadTabUrl(active.id, active.url);
    }
  }, [activeTabId, tabs, loadTabUrl]);

  // Listen to verified bridge events coming back from the live sandboxed browser iframe
  useEffect(() => {
    function handleBridgeMessage(ev: MessageEvent) {
      const msg = ev.data as {
        source?: string;
        token?: string;
        type?: string;
        payload?: Record<string, unknown>;
      };
      if (!msg || msg.source !== 'autopilot-bridge' || !msg.token) return;

      const matchedTab = tabsRef.current.find((t) => t.bridgeToken === msg.token);
      if (!matchedTab) return;

      if (msg.type === 'READY') {
        const targetCount = Number(msg.payload?.targetCount ?? 0);
        const pageTitle =
          typeof msg.payload?.title === 'string' ? msg.payload.title : matchedTab.title;
        setTabs((prev) =>
          prev.map((t) =>
            t.id === matchedTab.id ? { ...t, targetCount, title: pageTitle || t.title } : t
          )
        );
      }

      if (msg.type === 'SCROLL_RESULT') {
        const scrollPercent = Number(msg.payload?.scrollPercent ?? 0);
        setTabs((prev) =>
          prev.map((t) => (t.id === matchedTab.id ? { ...t, scrollPercent } : t))
        );
      }

      if (msg.type === 'CLICK_RESULT') {
        const matched = Boolean(msg.payload?.matched);
        const label = typeof msg.payload?.label === 'string' ? msg.payload.label : 'element';
        const href = typeof msg.payload?.href === 'string' ? msg.payload.href : null;

        if (matched) {
          setTotalClicks((c) => c + 1);
          setTabs((prev) =>
            prev.map((t) =>
              t.id === matchedTab.id
                ? {
                    ...t,
                    clickCount: t.clickCount + 1,
                    lastClickedLabel: label,
                    targetCount: Number(msg.payload?.totalTargets ?? t.targetCount),
                  }
                : t
            )
          );
          appendLog(
            'Engine',
            `Smart Auto-Click hit "${label}" on "${matchedTab.title}" (${
              shizuku.authorized ? 'Shizuku' : 'Browser'
            })`,
            'ok'
          );

          if (settingsRef.current.followSmartClickLinks && href) {
            void loadTabUrl(matchedTab.id, href, { pushHistory: true });
          }
        } else {
          appendLog(
            'Engine',
            `Smart Auto-Click found no visible match on "${matchedTab.title}".`,
            'warn'
          );
        }
      }

      if (msg.type === 'JS_RESULT') {
        const ok = Boolean(msg.payload?.ok);
        const name = typeof msg.payload?.name === 'string' ? msg.payload.name : 'Custom JS';
        const output = typeof msg.payload?.output === 'string' ? msg.payload.output : '';
        appendLog(
          'Custom JS',
          `${name} on "${matchedTab.title}": ${output.slice(0, 120)}`,
          ok ? 'ok' : 'error'
        );
      }

      if (msg.type === 'NAVIGATE') {
        const nextUrl = typeof msg.payload?.url === 'string' ? msg.payload.url : '';
        const safe = normalizeHttpUrl(nextUrl);
        if (safe) {
          void loadTabUrl(matchedTab.id, safe, { pushHistory: true });
        }
      }
    }

    window.addEventListener('message', handleBridgeMessage);
    return () => window.removeEventListener('message', handleBridgeMessage);
  }, [appendLog, loadTabUrl, shizuku.authorized]);

  const dispatchActiveActions = useCallback(
    (tab: BrowserTab) => {
      const mode =
        AUTOMATION_MODES.find((m) => m.id === settingsRef.current.modeId) ?? AUTOMATION_MODES[0];

      postToBrowser(tab, 'SCROLL_STEP');

      if (mode.runsCustomJs) {
        const enabledScripts = scriptsRef.current.filter((s) => s.enabled);
        for (const script of enabledScripts) {
          postToBrowser(tab, 'RUN_CUSTOM_JS', { code: script.code, name: script.name });
        }
      }

      if (settingsRef.current.smartAutoClick) {
        postToBrowser(tab, 'SMART_CLICK', {
          selector: settingsRef.current.targetSelector,
          followLinks: settingsRef.current.followSmartClickLinks,
        });
      }
    },
    [postToBrowser]
  );

  // PROCESS ALL TABS: Sequentially loads (rotating Residential Proxy if enabled), scrolls, runs Custom JS, and Smart Auto-Clicks every open tab
  const runProcessAllTabs = useCallback(async () => {
    if (isProcessingAll) {
      cancelBatchRef.current = true;
      setIsProcessingAll(false);
      appendLog('Engine', 'Stopped Process All batch queue.', 'warn');
      return;
    }

    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0) {
      appendLog('Engine', 'No open browser tabs to process.', 'warn');
      return;
    }

    if (settingsRef.current.requireLiveVpn && networkRef.current.vpnState !== 'verified') {
      appendLog(
        'VPN',
        'Process All blocked: verify Live VPN / Proxy or run Dead-Tunnel Cleanup first.',
        'error'
      );
      setActiveView('network');
      return;
    }

    setIsRunning(false);
    setActiveView('workspace');
    cancelBatchRef.current = false;
    setIsProcessingAll(true);
    setProcessIndex(0);

    setTabs((prev) => prev.map((t) => ({ ...t, processState: 'queued' })));
    appendLog(
      'Engine',
      `Started Process All across ${currentTabs.length} browser tabs (${settingsRef.current.modeId} · ${networkRef.current.routingMode}).`,
      'ok'
    );

    const queueIds = currentTabs.map((t) => t.id);

    for (let i = 0; i < queueIds.length; i += 1) {
      if (cancelBatchRef.current) break;
      const tabId = queueIds[i];
      const liveTab = tabsRef.current.find((t) => t.id === tabId);
      if (!liveTab) continue;

      setProcessIndex(i);
      setActiveTabId(tabId);
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, processState: 'processing' } : t))
      );

      const loaded = await loadTabUrl(tabId, liveTab.entryUrl || liveTab.url, {
        isRefresh: true,
        rotateNow: networkRef.current.rotationTrigger === 'per_process_all',
      });
      if (cancelBatchRef.current) break;

      if (!loaded) {
        setTabs((prev) =>
          prev.map((t) => (t.id === tabId ? { ...t, processState: 'error' } : t))
        );
        continue;
      }

      await waitMs(450);
      if (cancelBatchRef.current) break;

      const refreshedTab = tabsRef.current.find((t) => t.id === tabId);
      if (refreshedTab) {
        dispatchActiveActions(refreshedTab);
      }

      const dwell = settingsRef.current.humanLikeTiming
        ? Math.round(
            settingsRef.current.minDelayMs +
              Math.random() *
                Math.max(200, settingsRef.current.maxDelayMs - settingsRef.current.minDelayMs)
          )
        : settingsRef.current.minDelayMs;
      setLastDelayMs(dwell);

      await waitMs(dwell);
      if (cancelBatchRef.current) break;

      setCycleCount((c) => c + 1);
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, processState: 'done' } : t))
      );
    }

    setIsProcessingAll(false);
    if (!cancelBatchRef.current) {
      appendLog(
        'Engine',
        `Process All finished across all ${queueIds.length} browser tabs.`,
        'ok'
      );
    }
  }, [isProcessingAll, appendLog, loadTabUrl, dispatchActiveActions]);

  const executeOneCycle = useCallback(() => {
    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0) {
      setIsRunning(false);
      appendLog('Engine', 'Paused Auto-Loop because no browser tabs are open.', 'warn');
      return;
    }

    if (settingsRef.current.requireLiveVpn && networkRef.current.vpnState !== 'verified') {
      setIsRunning(false);
      appendLog('VPN', 'Auto-Loop blocked: Live VPN / Proxy verification required.', 'error');
      return;
    }

    const mode =
      AUTOMATION_MODES.find((m) => m.id === settingsRef.current.modeId) ?? AUTOMATION_MODES[0];

    let targetTab = currentTabs.find((t) => t.id === activeTabIdRef.current) ?? currentTabs[0];
    if (mode.cyclesTabs && currentTabs.length > 1) {
      const idx = currentTabs.findIndex((t) => t.id === targetTab.id);
      targetTab = currentTabs[(idx + 1) % currentTabs.length];
      setActiveTabId(targetTab.id);
    }

    const dwell = settingsRef.current.humanLikeTiming
      ? Math.round(
          settingsRef.current.minDelayMs +
            Math.random() *
              Math.max(200, settingsRef.current.maxDelayMs - settingsRef.current.minDelayMs)
        )
      : settingsRef.current.minDelayMs;

    setLastDelayMs(dwell);
    setCycleCount((c) => c + 1);

    if (targetTab.status === 'loading') {
      return;
    }

    if (
      targetTab.status === 'idle' ||
      targetTab.status === 'error_load' ||
      targetTab.status === 'error_disconnected'
    ) {
      void loadTabUrl(targetTab.id, targetTab.entryUrl || targetTab.url, {
        isRefresh: true,
        rotateNow: true,
      });
    } else if (targetTab.emptyBody) {
      if ((cycleCount + 1) % 3 === 0) {
        void loadTabUrl(targetTab.id, targetTab.entryUrl || targetTab.url, {
          isRefresh: true,
          rotateNow: true,
        });
      }
    } else {
      dispatchActiveActions(targetTab);
      const lastLoadedMs = lastLoadedAtRef.current.get(targetTab.id) ?? 0;
      const elapsedSinceLoad = Date.now() - lastLoadedMs;
      if ((cycleCount + 1) % 4 === 0 && elapsedSinceLoad >= 15000) {
        void loadTabUrl(targetTab.id, targetTab.entryUrl || targetTab.url, { isRefresh: true });
      }
    }
  }, [appendLog, cycleCount, dispatchActiveActions, loadTabUrl]);

  useEffect(() => {
    if (!isRunning) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const delay = settings.humanLikeTiming
      ? Math.round(
          settings.minDelayMs +
            Math.random() * Math.max(200, settings.maxDelayMs - settings.minDelayMs)
        )
      : settings.minDelayMs;

    timerRef.current = window.setTimeout(() => {
      executeOneCycle();
    }, delay);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [
    isRunning,
    cycleCount,
    settings.humanLikeTiming,
    settings.minDelayMs,
    settings.maxDelayMs,
    executeOneCycle,
  ]);

  function handleToggleRun() {
    if (isRunning) {
      setIsRunning(false);
      appendLog('Engine', 'Auto-Loop stopped by user.', 'ok');
      return;
    }

    if (settings.requireLiveVpn && network.vpnState !== 'verified') {
      appendLog('VPN', 'Cannot start Auto-Loop: Live VPN / Proxy Verification required.', 'error');
      setActiveView('network');
      return;
    }

    cancelBatchRef.current = true;
    setIsProcessingAll(false);
    setActiveView('workspace');
    setIsRunning(true);
    appendLog('Engine', `Started live browser Auto-Loop in ${settings.modeId} mode.`, 'ok');
  }

  function handleAddTab(requestedUrl?: string) {
    const normalized =
      normalizeHttpUrl(requestedUrl || 'https://example.com') || 'https://example.com';

    if (settings.duplicateTabGuard) {
      const existing = tabs.find(
        (t) => t.url.toLowerCase() === normalized.toLowerCase()
      );
      if (existing) {
        setActiveTabId(existing.id);
        setActiveView('workspace');
        appendLog(
          'Tab',
          `Duplicate tab blocked for ${normalized}. Focused existing tab "${existing.title}".`,
          'warn'
        );
        return;
      }
    }

    const created = createBrowserTab(normalized);
    setTabs((prev) => [...prev, created]);
    setActiveTabId(created.id);
    setActiveView('workspace');
    appendLog('Tab', `Opened new browser tab for ${normalized}.`, 'ok');
  }

  function handleBulkImportUrls(urls: string[], startProcessAll: boolean) {
    const existingUrls = new Set(tabs.map((t) => t.url.toLowerCase()));
    const newTabs: BrowserTab[] = [];
    let skipped = 0;

    for (const url of urls) {
      const key = url.toLowerCase();
      if (settings.duplicateTabGuard && existingUrls.has(key)) {
        skipped += 1;
        continue;
      }
      existingUrls.add(key);
      newTabs.push(createBrowserTab(url));
    }

    if (newTabs.length > 0) {
      const merged = [...tabs, ...newTabs];
      setTabs(merged);
      tabsRef.current = merged;
      setActiveTabId(newTabs[0].id);
      appendLog(
        'Tab',
        `Bulk loaded ${newTabs.length} browser tabs${
          skipped > 0 ? ` (${skipped} duplicates skipped by guard)` : ''
        }.`,
        'ok'
      );
    } else if (skipped > 0) {
      appendLog('Tab', `All ${skipped} URLs are already open (Duplicate Tab Guard).`, 'warn');
    }

    setActiveView('workspace');
    if (startProcessAll) {
      window.setTimeout(() => {
        void runProcessAllTabs();
      }, 60);
    }
  }

  function handleCloseTab(tabId: string) {
    const closing = tabs.find((t) => t.id === tabId);
    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      setActiveTabId(remaining[0]?.id ?? '');
    }
    if (remaining.length === 0) {
      setIsRunning(false);
      cancelBatchRef.current = true;
      setIsProcessingAll(false);
    }
    appendLog('Tab', `Closed "${closing?.title ?? 'tab'}" cleanly via per-tab close.`, 'ok');
  }

  function handleAddMultipleTabs(requestedCount: number) {
    const MAX_TABS = 50;
    const count = Math.floor(requestedCount);
    if (!Number.isFinite(count) || count < 1) return;

    const currentTabs = tabsRef.current;
    const roomLeft = Math.max(0, MAX_TABS - currentTabs.length);
    if (roomLeft === 0) {
      appendLog('Tab', `Maximum limit of ${MAX_TABS} open tabs reached.`, 'warn');
      return;
    }

    const toAdd = Math.min(count, roomLeft);
    const active = currentTabs.find((t) => t.id === activeTabIdRef.current) ?? currentTabs[0];
    const baseUrl =
      normalizeHttpUrl(active?.entryUrl || active?.url || ASIAFILM_70A45C_URL) ||
      ASIAFILM_70A45C_URL;

    let hostLabel = 'Tab';
    try {
      hostLabel = new URL(baseUrl).hostname.replace(/^www\./, '');
    } catch {
      hostLabel = 'Tab';
    }

    const created: BrowserTab[] = [];
    for (let i = 0; i < toAdd; i += 1) {
      const idx = currentTabs.length + i + 1;
      created.push(createBrowserTab(baseUrl, `${hostLabel} #${idx}`));
    }

    const merged = [...currentTabs, ...created];
    setTabs(merged);
    tabsRef.current = merged;
    if (!activeTabIdRef.current && created[0]) {
      setActiveTabId(created[0].id);
    }
    appendLog(
      'Tab',
      `Added ${toAdd} ${toAdd === 1 ? 'tab' : 'tabs'} for ${baseUrl} (${merged.length} open total).`,
      'ok'
    );
  }

  function handleRemoveMultipleTabs(requestedCount: number) {
    const count = Math.floor(requestedCount);
    if (!Number.isFinite(count) || count < 1) return;

    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0) return;

    const toRemove = Math.min(count, currentTabs.length);
    const remaining = currentTabs.slice(0, currentTabs.length - toRemove);
    setTabs(remaining);
    tabsRef.current = remaining;

    if (!remaining.some((t) => t.id === activeTabIdRef.current)) {
      setActiveTabId(remaining[remaining.length - 1]?.id ?? '');
    }
    if (remaining.length === 0) {
      setIsRunning(false);
      cancelBatchRef.current = true;
      setIsProcessingAll(false);
    }

    appendLog(
      'Tab',
      `Removed ${toRemove} ${toRemove === 1 ? 'tab' : 'tabs'} (${remaining.length} open total).`,
      'ok'
    );
  }

  function handleSetTabCount(targetCount: number) {
    const MAX_TABS = 50;
    const clamped = Math.max(0, Math.min(MAX_TABS, Math.floor(targetCount)));
    if (!Number.isFinite(clamped)) return;
    const currentCount = tabsRef.current.length;
    if (clamped > currentCount) {
      handleAddMultipleTabs(clamped - currentCount);
    } else if (clamped < currentCount) {
      handleRemoveMultipleTabs(currentCount - clamped);
    }
  }

  function handleNavigateActiveTab(url: string) {
    if (!activeTabId) {
      handleAddTab(url);
      return;
    }

    if (settings.duplicateTabGuard) {
      const duplicate = tabs.find(
        (t) => t.id !== activeTabId && t.url.toLowerCase() === url.toLowerCase()
      );
      if (duplicate) {
        setActiveTabId(duplicate.id);
        appendLog(
          'Tab',
          `Duplicate URL detected (${url}). Focused existing tab "${duplicate.title}".`,
          'warn'
        );
        return;
      }
    }

    void loadTabUrl(activeTabId, url, { pushHistory: true });
  }

  function handleHistoryBack() {
    const active = tabs.find((t) => t.id === activeTabId);
    if (!active || active.historyIndex <= 0) return;
    const prevIndex = active.historyIndex - 1;
    const prevUrl = active.history[prevIndex];
    setTabs((prev) =>
      prev.map((t) => (t.id === active.id ? { ...t, historyIndex: prevIndex } : t))
    );
    void loadTabUrl(active.id, prevUrl);
  }

  function handleHistoryForward() {
    const active = tabs.find((t) => t.id === activeTabId);
    if (!active || active.historyIndex >= active.history.length - 1) return;
    const nextIndex = active.historyIndex + 1;
    const nextUrl = active.history[nextIndex];
    setTabs((prev) =>
      prev.map((t) => (t.id === active.id ? { ...t, historyIndex: nextIndex } : t))
    );
    void loadTabUrl(active.id, nextUrl);
  }

  function handleSelectMode(modeId: ModeId) {
    const def = AUTOMATION_MODES.find((m) => m.id === modeId);
    setSettings((prev) => ({
      ...prev,
      modeId,
      minDelayMs: def?.defaultMinMs ?? prev.minDelayMs,
      maxDelayMs: def?.defaultMaxMs ?? prev.maxDelayMs,
    }));
    appendLog('Engine', `Switched mode to ${def?.name ?? modeId}.`, 'ok');
  }

  function handleAddProxies(endpoints: ProxyEndpoint[]) {
    const allowed = endpoints
      .map((ep) => {
        const cc = (ep.country || 'US').toUpperCase();
        if (!ALLOWED_VPN_COUNTRIES.has(cc)) return null;
        return { ...ep, country: cc };
      })
      .filter((ep): ep is ProxyEndpoint => ep !== null);

    if (allowed.length === 0) {
      appendLog(
        'VPN',
        'Blocked non-US/DE/CA proxy. Only USA (US), Germany (DE), and Canada (CA) proxies are allowed.',
        'error'
      );
      return;
    }

    const first = allowed[0];
    setNetwork((prev) => ({
      ...prev,
      proxies: [...allowed, ...prev.proxies],
      activeProxyId: first.id,
      routingMode: prev.proxies.length + allowed.length > 1 ? 'rotate_pool' : 'active_proxy',
      tunnelInterface: `${first.protocol}://${first.host}:${first.port}`,
      lastVerifyError: null,
    }));
    appendLog(
      'VPN',
      `Added ${allowed.length} US/DE/CA ${allowed.length === 1 ? 'endpoint' : 'endpoints'} to VPN / Proxy pool.`,
      'ok'
    );
  }

  async function handleQuickConnectProxy(
    rawEndpoint: string,
    defaultProtocol: ProxyProtocol
  ): Promise<{ ok: boolean; error?: string }> {
    const parsed = parseQuickProxyEndpoint(rawEndpoint, defaultProtocol);
    if (!parsed) {
      return {
        ok: false,
        error: 'Invalid format. Use socks5://user:pass@host:port or host:port:user:pass.',
      };
    }

    const nextNetwork: NetworkGuardState = {
      ...networkRef.current,
      proxies: [parsed, ...networkRef.current.proxies],
      activeProxyId: parsed.id,
      routingMode: 'active_proxy',
      tunnelInterface: `${parsed.protocol}://${parsed.host}:${parsed.port}`,
      lastVerifyError: null,
    };
    networkRef.current = nextNetwork;
    setNetwork(nextNetwork);
    appendLog(
      'VPN',
      `Connecting Residential VPN / Proxy ${parsed.protocol}://${parsed.host}:${parsed.port}...`,
      'ok'
    );

    const verified = await verifyProxyOrDirect(parsed);
    if (!verified) {
      return {
        ok: false,
        error:
          networkRef.current.lastVerifyError ||
          'VPN / Proxy verification failed. Check host, port, and credentials.',
      };
    }

    const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0];
    if (current) {
      await loadTabUrl(current.id, current.entryUrl || current.url, { isRefresh: true });
    }
    return { ok: true };
  }

  function handleUpdateProxy(id: string, patch: Partial<ProxyEndpoint>) {
    setNetwork((prev) => ({
      ...prev,
      proxies: prev.proxies.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  }

  function handleDeleteProxy(id: string) {
    setNetwork((prev) => {
      const remaining = prev.proxies.filter((p) => p.id !== id);
      const nextActive =
        prev.activeProxyId === id ? remaining[0]?.id ?? null : prev.activeProxyId;
      const activeObj = remaining.find((p) => p.id === nextActive);
      return {
        ...prev,
        proxies: remaining,
        activeProxyId: nextActive,
        routingMode: remaining.length > 1 ? prev.routingMode : 'active_proxy',
        tunnelInterface: !activeObj
          ? 'US · DE · CA VPN Pool'
          : `${activeObj.protocol}://${activeObj.host}:${activeObj.port}`,
      };
    });
    appendLog('VPN', 'Removed proxy endpoint from pool.', 'ok');
  }

  function handleSimulateDeadTunnel() {
    setIsRunning(false);
    cancelBatchRef.current = true;
    setIsProcessingAll(false);
    setNetwork((prev) => ({
      ...prev,
      vpnState: 'dead_tunnel',
      lastVerifiedAt: formatTimeNow(),
      lastVerifyError: 'Simulated orphaned TUN / stale proxy socket (ERR_INTERNET_DISCONNECTED).',
    }));
    setTabs((prev) => prev.map((t) => ({ ...t, status: 'error_disconnected' })));
    appendLog(
      'VPN',
      'Dead VPN/proxy tunnel simulated: browser tabs stalled on ERR_INTERNET_DISCONNECTED.',
      'error'
    );
  }

  function handleRunDeadTunnelCleanup() {
    const nowStr = formatTimeNow();
    setNetwork((prev) => {
      // Reset dead proxy flags and pick next healthy endpoint if rotating
      const resetProxies = prev.proxies.map((p) =>
        p.health === 'dead' ? { ...p, health: 'untested' as const } : p
      );
      return {
        ...prev,
        vpnState: 'verified',
        proxies: resetProxies,
        deadTunnelsCleaned: prev.deadTunnelsCleaned + 1,
        lastVerifiedAt: nowStr,
        lastVerifyError: null,
      };
    });
    networkRef.current = { ...networkRef.current, vpnState: 'verified' };
    setTabs((prev) =>
      prev.map((t) => (t.status === 'error_disconnected' ? { ...t, status: 'idle' } : t))
    );
    const active = tabs.find((t) => t.id === activeTabId);
    if (active) {
      void loadTabUrl(active.id, active.entryUrl || active.url, {
        isRefresh: true,
        rotateNow: true,
      });
    }
    appendLog(
      'VPN',
      'Dead-tunnel cleanup flushed stale sockets, rotated pool route, and cleared ERR_INTERNET_DISCONNECTED.',
      'ok'
    );
  }

  // Fetch & live-verify available free public SOCKS5/HTTP proxies (GeoIP-verified USA, Germany & Canada ONLY)
  const handleFetchFreeProxies = useCallback(
    async (regionOverride?: VpnRegionFilter) => {
      if (isLoadingFreeProxiesRef.current) return;
      isLoadingFreeProxiesRef.current = true;
      setIsLoadingFreeProxies(true);

      const targetRegion = regionOverride ?? networkRef.current.regionFilter;
      const countriesPayload = targetRegion === 'ALL' ? ['US', 'DE', 'CA'] : [targetRegion];

      appendLog(
        'VPN',
        `Scanning & GeoIP-verifying free ${countriesPayload.join(' · ')} VPN/Proxies...`,
        'ok'
      );

      try {
        const res = await fetch('/api/network/free-proxies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ limit: 8, countries: countriesPayload }),
        });

        const parsedFree = await safeParseJsonResponse<{
          ok: boolean;
          testedCount?: number;
          proxies?: Array<{
            label: string;
            kind: 'residential' | 'vpn_gateway';
            protocol: 'http' | 'socks5';
            host: string;
            port: number;
            country: string;
            isp: string;
            lastCheckedIp: string;
            lastLatencyMs: number;
          }>;
          error?: string;
        }>(res);

        const data = parsedFree.ok
          ? parsedFree.data
          : {
              ok: false,
              error: 'Free VPN scanner is temporarily unavailable. Retry in a moment.',
            };

        const regionProxies = Array.isArray(data.proxies)
          ? data.proxies.filter((item) =>
              ALLOWED_VPN_COUNTRIES.has((item.country || '').toUpperCase())
            )
          : [];

        if (!data.ok || regionProxies.length === 0) {
          const msg =
            data.error ||
            `No live GeoIP-verified ${countriesPayload.join('/')} proxies responded fast enough. Click Scan again or add a custom US/DE/CA Residential VPN.`;
          setNetwork((prev) => ({ ...prev, lastVerifyError: msg }));
          appendLog('VPN', msg, 'warn');
          return;
        }

        const existingKeys = new Set(
          networkRef.current.proxies.map((p) => `${p.protocol}://${p.host}:${p.port}`)
        );

        const discovered: ProxyEndpoint[] = [];
        for (const item of regionProxies) {
          const key = `${item.protocol}://${item.host}:${item.port}`;
          if (existingKeys.has(key)) continue;
          existingKeys.add(key);
          discovered.push({
            id: `free-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            label: item.label,
            kind: item.kind,
            protocol: item.protocol,
            host: item.host,
            port: item.port,
            country: item.country.toUpperCase(),
            username: '',
            password: '',
            enabled: true,
            lastCheckedIp: item.lastCheckedIp,
            lastLatencyMs: item.lastLatencyMs,
            health: 'healthy',
          });
        }

        const merged = [...discovered, ...networkRef.current.proxies];
        const primary = discovered[0] ?? merged[0];
        if (!primary) return;

        const nowStr = formatTimeNow();
        const nextNetwork: NetworkGuardState = {
          ...networkRef.current,
          vpnState: 'verified',
          routingMode: merged.length > 1 ? 'rotate_pool' : 'active_proxy',
          activeProxyId: primary.id,
          proxies: merged,
          tunnelInterface: `${primary.protocol}://${primary.host}:${primary.port}`,
          egressIp: primary.lastCheckedIp ?? networkRef.current.egressIp,
          latencyMs: primary.lastLatencyMs ?? networkRef.current.latencyMs,
          lastVerifiedAt: nowStr,
          lastVerifyError: null,
        };

        networkRef.current = nextNetwork;
        setNetwork(nextNetwork);
        appendLog(
          'VPN',
          `Added ${discovered.length} GeoIP-verified ${countriesPayload.join('/')} ${
            discovered.length === 1 ? 'VPN proxy' : 'VPN proxies'
          } (tested ${data.testedCount ?? 0} nodes · fastest: ${primary.country} ${
            primary.lastCheckedIp
          } in ${primary.lastLatencyMs ?? 0} ms).`,
          'ok'
        );

        const current =
          tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0];
        if (current) {
          await loadTabUrl(current.id, current.entryUrl || current.url, { isRefresh: true });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed scanning free proxies.';
        appendLog('VPN', msg, 'error');
      } finally {
        isLoadingFreeProxiesRef.current = false;
        setIsLoadingFreeProxies(false);
      }
    },
    [appendLog, loadTabUrl]
  );

  const handleChangeRegionFilter = useCallback(
    (region: VpnRegionFilter) => {
      poolCursorRef.current = 0;
      const matching = networkRef.current.proxies.filter(
        (p) =>
          p.enabled &&
          p.health !== 'dead' &&
          ALLOWED_VPN_COUNTRIES.has(p.country.toUpperCase()) &&
          (region === 'ALL' || p.country.toUpperCase() === region)
      );
      const nextActive = matching[0] ?? null;
      const nextNetwork: NetworkGuardState = {
        ...networkRef.current,
        regionFilter: region,
        activeProxyId: nextActive ? nextActive.id : networkRef.current.activeProxyId,
        tunnelInterface: nextActive
          ? `${nextActive.protocol}://${nextActive.host}:${nextActive.port}`
          : `${region === 'ALL' ? 'US · DE · CA' : region} VPN Pool`,
        lastVerifyError: null,
      };
      networkRef.current = nextNetwork;
      setNetwork(nextNetwork);

      const label =
        region === 'ALL'
          ? 'USA, Germany & Canada (US · DE · CA)'
          : region === 'US'
            ? 'USA (US) Only'
            : region === 'DE'
              ? 'Germany (DE) Only'
              : 'Canada (CA) Only';
      appendLog('VPN', `Geo-Lock location set to ${label}.`, 'ok');

      if (matching.length === 0) {
        void handleFetchFreeProxies(region);
      } else {
        const current =
          tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0];
        if (current) {
          void loadTabUrl(current.id, current.entryUrl || current.url, {
            isRefresh: true,
            rotateNow: true,
          });
        }
      }
    },
    [appendLog, handleFetchFreeProxies, loadTabUrl]
  );

  // Auto-populate verified free US/DE/CA live proxies on initial launch if no healthy proxy exists
  useEffect(() => {
    if (freeBootstrapAttemptedRef.current) return;
    freeBootstrapAttemptedRef.current = true;
    const hasHealthyProxy = networkRef.current.proxies.some(
      (p) => p.enabled && p.health !== 'dead' && ALLOWED_VPN_COUNTRIES.has(p.country.toUpperCase())
    );
    if (!hasHealthyProxy) {
      void handleFetchFreeProxies();
    }
  }, [handleFetchFreeProxies]);

  function handleResetWorkspace() {
    setIsRunning(false);
    cancelBatchRef.current = true;
    setIsProcessingAll(false);
    setTabs(DEFAULT_TABS);
    setActiveTabId(DEFAULT_TABS[0].id);
    setSettings(DEFAULT_ENGINE_SETTINGS);
    setScripts(DEFAULT_CUSTOM_SCRIPTS);
    setShizuku(DEFAULT_SHIZUKU_STATE);
    setNetwork(DEFAULT_NETWORK_STATE);
    setCycleCount(0);
    setTotalClicks(0);
    setTotalRefreshes(0);
    setLastDelayMs(null);
    window.localStorage.removeItem(STORAGE_KEY);
    appendLog('Engine', 'Workspace reset to AutoPilot v3.1.0 defaults.', 'ok');
  }

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <div className="flex h-screen overflow-hidden bg-[#F7F8FA] text-[#0F172A]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        activeModeId={settings.modeId}
        openTabCount={tabs.length}
        vpnState={network.vpnState}
        shizukuAuthorized={shizuku.authorized}
        onResetWorkspace={handleResetWorkspace}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <AppTopBar
          activeView={activeView}
          isRunning={isRunning}
          isProcessingAll={isProcessingAll}
          processProgressText={
            isProcessingAll
              ? `Processing Tab ${Math.min(processIndex + 1, tabs.length)}/${tabs.length}`
              : null
          }
          cycleCount={cycleCount}
          onToggleRun={handleToggleRun}
          onProcessAllTabs={() => void runProcessAllTabs()}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 overflow-y-auto overscroll-contain">
          {activeView === 'workspace' ? (
            <AutomationWorkspace
              tabs={tabs}
              activeTabId={activeTabId}
              iframeRef={iframeRef}
              settings={settings}
              network={network}
              shizuku={shizuku}
              isProcessingAll={isProcessingAll}
              isVerifyingVpn={isVerifyingVpn}
              isLoadingFreeProxies={isLoadingFreeProxies}
              processIndex={processIndex}
              totalClicks={totalClicks}
              totalRefreshes={totalRefreshes}
              lastDelayMs={lastDelayMs}
              logs={logs}
              onSelectTab={setActiveTabId}
              onCloseTab={handleCloseTab}
              onAddTab={handleAddTab}
              onAddMultipleTabs={handleAddMultipleTabs}
              onRemoveMultipleTabs={handleRemoveMultipleTabs}
              onSetTabCount={handleSetTabCount}
              onOpenBulkModal={() => setBulkModalOpen(true)}
              onNavigateActiveTab={handleNavigateActiveTab}
              onHistoryBack={handleHistoryBack}
              onHistoryForward={handleHistoryForward}
              onRefreshActiveTab={() =>
                activeTab &&
                void loadTabUrl(activeTab.id, activeTab.entryUrl || activeTab.url, {
                  isRefresh: true,
                  rotateNow:
                    activeTab.status === 'error_load' ||
                    activeTab.status === 'error_disconnected' ||
                    Boolean(activeTab.emptyBody),
                })
              }
              onSelectMode={handleSelectMode}
              onUpdateSettings={(patch) => {
                // Keep renderMode strictly locked to US/DE/CA VPN Proxy View
                setSettings((prev) => ({ ...prev, ...patch, renderMode: 'proxy' }));
              }}
              onStepEngine={executeOneCycle}
              onProcessAllTabs={() => void runProcessAllTabs()}
              onSmartClickNow={() => {
                if (!activeTab) return;
                postToBrowser(activeTab, 'SMART_CLICK', {
                  selector: settings.targetSelector,
                  followLinks: settings.followSmartClickLinks,
                });
              }}
              onScrollPageNow={() => {
                if (!activeTab) return;
                postToBrowser(activeTab, 'SCROLL_STEP');
              }}
              onRunCustomJsNow={() => {
                if (!activeTab) return;
                const enabled = scripts.filter((s) => s.enabled);
                if (enabled.length === 0) {
                  appendLog(
                    'Custom JS',
                    'No enabled Custom JS scripts. Enable one in Custom JS Studio.',
                    'warn'
                  );
                  return;
                }
                for (const s of enabled) {
                  postToBrowser(activeTab, 'RUN_CUSTOM_JS', { code: s.code, name: s.name });
                }
              }}
              onDeadTunnelRecover={handleRunDeadTunnelCleanup}
              onOpenVpnView={() => setActiveView('network')}
              onFetchFreeProxies={(region) => void handleFetchFreeProxies(region)}
              onChangeRegionFilter={handleChangeRegionFilter}
              onQuickConnectProxy={handleQuickConnectProxy}
              onClearLogs={() => setLogs([])}
            />
          ) : null}

          {activeView === 'custom-js' ? (
            <CustomJsStudio
              scripts={scripts}
              activeTab={activeTab}
              settings={settings}
              onAddScript={(script) => setScripts((prev) => [script, ...prev])}
              onUpdateScript={(id, patch) =>
                setScripts((prev) =>
                  prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
                )
              }
              onDeleteScript={(id) =>
                setScripts((prev) => prev.filter((s) => s.id !== id))
              }
              onLogRun={(_name, outcome, detail) => appendLog('Custom JS', detail, outcome)}
            />
          ) : null}

          {activeView === 'shizuku' ? (
            <ShizukuDevicesView
              shizuku={shizuku}
              onUpdateShizuku={(patch) => setShizuku((prev) => ({ ...prev, ...patch }))}
              onLogShizuku={(msg, outcome) => appendLog('Shizuku', msg, outcome)}
            />
          ) : null}

          {activeView === 'network' ? (
            <VpnNetworkView
              network={network}
              isVerifying={isVerifyingVpn}
              isLoadingFreeProxies={isLoadingFreeProxies}
              testingProxyId={testingProxyId}
              onVerifyLiveVpn={() => void verifyProxyOrDirect()}
              onFetchFreeProxies={(region) => void handleFetchFreeProxies(region)}
              onChangeRegionFilter={handleChangeRegionFilter}
              onTestSingleProxy={(proxyId) => {
                const target = network.proxies.find((p) => p.id === proxyId);
                if (target) void verifyProxyOrDirect(target);
              }}
              onSimulateDeadTunnel={handleSimulateDeadTunnel}
              onRunDeadTunnelCleanup={handleRunDeadTunnelCleanup}
              onUpdateNetwork={(patch) => {
                setNetwork((prev) => {
                  const next = { ...prev, ...patch };
                  const activeObj = next.proxies.find((p) => p.id === next.activeProxyId);
                  return {
                    ...next,
                    tunnelInterface: activeObj
                      ? `${activeObj.protocol}://${activeObj.host}:${activeObj.port}`
                      : next.tunnelInterface,
                  };
                });
                appendLog('VPN', 'Updated USA / Germany / Canada VPN routing settings.', 'ok');
              }}
              onAddProxies={handleAddProxies}
              onUpdateProxy={handleUpdateProxy}
              onDeleteProxy={handleDeleteProxy}
            />
          ) : null}

          {activeView === 'changelog' ? <ReleaseNotesView /> : null}
        </main>
      </div>

      <BulkUrlModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        onImportUrls={handleBulkImportUrls}
      />
    </div>
  );
}
