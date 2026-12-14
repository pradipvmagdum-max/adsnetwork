import { useState, type FormEvent } from 'react';
import { Check, Copy, ShieldCheck, Wifi } from 'lucide-react';
import type { DeviceEnvironment, ShizukuState } from '../types/autopilot';

interface ShizukuDevicesViewProps {
  shizuku: ShizukuState;
  onUpdateShizuku: (patch: Partial<ShizukuState>) => void;
  onLogShizuku: (message: string, outcome: 'ok' | 'warn' | 'error') => void;
}

const ADB_START_COMMAND =
  'adb shell sh /sdcard/Android/data/moe.shizuku.privileged.api/start.sh';

export function ShizukuDevicesView({
  shizuku,
  onUpdateShizuku,
  onLogShizuku,
}: ShizukuDevicesViewProps) {
  const [copiedAdb, setCopiedAdb] = useState(false);
  const [pairingFeedback, setPairingFeedback] = useState<string | null>(null);
  const [wifiTestResult, setWifiTestResult] = useState<{
    status: 'ok' | 'warn';
    text: string;
  } | null>(null);

  async function handleCopyCommand() {
    try {
      await navigator.clipboard.writeText(ADB_START_COMMAND);
      setCopiedAdb(true);
      window.setTimeout(() => setCopiedAdb(false), 1800);
    } catch {
      setCopiedAdb(false);
    }
  }

  function handlePairShizuku(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = shizuku.pairingCode.trim();
    const host = shizuku.pairingHost.trim();
    if (!/^\d{6}$/.test(code)) {
      setPairingFeedback('Enter a valid 6-digit Wireless Debugging pairing code.');
      return;
    }
    if (!host.includes(':')) {
      setPairingFeedback('Enter host and port in ip:port format (e.g. 127.0.0.1:41289).');
      return;
    }

    onUpdateShizuku({ enabled: true, authorized: true });
    setPairingFeedback(`Shizuku binder authorized via ${host} without root access.`);
    onLogShizuku(`Shizuku non-root binder paired and authorized on ${host}`, 'ok');
  }

  function handleSimulateVirtualWifiDrop() {
    if (shizuku.virtualWifiLoopFix) {
      const msg = `Detected ${shizuku.virtualWifiAdapter} on ${shizuku.deviceEnv}. Skipped destructive Wi-Fi off/on toggle; virtual bridge stayed connected with 0 reset loops.`;
      setWifiTestResult({ status: 'ok', text: msg });
      onLogShizuku(msg, 'ok');
    } else {
      const msg = `Virtual Wi-Fi loop protection is OFF — ${shizuku.deviceEnv} triggered a Wi-Fi disable/enable cycle on ${shizuku.virtualWifiAdapter}. Enable the v3.1.0 fix below to prevent reconnect loops.`;
      setWifiTestResult({ status: 'warn', text: msg });
      onLogShizuku(msg, 'warn');
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 p-4 lg:p-6">
      <div>
        <h2 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
          Non-Root Shizuku &amp; Emulator Device Controls
        </h2>
        <p className="mt-1 text-sm text-[#475569]">
          Configure non-root Shizuku binder dispatch (Update #09) and protect LDPlayer or Android
          emulators from virtual Wi-Fi on/off toggle loops (Update #11).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Non-Root Shizuku Connector */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0F172A]">
                Non-Root Shizuku API Bridge
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Dispatch Smart Auto-Click taps and tab controls on stock unrooted Android devices.
              </p>
            </div>
            <span
              className={`font-mono text-xs font-semibold whitespace-nowrap ${
                shizuku.authorized ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              {shizuku.authorized ? 'Authorized' : 'Not Authorized'}
            </span>
          </div>

          <form onSubmit={handlePairShizuku} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="shizuku-host"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  Wireless Debugging IP:Port
                </label>
                <input
                  id="shizuku-host"
                  type="text"
                  value={shizuku.pairingHost}
                  onChange={(e) => onUpdateShizuku({ pairingHost: e.target.value })}
                  className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-2 font-mono text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="shizuku-code"
                  className="block text-xs font-semibold text-[#334155]"
                >
                  6-Digit Pairing Code
                </label>
                <input
                  id="shizuku-code"
                  type="text"
                  maxLength={6}
                  value={shizuku.pairingCode}
                  onChange={(e) => onUpdateShizuku({ pairingCode: e.target.value })}
                  className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-2 font-mono text-xs text-[#0F172A] tabular-nums focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#1E40AF]"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Pair &amp; Authorize Shizuku</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !shizuku.authorized;
                  onUpdateShizuku({ authorized: next });
                  onLogShizuku(
                    next
                      ? 'Shizuku binder permission granted for AutoPilot v3.1.0'
                      : 'Switched back to standard non-Shizuku input mode',
                    next ? 'ok' : 'warn'
                  );
                }}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] whitespace-nowrap transition-colors hover:bg-[#F7F8FA]"
              >
                {shizuku.authorized ? 'Revoke Authorization' : 'Grant Authorization'}
              </button>
            </div>

            {pairingFeedback ? (
              <p className="text-xs font-medium text-[#1D4ED8]">{pairingFeedback}</p>
            ) : null}
          </form>

          <div className="mt-6 border-t border-[#E2E8F0] pt-5">
            <p className="text-xs font-semibold text-[#334155]">ADB Desktop Start Command</p>
            <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-[#0F172A] px-3.5 py-2.5 text-xs text-[#E2E8F0]">
              <code className="truncate font-mono">{ADB_START_COMMAND}</code>
              <button
                type="button"
                onClick={handleCopyCommand}
                className="inline-flex min-h-[30px] items-center gap-1.5 rounded bg-white/10 px-2.5 py-1 text-xs font-medium text-white whitespace-nowrap shrink-0 hover:bg-white/20"
              >
                {copiedAdb ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right: LDPlayer & Emulator Virtual Wi-Fi Loop Fix */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
            <div>
              <h3 className="font-display text-base font-semibold text-[#0F172A]">
                Emulator &amp; LDPlayer Virtual Wi-Fi Fix
              </h3>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Stops Wi-Fi on/off toggle loops when running on virtualized VirtWifi adapters.
              </p>
            </div>
            <span
              className={`font-mono text-xs font-semibold whitespace-nowrap ${
                shizuku.virtualWifiLoopFix ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              {shizuku.virtualWifiLoopFix ? 'Loop Fix ON' : 'Loop Fix OFF'}
            </span>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="device-env-select"
                className="block text-xs font-semibold text-[#334155]"
              >
                Active Runtime Environment
              </label>
              <select
                id="device-env-select"
                value={shizuku.deviceEnv}
                onChange={(e) => {
                  const env = e.target.value as DeviceEnvironment;
                  const adapter =
                    env === 'LDPlayer 9 (Virtual Wi-Fi)'
                      ? 'VirtWifi / eth0 bridge'
                      : env === 'Android Emulator (NAT / IPv6 TUN)'
                        ? 'AndroidWifi (slirp NAT)'
                        : 'wlan0 (Physical Hardware)';
                  onUpdateShizuku({ deviceEnv: env, virtualWifiAdapter: adapter });
                  onLogShizuku(`Switched device profile to ${env} (${adapter})`, 'ok');
                }}
                className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-2 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
              >
                <option value="LDPlayer 9 (Virtual Wi-Fi)">LDPlayer 9 (Virtual Wi-Fi)</option>
                <option value="Physical Android (Shizuku Non-Root)">
                  Physical Android (Shizuku Non-Root)
                </option>
                <option value="Android Emulator (NAT / IPv6 TUN)">
                  Android Emulator (NAT / IPv6 TUN)
                </option>
              </select>
            </div>

            <div className="flex items-start justify-between gap-4 rounded-lg border border-[#E2E8F0] bg-[#F7F8FA] p-4">
              <div>
                <p className="text-xs font-semibold text-[#0F172A]">
                  Stop Virtual Wi-Fi On/Off Toggle Loop
                </p>
                <p className="mt-1 text-xs text-[#475569]">
                  Active interface: <span className="font-mono">{shizuku.virtualWifiAdapter}</span>.
                  Bypass adapter power-cycling during transient connectivity probes.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={shizuku.virtualWifiLoopFix}
                aria-label="Stop virtual Wi-Fi on/off toggle loop"
                onClick={() =>
                  onUpdateShizuku({ virtualWifiLoopFix: !shizuku.virtualWifiLoopFix })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  shizuku.virtualWifiLoopFix ? 'bg-[#1D4ED8]' : 'bg-[#CBD5E1]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                    shizuku.virtualWifiLoopFix ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div>
              <button
                type="button"
                onClick={handleSimulateVirtualWifiDrop}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] whitespace-nowrap transition-colors hover:bg-[#F7F8FA]"
              >
                <Wifi className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
                <span>Test Virtual Wi-Fi Transient Event</span>
              </button>
            </div>

            {wifiTestResult ? (
              <div
                className={`rounded-lg border p-3.5 text-xs leading-relaxed ${
                  wifiTestResult.status === 'ok'
                    ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]'
                    : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                }`}
              >
                {wifiTestResult.text}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
