import { Layers, Menu, Play, Square } from 'lucide-react';
import type { AppView } from '../types/autopilot';

interface AppTopBarProps {
  activeView: AppView;
  isRunning: boolean;
  isProcessingAll: boolean;
  processProgressText: string | null;
  cycleCount: number;
  onToggleRun: () => void;
  onProcessAllTabs: () => void;
  onOpenMobileMenu: () => void;
}

const VIEW_TITLES: Record<AppView, string> = {
  workspace: 'Browser & Automation Workspace',
  'custom-js': 'Custom JS Studio',
  shizuku: 'Shizuku & Devices',
  network: 'VPN & Network Guard',
  changelog: 'Release Notes (v3.1.0)',
};

export function AppTopBar({
  activeView,
  isRunning,
  isProcessingAll,
  processProgressText,
  cycleCount,
  onToggleRun,
  onProcessAllTabs,
  onOpenMobileMenu,
}: AppTopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-4 lg:px-6">
      {/* Left: Mobile menu trigger + Breadcrumb trail */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          aria-label="Open navigation sidebar"
          onClick={onOpenMobileMenu}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] lg:hidden"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden font-medium text-[#64748B] sm:inline">AutoPilot</span>
          <span className="hidden text-[#CBD5E1] sm:inline" aria-hidden="true">
            /
          </span>
          <h1 className="truncate font-display text-base font-semibold text-[#0F172A]">
            {VIEW_TITLES[activeView]}
          </h1>
          <span className="hidden text-[#CBD5E1] md:inline" aria-hidden="true">
            ·
          </span>
          <span
            className={`hidden font-mono text-xs md:inline tabular-nums ${
              isProcessingAll || isRunning ? 'font-semibold text-[#15803D]' : 'text-[#64748B]'
            }`}
          >
            {isProcessingAll
              ? processProgressText || 'Processing all tabs...'
              : isRunning
                ? `Auto-Loop (Cycle ${cycleCount})`
                : 'Ready'}
          </span>
        </div>
      </div>

      {/* Right: 2 primary workspace actions (Process All + Start/Stop Loop) */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onProcessAllTabs}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
            isProcessingAll
              ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2]'
              : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F7F8FA]'
          }`}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isProcessingAll ? 'Stop Batch' : 'Process All'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleRun}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
            isRunning
              ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
              : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
          }`}
        >
          {isRunning ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Stop Loop</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Auto-Loop</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
