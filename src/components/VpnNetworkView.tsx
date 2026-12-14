import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Globe,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  NetworkGuardState,
  NetworkRoutingMode,
  ProxyEndpoint,
  ProxyKind,
  ProxyProtocol,
  ProxyRotationTrigger,
  VpnRegionFilter,
} from '../types/autopilot';

interface VpnNetworkViewProps {
  network: NetworkGuardState;
  isVerifying: boolean;
  isLoadingFreeProxies: boolean;
  testingProxyId: string | null;
  onVerifyLiveVpn: () => void;
  onFetchFreeProxies: (regionOverride?: VpnRegionFilter) => void;
  onChangeRegionFilter: (region: VpnRegionFilter) => void;
  onTestSingleProxy: (proxyId: string) => void;
  onSimulateDeadTunnel: () => void;
  onRunDeadTunnelCleanup: () => void;
  onUpdateNetwork: (patch: Partial<NetworkGuardState>) => void;
  onAddProxies: (endpoints: ProxyEndpoint[]) => void;
  onUpdateProxy: (id: string, patch: Partial<ProxyEndpoint>) => void;
  onDeleteProxy: (id: string) => void;
}

function parseProxyLine(
  rawLine: string,
  defaultProtocol: ProxyProtocol,
  defaultKind: ProxyKind
): ProxyEndpoint | null {
  const line = rawLine.trim();
  if (!line) return null;

  // Format 1: protocol://user:pass@host:port or protocol://host:port
  if (/^(http|https|socks5):\/\//i.test(line)) {
    try {
      const parsed = new URL(line);
      const protocol = parsed.protocol.replace(':', '').toLowerCase() as ProxyProtocol;
      const port = Number(parsed.port) || (protocol === 'https' ? 443 : protocol === 'socks5' ? 1080 : 8080);
      if (!parsed.hostname || port < 1 || port > 65535) return null;
      return {
        id: `prx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `${defaultKind === 'residential' ? 'Residential' : defaultKind === 'vpn_gateway' ? 'VPN' : 'Proxy'} · ${parsed.hostname}`,
        kind: defaultKind,
        protocol,
        host: parsed.hostname,
        port,
        country: 'US',
        username: decodeURIComponent(parsed.username || ''),
        password: decodeURIComponent(parsed.password || ''),
        enabled: true,
        lastCheckedIp: null,
        lastLatencyMs: null,
        health: 'untested',
      };
    } catch {
      return null;
    }
  }

  // Format 2: host:port:username:password or host:port
  const parts = line.split(':');
  if (parts.length >= 2) {
    const host = parts[0].trim();
    const port = Number(parts[1].trim());
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    const username = parts[2] ? parts[2].trim() : '';
    const password = parts.length > 3 ? parts.slice(3).join(':').trim() : '';
    return {
      id: `prx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `${defaultKind === 'residential' ? 'Residential' : defaultKind === 'vpn_gateway' ? 'VPN' : 'Proxy'} · ${host}`,
      kind: defaultKind,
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

  return null;
}

export function VpnNetworkView({
  network,
  isVerifying,
  isLoadingFreeProxies,
  testingProxyId,
  onVerifyLiveVpn,
  onFetchFreeProxies,
  onChangeRegionFilter,
  onTestSingleProxy,
  onSimulateDeadTunnel,
  onRunDeadTunnelCleanup,
  onUpdateNetwork,
  onAddProxies,
  onUpdateProxy,
  onDeleteProxy,
}: VpnNetworkViewProps) {
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<ProxyKind>('residential');
  const [protocol, setProtocol] = useState<ProxyProtocol>('http');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('8080');
  const [country, setCountry] = useState('US');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [bulkLines, setBulkLines] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [showBulkPaste, setShowBulkPaste] = useState(false);

  const activeProxy = network.proxies.find((p) => p.id === network.activeProxyId) ?? null;
  const enabledPoolCount = network.proxies.filter((p) => p.enabled).length;

  function handleAddSingleProxy(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleanHost = host.trim();
    const portNum = Number(port);

    if (!cleanHost) {
      setFormError('Enter a valid public proxy or VPN gateway hostname/IP.');
      return;
    }
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setFormError('Port must be a number between 1 and 65535.');
      return;
    }

    const endpoint: ProxyEndpoint = {
      id: `prx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label:
        label.trim() ||
        `${kind === 'residential' ? 'Residential' : kind === 'vpn_gateway' ? 'VPN Gateway' : 'Proxy'} · ${cleanHost}`,
      kind,
      protocol,
      host: cleanHost,
      port: portNum,
      country: country.trim() || 'Auto',
      username: username.trim(),
      password,
      enabled: true,
      lastCheckedIp: null,
      lastLatencyMs: null,
      health: 'untested',
    };

    setFormError(null);
    onAddProxies([endpoint]);
    setLabel('');
    setHost('');
    setUsername('');
    setPassword('');
  }

  function handleBulkAdd() {
    const lines = bulkLines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed = lines
      .map((line) => parseProxyLine(line, protocol, kind))
      .filter((item): item is ProxyEndpoint => item !== null);

    if (parsed.length === 0) {
      setFormError(
        'No valid endpoints parsed. Use host:port:user:pass or socks5://user:pass@host:port.'
      );
      return;
    }

    setFormError(null);
    onAddProxies(parsed);
    setBulkLines('');
    setShowBulkPaste(false);
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 p-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
            Residential VPN, Proxy Pool &amp; Live Tunnel Guard
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Route all embedded browser tabs and Process All batches through USA, Canada &amp;
            Germany (US · CA · DE) Residential VPNs or SOCKS5/HTTP proxies with live egress IP
            verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLoadingFreeProxies}
            onClick={() => onFetchFreeProxies()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#1E293B] disabled:opacity-60"
          >
            <Globe
              className={`h-4 w-4 ${isLoadingFreeProxies ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {isLoadingFreeProxies
                ? 'Scanning US / DE / CA VPNs...'
                : network.regionFilter === 'ALL'
                  ? 'Add Free US / DE / CA VPNs'
                  : `Add Free ${network.regionFilter} VPNs`}
            </span>
          </button>

          <button
            type="button"
            disabled={isVerifying}
            onClick={onVerifyLiveVpn}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>{isVerifying ? 'Verifying Egress IP...' : 'Verify Live Egress IP'}</span>
          </button>

          <button
            type="button"
            onClick={onRunDeadTunnelCleanup}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-[#F7F8FA]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dead-Tunnel Cleanup</span>
          </button>
        </div>
      </div>

      {/* Top 4-column real telemetry overview */}
      <div className="grid grid-cols-2 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Tunnel status</p>
          <p
            className={`mt-1 font-display text-lg font-semibold ${
              network.vpnState === 'verified'
                ? 'text-[#15803D]'
                : network.vpnState === 'dead_tunnel'
                  ? 'text-[#DC2626]'
                  : 'text-[#B45309]'
            }`}
          >
            {network.vpnState === 'verified'
              ? 'Live & Verified'
              : network.vpnState === 'dead_tunnel'
                ? 'Dead Tunnel'
                : 'Unverified'}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
            Checked: {network.lastVerifiedAt}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Verified egress IP</p>
          <p className="mt-1 truncate font-mono text-base font-semibold text-[#0F172A] tabular-nums">
            {network.egressIp}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
            {network.latencyMs !== null ? `RTT: ${network.latencyMs} ms` : 'Click Verify to probe'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Active outbound route</p>
          <p className="mt-1 truncate font-display text-base font-semibold text-[#0F172A]">
            {network.routingMode === 'rotate_pool'
              ? `US·DE·CA Pool (${enabledPoolCount})`
              : activeProxy
                ? activeProxy.label
                : 'Scanning US/DE/CA...'}
          </p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-[#64748B]">
            Geo-Lock: {network.regionFilter === 'ALL' ? 'USA, Germany & Canada' : network.regionFilter}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#64748B]">Dead tunnels cleaned</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {network.deadTunnelsCleaned}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            {network.emulatorNatFix ? 'NAT + ' : ''}
            {network.ipv6TunFix ? 'IPv6 TUN' : 'IPv4'} · Firebase{' '}
            {network.firebaseStabilityFix ? 'ON' : 'OFF'}
          </p>
        </div>
      </div>

      {/* Routing Mode & USA / Germany / Canada Geo-Lock Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-[#0F172A]">
              USA, Germany &amp; Canada Geo-Lock Routing
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Direct egress is blocked. Every tab load is verified to exit strictly from USA (US),
              Germany (DE), or Canada (CA).
            </p>
          </div>

          <button
            type="button"
            onClick={onSimulateDeadTunnel}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] whitespace-nowrap hover:bg-[#FEE2E2]"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Simulate Dead Tunnel</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div
              role="tablist"
              aria-label="Outbound routing mode"
              className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#F7F8FA] p-1"
            >
              {(
                [
                  { id: 'rotate_pool', label: 'Auto-Rotate US/DE/CA Pool' },
                  { id: 'active_proxy', label: 'Single US/DE/CA Proxy' },
                ] as { id: NetworkRoutingMode; label: string }[]
              ).map((option) => {
                const selected = network.routingMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onUpdateNetwork({ routingMode: option.id })}
                    className={`min-h-[40px] rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                      selected
                        ? 'bg-white text-[#1D4ED8] shadow-xs ring-1 ring-[#CBD5E1]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4">
            <div
              role="tablist"
              aria-label="Allowed VPN countries"
              className="grid grid-cols-4 gap-1 rounded-lg bg-[#F7F8FA] p-1"
            >
              {(
                [
                  { id: 'ALL', label: 'All 3' },
                  { id: 'US', label: 'USA' },
                  { id: 'DE', label: 'Germany' },
                  { id: 'CA', label: 'Canada' },
                ] as { id: VpnRegionFilter; label: string }[]
              ).map((reg) => {
                const active = network.regionFilter === reg.id;
                return (
                  <button
                    key={reg.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChangeRegionFilter(reg.id)}
                    className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-white text-[#1D4ED8] shadow-xs ring-1 ring-[#CBD5E1]'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {reg.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="rotation-trigger" className="sr-only">
              Proxy rotation trigger
            </label>
            <select
              id="rotation-trigger"
              disabled={network.routingMode !== 'rotate_pool'}
              value={network.rotationTrigger}
              onChange={(e) =>
                onUpdateNetwork({
                  rotationTrigger: e.target.value as ProxyRotationTrigger,
                })
              }
              className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-2 text-xs text-[#0F172A] disabled:opacity-50 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            >
              <option value="per_tab">Rotate IP on every Tab load</option>
              <option value="per_refresh">Rotate IP on Accurate URL Refresh</option>
              <option value="per_process_all">Rotate IP on every Process All step</option>
            </select>
          </div>
        </div>

        {network.lastVerifyError ? (
          <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
            <span className="font-mono font-semibold">Tunnel diagnostic:</span>{' '}
            {network.lastVerifyError}
          </div>
        ) : null}
      </div>

      {/* Main 12-col Grid: Add Residential VPN / Proxy (5 cols) + Active Pool Table (7 cols) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 5 cols: Add Residential VPN / SOCKS5 / HTTP Proxy */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 xl:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0F172A]">
                Add Residential VPN or Proxy
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Supports HTTP, HTTPS, and SOCKS5 residential gateways. Passwords stay in session
                memory only.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowBulkPaste((prev) => !prev);
                setFormError(null);
              }}
              className="rounded-md border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-white"
            >
              {showBulkPaste ? 'Single Form' : 'Bulk Paste'}
            </button>
          </div>

          {showBulkPaste ? (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bulk-kind" className="block text-xs font-semibold text-[#334155]">
                    Default Type
                  </label>
                  <select
                    id="bulk-kind"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ProxyKind)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="residential">Residential Proxy</option>
                    <option value="vpn_gateway">VPN SOCKS5/HTTP Gateway</option>
                    <option value="datacenter">Datacenter Proxy</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="bulk-proto"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Default Protocol
                  </label>
                  <select
                    id="bulk-proto"
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as ProxyProtocol)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="bulk-proxy-input"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Paste Endpoints (one per line)
                </label>
                <textarea
                  id="bulk-proxy-input"
                  rows={5}
                  value={bulkLines}
                  onChange={(e) => setBulkLines(e.target.value)}
                  placeholder={`socks5://user:pass@res.provider.net:1080\ngeo.resproxy.io:8000:user-session1:pass123`}
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] p-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                />
              </div>

              {formError ? <p className="text-xs font-medium text-[#DC2626]">{formError}</p> : null}

              <button
                type="button"
                onClick={handleBulkAdd}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Import Endpoints to Pool</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleAddSingleProxy} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="proxy-kind" className="block text-xs font-semibold text-[#334155]">
                    Endpoint Type
                  </label>
                  <select
                    id="proxy-kind"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as ProxyKind)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="residential">Residential Proxy</option>
                    <option value="vpn_gateway">VPN Gateway</option>
                    <option value="datacenter">Datacenter Proxy</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="proxy-protocol"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Protocol
                  </label>
                  <select
                    id="proxy-protocol"
                    value={protocol}
                    onChange={(e) => setProtocol(e.target.value as ProxyProtocol)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 text-xs text-[#0F172A]"
                  >
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-8">
                  <label htmlFor="proxy-host" className="block text-xs font-semibold text-[#334155]">
                    Proxy / VPN Host
                  </label>
                  <input
                    id="proxy-host"
                    type="text"
                    required
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="geo.residential-proxy.net"
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="col-span-4">
                  <label htmlFor="proxy-port" className="block text-xs font-semibold text-[#334155]">
                    Port
                  </label>
                  <input
                    id="proxy-port"
                    type="number"
                    required
                    min={1}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 font-mono text-xs text-[#0F172A] tabular-nums focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="proxy-label"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Profile Label
                  </label>
                  <input
                    id="proxy-label"
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="US Residential Sticky"
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="proxy-country"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    VPN Region (US / CA / DE)
                  </label>
                  <select
                    id="proxy-country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-2.5 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  >
                    <option value="US">US · United States</option>
                    <option value="CA">CA · Canada</option>
                    <option value="DE">DE · Germany</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="proxy-user" className="block text-xs font-semibold text-[#334155]">
                    Username (optional)
                  </label>
                  <input
                    id="proxy-user"
                    type="text"
                    autoComplete="off"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="user-country-us"
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="proxy-pass" className="block text-xs font-semibold text-[#334155]">
                    Password (session only)
                  </label>
                  <input
                    id="proxy-pass"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {formError ? <p className="text-xs font-medium text-[#DC2626]">{formError}</p> : null}

              <button
                type="submit"
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Endpoint &amp; Activate</span>
              </button>
            </form>
          )}
        </div>

        {/* Right 7 cols: Configured Residential VPN & Proxy Pool */}
        <div className="flex flex-col justify-between space-y-6 xl:col-span-7">
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-semibold text-[#0F172A]">
                  Configured VPN &amp; Residential Proxy Pool ({network.proxies.length})
                </h3>
                <p className="text-xs text-[#64748B]">
                  Test any endpoint live to verify real residential egress IP and latency.
                </p>
              </div>
            </div>

            {network.proxies.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <Globe className="h-7 w-7 text-[#94A3B8]" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-[#0F172A]">
                  No Residential VPN or Proxy endpoints configured yet
                </p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-[#64748B]">
                  Scan and auto-verify live free USA, Canada &amp; Germany (US · CA · DE) SOCKS5
                  &amp; HTTP proxies below, or add your own private Residential VPN gateway on the
                  left.
                </p>
                <button
                  type="button"
                  disabled={isLoadingFreeProxies}
                  onClick={() => onFetchFreeProxies()}
                  className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  <Globe
                    className={`h-4 w-4 ${isLoadingFreeProxies ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isLoadingFreeProxies
                      ? 'Scanning & Live-Testing US/DE/CA VPNs...'
                      : 'Scan & Add Free US/DE/CA VPNs'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F7F8FA] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Profile</th>
                      <th className="px-4 py-2.5 font-medium">Endpoint</th>
                      <th className="px-4 py-2.5 font-medium">Verified IP</th>
                      <th className="px-4 py-2.5 font-medium">Health</th>
                      <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {network.proxies.map((proxy) => {
                      const isActive = proxy.id === network.activeProxyId;
                      const isTesting = testingProxyId === proxy.id;
                      return (
                        <tr
                          key={proxy.id}
                          className={isActive ? 'bg-[#EFF6FF]/60' : 'hover:bg-[#F7F8FA]'}
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#0F172A]">{proxy.label}</p>
                            <p className="font-mono text-[11px] text-[#64748B]">
                              {proxy.kind === 'residential'
                                ? 'Residential'
                                : proxy.kind === 'vpn_gateway'
                                  ? 'VPN Gateway'
                                  : 'Datacenter'}{' '}
                              · {proxy.country}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#334155]">
                            {proxy.protocol}://{proxy.host}:{proxy.port}
                            {proxy.username ? (
                              <span className="block text-[10px] text-[#64748B]">
                                Auth: {proxy.username}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#0F172A] tabular-nums">
                            {proxy.lastCheckedIp ?? 'Not tested'}
                            {proxy.lastLatencyMs !== null ? (
                              <span className="block text-[10px] text-[#64748B]">
                                {proxy.lastLatencyMs} ms
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] font-semibold">
                            <span
                              className={
                                proxy.health === 'healthy'
                                  ? 'text-[#15803D]'
                                  : proxy.health === 'dead'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#64748B]'
                              }
                            >
                              {proxy.health === 'healthy'
                                ? 'Healthy'
                                : proxy.health === 'dead'
                                  ? 'Dead'
                                  : 'Untested'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateNetwork({
                                    activeProxyId: proxy.id,
                                    routingMode: network.routingMode,
                                  })
                                }
                                className={`inline-flex min-h-[30px] items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                                  isActive
                                    ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                                    : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F7F8FA]'
                                }`}
                              >
                                {isActive ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                                <span>{isActive ? 'Active' : 'Use'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={isTesting}
                                onClick={() => onTestSingleProxy(proxy.id)}
                                className="inline-flex min-h-[30px] items-center rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334155] hover:bg-[#F7F8FA] disabled:opacity-50"
                              >
                                {isTesting ? 'Testing...' : 'Test IP'}
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateProxy(proxy.id, { enabled: !proxy.enabled })
                                }
                                className="inline-flex min-h-[30px] items-center rounded-md border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-medium text-[#475569] hover:bg-[#F7F8FA]"
                              >
                                {proxy.enabled ? 'On' : 'Off'}
                              </button>

                              <button
                                type="button"
                                aria-label={`Remove ${proxy.label}`}
                                onClick={() => onDeleteProxy(proxy.id)}
                                className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-md border border-[#CBD5E1] text-[#64748B] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Update #13 Emulator NAT, IPv6 TUN & Firebase Stability */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">
              Emulator NAT, IPv6 TUN &amp; Firebase Stability (Update #13)
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[
                {
                  key: 'emulatorNatFix' as const,
                  title: 'Emulator NAT Traversal',
                  desc: 'Keeps tunnel sockets bound across strict NAT tables.',
                  value: network.emulatorNatFix,
                },
                {
                  key: 'ipv6TunFix' as const,
                  title: 'IPv6 TUN Fallback',
                  desc: 'Prevents IPv6 TUN drops on IPv4-only VPN/proxy routes.',
                  value: network.ipv6TunFix,
                },
                {
                  key: 'firebaseStabilityFix' as const,
                  title: 'Firebase Sync Guard',
                  desc: 'Eliminates listener drops after proxy or VPN rotation.',
                  value: network.firebaseStabilityFix,
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#F7F8FA] p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0F172A]">{item.title}</p>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.value}
                      aria-label={item.title}
                      onClick={() => onUpdateNetwork({ [item.key]: !item.value })}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        item.value ? 'bg-[#1D4ED8]' : 'bg-[#CBD5E1]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                          item.value ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-[#64748B]">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
