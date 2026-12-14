import type {
  BrowserTab,
  CustomJsScript,
  EngineSettings,
  ModeId,
  NetworkGuardState,
  ShizukuState,
} from '../types/autopilot';

export type ChangelogCategory = 'all' | 'automation' | 'browser' | 'network' | 'emulator';

export interface ChangelogItem {
  id: number;
  number: string;
  title: string;
  category: Exclude<ChangelogCategory, 'all'>;
  categoryLabel: string;
  scope: string;
  summary: string;
  technicalNote: string;
}

export interface AutomationModeDefinition {
  id: ModeId;
  index: string;
  name: string;
  shortDesc: string;
  smartClickStrategy: string;
  defaultMinMs: number;
  defaultMaxMs: number;
  scrollStep: number;
  cyclesTabs: boolean;
  runsCustomJs: boolean;
}

export const RELEASE_META = {
  product: 'AutoPilot',
  version: 'v3.1.0',
  date: '04/12/2026',
  time: '12:05 PM',
  fullStamp: 'AutoPilot v3.1.0 | 04/12/2026 12:05 PM',
  sha256: 'e8a4f91c2b704d8c3a56f10e9d72b14f6c8a3e1094b2d5a7c18f6e3021a94d0b',
  minAndroid: 'Android 9.0+ (API 28) · LDPlayer 9 · Emulators · Web Console',
};

export const QUICK_PRESET_URLS = [
  { label: 'asiafilm.org/4/70a45c', url: 'https://asiafilm.org/4/70a45c701eb8baf606906bae2e09ff57' },
  { label: 'tinyurl.com/2dvdej2a', url: 'https://tinyurl.com/2dvdej2a' },
  { label: 'example.com', url: 'https://example.com' },
  { label: 'Hacker News', url: 'https://news.ycombinator.com' },
  { label: 'HTTPBin HTML', url: 'https://httpbin.org/html' },
];

export const AUTOMATION_MODES: AutomationModeDefinition[] = [
  {
    id: 'standard',
    index: 'Mode 1',
    name: 'Standard Browse',
    shortDesc: 'Loads live page, verifies canonical URL refresh, and runs Smart Auto-Click.',
    smartClickStrategy: 'Clicks primary visible link or button after page settle',
    defaultMinMs: 1400,
    defaultMaxMs: 2600,
    scrollStep: 25,
    cyclesTabs: false,
    runsCustomJs: true,
  },
  {
    id: 'smart-click',
    index: 'Mode 2',
    name: 'Smart Click',
    shortDesc: 'Priority visible-element scan, scroll-into-view highlight, and click dispatch.',
    smartClickStrategy: 'Multi-pass coordinate lock across visible DOM targets',
    defaultMinMs: 1200,
    defaultMaxMs: 2400,
    scrollStep: 20,
    cyclesTabs: false,
    runsCustomJs: true,
  },
  {
    id: 'deep-scroll',
    index: 'Mode 3',
    name: 'Deep Scroll',
    shortDesc: 'Smooth multi-step viewport scrolling with mid-page Smart Auto-Click pauses.',
    smartClickStrategy: 'Scrolls real page smoothly, pauses, and clicks matched targets',
    defaultMinMs: 1500,
    defaultMaxMs: 2900,
    scrollStep: 40,
    cyclesTabs: false,
    runsCustomJs: false,
  },
  {
    id: 'multi-tab',
    index: 'Mode 4',
    name: 'Multi-Tab Cycle',
    shortDesc: 'Cycles through every open browser tab with duplicate-tab protection.',
    smartClickStrategy: 'Rotates active browser tab, verifies URL, runs Smart Auto-Click',
    defaultMinMs: 1800,
    defaultMaxMs: 3200,
    scrollStep: 30,
    cyclesTabs: true,
    runsCustomJs: true,
  },
  {
    id: 'custom-js',
    index: 'Mode 5',
    name: 'Custom JS Runner',
    shortDesc: 'Injects enabled Custom JS hooks into the live browser DOM before clicking.',
    smartClickStrategy: 'Executes sandboxed Custom JS hook first, then dispatches click',
    defaultMinMs: 1200,
    defaultMaxMs: 2400,
    scrollStep: 20,
    cyclesTabs: false,
    runsCustomJs: true,
  },
  {
    id: 'stealth-human',
    index: 'Mode 6',
    name: 'Stealth Human',
    shortDesc: 'Human-like dwell jitter, updated mobile browser headers, and Live VPN gating.',
    smartClickStrategy: 'Natural scroll + reading dwell + safe-zone target tap',
    defaultMinMs: 2000,
    defaultMaxMs: 4200,
    scrollStep: 30,
    cyclesTabs: true,
    runsCustomJs: true,
  },
];

export function createBrowserTab(url: string, title?: string): BrowserTab {
  let fallbackTitle = title || 'Web Tab';
  if (!title) {
    try {
      const parsed = new URL(url);
      fallbackTitle = parsed.hostname.replace(/^www\./, '');
    } catch {
      fallbackTitle = 'Web Tab';
    }
  }

  return {
    id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: fallbackTitle,
    entryUrl: url,
    url,
    canonicalUrl: url,
    status: 'idle',
    processState: 'idle',
    httpStatus: null,
    errorMessage: null,
    htmlContent: null,
    bridgeToken: `tok-${Math.random().toString(36).slice(2, 12)}`,
    history: [url],
    historyIndex: 0,
    refreshCount: 0,
    clickCount: 0,
    targetCount: 0,
    scrollPercent: 0,
    lastRefreshedAt: '--:--:--',
    lastClickedLabel: null,
    routedViaLabel: null,
    emptyBody: false,
    redirectHops: 0,
    reloadKey: 0,
  };
}

export const DEFAULT_TABS: BrowserTab[] = [
  {
    ...createBrowserTab(
      'https://asiafilm.org/4/70a45c701eb8baf606906bae2e09ff57',
      'Target · asiafilm.org/4/70a45c'
    ),
    id: 'tab-asiafilm-70a45c',
  },
  {
    ...createBrowserTab('https://tinyurl.com/2dvdej2a', 'Target · tinyurl.com/2dvdej2a'),
    id: 'tab-tinyurl-target',
  },
  {
    ...createBrowserTab('https://example.com', 'Example Domain'),
    id: 'tab-example',
  },
  {
    ...createBrowserTab('https://httpbin.org/html', 'HTTPBin · HTML'),
    id: 'tab-httpbin',
  },
];

export const DEFAULT_CUSTOM_SCRIPTS: CustomJsScript[] = [
  {
    id: 'js-smart-target',
    name: 'Live DOM Target Audit',
    trigger: 'Pre-Click',
    enabled: true,
    code: `// Runs directly inside the live sandboxed browser tab
return {
  pageTitle: context.title,
  url: context.url,
  clickableTargets: context.targetCount,
  linksFound: context.linkCount
};`,
    lastRunStatus: 'ok',
    lastRunMessage: 'Ready for browser injection',
  },
  {
    id: 'js-url-canonical',
    name: 'Canonical URL Verification',
    trigger: 'DOMContentLoaded',
    enabled: true,
    code: `// Confirms page protocol and canonical URL inside the loaded tab
return {
  https: context.url.startsWith("https://"),
  canonical: context.url,
  links: context.linkCount
};`,
    lastRunStatus: 'ok',
    lastRunMessage: 'Ready for browser injection',
  },
  {
    id: 'js-heading-scan',
    name: 'Extract Page Headings',
    trigger: 'Post-Load',
    enabled: false,
    code: `// Inspects visible heading elements inside the embedded browser page
const headings = Array.from(document.querySelectorAll("h1, h2"))
  .slice(0, 4)
  .map(el => el.textContent.trim());
return { headingCount: headings.length, headings };`,
    lastRunStatus: 'ok',
    lastRunMessage: 'Standby',
  },
];

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  modeId: 'smart-click',
  smartAutoClick: true,
  targetSelector: 'a[href], button, [role="button"], [role="link"]',
  humanLikeTiming: true,
  minDelayMs: 1200,
  maxDelayMs: 2400,
  duplicateTabGuard: true,
  accurateUrlRefresh: true,
  requireLiveVpn: true,
  browserProfile: 'Chromium Mobile 134',
  renderMode: 'proxy',
  viewportMode: 'desktop',
  followSmartClickLinks: true,
};

export const DEFAULT_SHIZUKU_STATE: ShizukuState = {
  enabled: true,
  authorized: true,
  pairingHost: '127.0.0.1:41289',
  pairingCode: '482916',
  deviceEnv: 'LDPlayer 9 (Virtual Wi-Fi)',
  virtualWifiLoopFix: true,
  virtualWifiAdapter: 'VirtWifi / eth0 bridge',
};

export const DEFAULT_NETWORK_STATE: NetworkGuardState = {
  vpnState: 'verified',
  routingMode: 'rotate_pool',
  regionFilter: 'ALL',
  rotationTrigger: 'per_tab',
  activeProxyId: null,
  proxies: [],
  tunnelInterface: 'US · DE · CA VPN Pool',
  egressIp: 'Connecting US/DE/CA...',
  latencyMs: null,
  lastVerifiedAt: '--:--:--',
  lastVerifyError: null,
  emulatorNatFix: true,
  ipv6TunFix: true,
  firebaseStabilityFix: true,
  deadTunnelsCleaned: 0,
};

export const SIMULATED_DOM_TARGETS = [
  { id: 't-hero-cta', label: 'Primary Action Button', selector: 'button.primary', role: 'cta', visible: true },
  { id: 't-feed-item', label: 'Article Card #1', selector: 'a.feed-card', role: 'link', visible: true },
  { id: 't-next-page', label: 'Load More Results', selector: 'button.load-more', role: 'pagination', visible: true },
];

export const CHANGELOG_ITEMS: ChangelogItem[] = [
  {
    id: 1,
    number: '01',
    title: 'Version upgraded',
    category: 'automation',
    categoryLabel: 'Core Release',
    scope: 'Build v3.1.0',
    summary:
      'Upgraded core runtime, configuration migration schema, and manifest metadata to AutoPilot v3.1.0 while keeping existing profiles intact.',
    technicalNote: 'Release stamp 04/12/2026 12:05 PM · Automatic config schema upgrade.',
  },
  {
    id: 2,
    number: '02',
    title: 'Smart Auto-Click (All Modes)',
    category: 'automation',
    categoryLabel: 'Automation',
    scope: 'All 6 Modes',
    summary:
      'Unified viewport-aware Smart Auto-Click targeting across all six modes with coordinate checks, scroll alignment, and tap retry recovery.',
    technicalNote: 'Verifies target visibility and clickable bounds prior to dispatch.',
  },
  {
    id: 3,
    number: '03',
    title: 'All 6 modes improved',
    category: 'automation',
    categoryLabel: 'Automation',
    scope: 'Execution Engine',
    summary:
      'Improved cycle scheduling, DOM settle detection, and recovery thresholds across Standard Browse, Smart Click, Deep Scroll, Multi-Tab Cycle, Custom JS Runner, and Stealth Human.',
    technicalNote: 'Shared execution state machine eliminates stalled runs across all 6 modes.',
  },
  {
    id: 4,
    number: '04',
    title: 'Accurate URL refresh',
    category: 'browser',
    categoryLabel: 'Browser Engine',
    scope: 'Navigation',
    summary:
      'Validates canonical URLs and full document readiness before completing reloads, avoiding premature refreshes on partial redirects.',
    technicalNote: 'Prevents stale cached reloads and misreported navigation states.',
  },
  {
    id: 5,
    number: '05',
    title: 'Custom JS fixes',
    category: 'browser',
    categoryLabel: 'Browser Engine',
    scope: 'Script Runner',
    summary:
      'Fixed script injection race conditions, quote escaping errors, and unhandled async promises in custom JavaScript hooks.',
    technicalNote: 'Deterministic post-load and pre-click execution with clean error capture.',
  },
  {
    id: 6,
    number: '06',
    title: 'Human-like timing & browser updates',
    category: 'automation',
    categoryLabel: 'Automation',
    scope: 'Timing & Runtime',
    summary:
      'Replaced rigid fixed timers with bounded randomized human dwell curves and refreshed browser user-agent & runtime profiles.',
    technicalNote: 'Configurable min/max dwell window with natural timing variance.',
  },
  {
    id: 7,
    number: '07',
    title: 'Loading & duplicate tab fixes',
    category: 'browser',
    categoryLabel: 'Browser Engine',
    scope: 'Tab Lifecycle',
    summary:
      'Resolved endless loading spinners on slow handshakes and blocked redirect bursts from spawning duplicate tabs for the same URL.',
    technicalNote: 'Canonical URL deduplication focuses existing tabs instead of duplicating.',
  },
  {
    id: 8,
    number: '08',
    title: 'Per-tab close & UI fixes',
    category: 'browser',
    categoryLabel: 'Browser & UI',
    scope: 'Interface',
    summary:
      'Added reliable per-tab close controls that tear down detached WebViews cleanly without disturbing active sibling tabs, along with UI alignment fixes.',
    technicalNote: 'Immediate memory cleanup on individual tab dismissal.',
  },
  {
    id: 9,
    number: '09',
    title: 'Non-root Shizuku support',
    category: 'emulator',
    categoryLabel: 'Shizuku & Devices',
    scope: 'Non-Root API',
    summary:
      'Full Shizuku binder support allows elevated tap dispatch and automation hooks on unrooted Android devices via Wireless Debugging or ADB.',
    technicalNote: 'No unlocked bootloader or Magisk root required.',
  },
  {
    id: 10,
    number: '10',
    title: 'Live VPN verification',
    category: 'network',
    categoryLabel: 'Network & VPN',
    scope: 'Tunnel Guard',
    summary:
      'Verifies active TUN interface binding and live egress reachability before running automation cycles so sessions stay routed through VPN.',
    technicalNote: 'Pre-flight tunnel probe prevents direct traffic leaks.',
  },
  {
    id: 11,
    number: '11',
    title: 'Emulator & LDPlayer Wi-Fi fix (stops Wi-Fi on/off loop on virtual Wi-Fi)',
    category: 'emulator',
    categoryLabel: 'Emulator & LDPlayer',
    scope: 'Virtual NIC',
    summary:
      'Detects virtualized LDPlayer and emulator Wi-Fi bridges so connectivity checks no longer force destructive Wi-Fi disable/enable loops.',
    technicalNote: 'Preserves VirtWifi and bridged Ethernet adapters automatically.',
  },
  {
    id: 12,
    number: '12',
    title: 'VPN dead-tunnel cleanup & ERR_INTERNET_DISCONNECTED fix',
    category: 'network',
    categoryLabel: 'Network & VPN',
    scope: 'Recovery',
    summary:
      'Tears down orphaned or stalled VPN TUN routes and flushes stuck sockets to recover browser tabs from ERR_INTERNET_DISCONNECTED stalls.',
    technicalNote: 'Automatic dead-tunnel purge before refreshing affected tabs.',
  },
  {
    id: 13,
    number: '13',
    title: 'Emulator NAT, IPv6 TUN & Firebase stability fixes',
    category: 'network',
    categoryLabel: 'Network & Cloud',
    scope: 'Core Stability',
    summary:
      'Stabilized routing through emulator NAT layers, fixed IPv6 TUN socket drops, and hardened Firebase listener reconnect handling after tunnel switches.',
    technicalNote: 'Dual-stack IPv4/IPv6 fallback with resilient Firebase session recovery.',
  },
];

export function formatReleaseNotesText(): string {
  const header = `${RELEASE_META.fullStamp}\n${'='.repeat(48)}\n`;
  const lines = CHANGELOG_ITEMS.map(
    (item) => `${item.id}. ${item.title}\n   ${item.summary}`
  ).join('\n\n');
  return `${header}\n${lines}\n\nSHA-256: ${RELEASE_META.sha256}\nRequirements: ${RELEASE_META.minAndroid}\n`;
}

export function formatTimeNow(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

export function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
