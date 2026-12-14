import {
  Code2,
  FileText,
  Layers,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { AUTOMATION_MODES, RELEASE_META } from '../data/releaseData';
import type { AppView, ModeId, VpnTunnelState } from '../types/autopilot';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  activeModeId: ModeId;
  openTabCount: number;
  vpnState: VpnTunnelState;
  shizukuAuthorized: boolean;
  onResetWorkspace: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: {
  id: AppView;
  label: string;
  icon: typeof Layers;
}[] = [
  { id: 'workspace', label: 'Automation Workspace', icon: Layers },
  { id: 'custom-js', label: 'Custom JS Studio', icon: Code2 },
  { id: 'shizuku', label: 'Shizuku & Devices', icon: Smartphone },
  { id: 'network', label: 'VPN & Network Guard', icon: ShieldCheck },
  { id: 'changelog', label: 'Release Notes', icon: FileText },
];

export function Sidebar({
  activeView,
  onSelectView,
  activeModeId,
  openTabCount,
  vpnState,
  shizukuAuthorized,
  onResetWorkspace,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const activeMode = AUTOMATION_MODES.find((m) => m.id === activeModeId) ?? AUTOMATION_MODES[0];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-[#E2E8F0] bg-white">
      <div>
        {/* Brand lockup */}
        <div className="flex h-14 items-center justify-between border-b border-[#E2E8F0] px-5">
          <div className="min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-[#0F172A]">
              AutoPilot
            </span>
          </div>
          <button
            type="button"
            aria-label="Close sidebar"
            onClick={onCloseMobile}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Quiet unboxed version metadata */}
        <div className="border-b border-[#E2E8F0] px-5 py-3 font-mono text-[11px] text-[#64748B] tabular-nums">
          <span className="font-semibold text-[#1D4ED8]">{RELEASE_META.version}</span>
          <span className="mx-1.5" aria-hidden="true">
            ·
          </span>
          <span>
            {RELEASE_META.date} {RELEASE_META.time}
          </span>
        </div>

        {/* Navigation links */}
        <nav aria-label="Workspace navigation" className="space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectView(item.id);
                  onCloseMobile();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                  isActive
                    ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'text-[#475569] hover:bg-[#F7F8FA] hover:text-[#0F172A]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom environment summary & reset */}
      <div className="border-t border-[#E2E8F0] p-4">
        <dl className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#64748B]">Active mode</dt>
            <dd className="truncate font-medium text-[#0F172A]">{activeMode.name}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#64748B]">Open tabs</dt>
            <dd className="font-mono font-medium text-[#0F172A] tabular-nums">{openTabCount}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#64748B]">Shizuku</dt>
            <dd
              className={`font-medium ${
                shizukuAuthorized ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              {shizukuAuthorized ? 'Authorized' : 'Pending'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#64748B]">Live VPN</dt>
            <dd
              className={`font-medium ${
                vpnState === 'verified'
                  ? 'text-[#15803D]'
                  : vpnState === 'dead_tunnel'
                    ? 'text-[#DC2626]'
                    : 'text-[#B45309]'
              }`}
            >
              {vpnState === 'verified'
                ? 'Verified'
                : vpnState === 'dead_tunnel'
                  ? 'Dead tunnel'
                  : 'Unverified'}
            </dd>
          </div>
        </dl>

        <button
          type="button"
          onClick={onResetWorkspace}
          className="mt-4 inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#334155] whitespace-nowrap transition-colors hover:bg-[#F7F8FA] hover:text-[#0F172A]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset Workspace</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-[256px] shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[268px] max-w-[85vw]">{sidebarContent}</aside>
        </div>
      ) : null}
    </>
  );
}
