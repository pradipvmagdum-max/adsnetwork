export type AppView = 'workspace' | 'custom-js' | 'shizuku' | 'network' | 'changelog';

export type ModeId =
  | 'standard'
  | 'smart-click'
  | 'deep-scroll'
  | 'multi-tab'
  | 'custom-js'
  | 'stealth-human';

export type BrowserProfile =
  | 'Chromium Mobile 134'
  | 'Android WebView 134'
  | 'Desktop Linux Chrome';

export type BrowserRenderMode = 'proxy' | 'direct';
export type ViewportDeviceMode = 'desktop' | 'mobile';

export type TabStatus = 'idle' | 'ready' | 'loading' | 'error_disconnected' | 'error_load';
export type TabProcessState = 'idle' | 'queued' | 'processing' | 'done' | 'error';

export type ProxyProtocol = 'http' | 'https' | 'socks5';
export type ProxyKind = 'residential' | 'vpn_gateway' | 'datacenter';
export type NetworkRoutingMode = 'active_proxy' | 'rotate_pool';
export type VpnRegionFilter = 'ALL' | 'US' | 'DE' | 'CA';
export type ProxyRotationTrigger = 'per_tab' | 'per_refresh' | 'per_process_all';

export interface ProxyEndpoint {
  id: string;
  label: string;
  kind: ProxyKind;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  country: string;
  username: string;
  /** Kept in memory only; never persisted to localStorage */
  password: string;
  enabled: boolean;
  lastCheckedIp: string | null;
  lastLatencyMs: number | null;
  health: 'untested' | 'healthy' | 'dead';
}

export interface BrowserTab {
  id: string;
  title: string;
  entryUrl: string;
  url: string;
  canonicalUrl: string;
  status: TabStatus;
  processState: TabProcessState;
  httpStatus: number | null;
  errorMessage: string | null;
  htmlContent: string | null;
  bridgeToken: string;
  history: string[];
  historyIndex: number;
  refreshCount: number;
  clickCount: number;
  targetCount: number;
  scrollPercent: number;
  lastRefreshedAt: string;
  lastClickedLabel: string | null;
  routedViaLabel: string | null;
  emptyBody?: boolean;
  frameBlocked?: boolean;
  redirectHops?: number;
  reloadKey: number;
}

export interface CustomJsScript {
  id: string;
  name: string;
  trigger: 'DOMContentLoaded' | 'Post-Load' | 'Pre-Click';
  enabled: boolean;
  code: string;
  lastRunStatus?: 'ok' | 'error';
  lastRunMessage?: string;
}

export type VpnTunnelState = 'verified' | 'dead_tunnel' | 'unverified';

export type DeviceEnvironment =
  | 'Physical Android (Shizuku Non-Root)'
  | 'LDPlayer 9 (Virtual Wi-Fi)'
  | 'Android Emulator (NAT / IPv6 TUN)';

export interface EngineSettings {
  modeId: ModeId;
  smartAutoClick: boolean;
  targetSelector: string;
  humanLikeTiming: boolean;
  minDelayMs: number;
  maxDelayMs: number;
  duplicateTabGuard: boolean;
  accurateUrlRefresh: boolean;
  requireLiveVpn: boolean;
  browserProfile: BrowserProfile;
  renderMode: BrowserRenderMode;
  viewportMode: ViewportDeviceMode;
  followSmartClickLinks: boolean;
}

export interface ShizukuState {
  enabled: boolean;
  authorized: boolean;
  pairingHost: string;
  pairingCode: string;
  deviceEnv: DeviceEnvironment;
  virtualWifiLoopFix: boolean;
  virtualWifiAdapter: string;
}

export interface NetworkGuardState {
  vpnState: VpnTunnelState;
  routingMode: NetworkRoutingMode;
  regionFilter: VpnRegionFilter;
  rotationTrigger: ProxyRotationTrigger;
  activeProxyId: string | null;
  proxies: ProxyEndpoint[];
  tunnelInterface: string;
  egressIp: string;
  latencyMs: number | null;
  lastVerifiedAt: string;
  lastVerifyError: string | null;
  emulatorNatFix: boolean;
  ipv6TunFix: boolean;
  firebaseStabilityFix: boolean;
  deadTunnelsCleaned: number;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  source: 'Engine' | 'Tab' | 'Custom JS' | 'Shizuku' | 'VPN';
  message: string;
  outcome: 'ok' | 'warn' | 'error';
}
