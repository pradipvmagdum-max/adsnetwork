import { useMemo, useState } from 'react';
import { Check, Copy, Download, Search, X } from 'lucide-react';
import {
  CHANGELOG_ITEMS,
  formatReleaseNotesText,
  RELEASE_META,
  type ChangelogCategory,
} from '../data/releaseData';

const CATEGORY_TABS: { id: ChangelogCategory; label: string }[] = [
  { id: 'all', label: 'All 13 Updates' },
  { id: 'automation', label: 'Automation & Modes' },
  { id: 'browser', label: 'Browser & UI' },
  { id: 'network', label: 'Network & VPN' },
  { id: 'emulator', label: 'Shizuku & Emulators' },
];

export function ReleaseNotesView() {
  const [selectedCategory, setSelectedCategory] = useState<ChangelogCategory>('all');
  const [query, setQuery] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CHANGELOG_ITEMS.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.technicalNote.toLowerCase().includes(q) ||
        item.scope.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, query]);

  function handleExportTxt() {
    const content = formatReleaseNotesText();
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'AutoPilot-v3.1.0-Release-Notes.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formatReleaseNotesText());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 p-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs font-medium text-[#1D4ED8] tabular-nums">
            {RELEASE_META.fullStamp}
          </p>
          <h2 className="mt-1 font-display text-xl font-bold tracking-tight text-[#0F172A]">
            AutoPilot v3.1.0 Complete Release Notes
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            All 13 updates shipped in v3.1.0 across automation modes, browser tabs, Shizuku, VPN,
            and emulator stability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] whitespace-nowrap hover:bg-[#F7F8FA]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Notes</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportTxt}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#1E40AF]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export .txt</span>
          </button>
        </div>
      </div>

      {/* Filter & search bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter changelog categories"
          className="flex flex-wrap gap-1 rounded-lg bg-[#F7F8FA] p-1"
        >
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === tab.id}
              onClick={() => setSelectedCategory(tab.id)}
              className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedCategory === tab.id
                  ? 'bg-white text-[#1D4ED8] shadow-xs ring-1 ring-[#CBD5E1]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <label htmlFor="release-search" className="sr-only">
            Search v3.1.0 updates
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            id="release-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Shizuku, VPN, LDPlayer..."
            className="min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] py-1.5 pl-9 pr-9 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#64748B] hover:text-[#0F172A]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Table / Structured changelog */}
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        {filteredItems.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-[#0F172A]">No updates match &ldquo;{query}&rdquo;</p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setQuery('');
              }}
              className="mt-3 inline-flex min-h-[38px] items-center rounded-lg border border-[#CBD5E1] px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F7F8FA]"
            >
              Show all 13 updates
            </button>
          </div>
        ) : (
          <ol className="divide-y divide-[#E2E8F0]">
            {filteredItems.map((item) => (
              <li
                key={item.id}
                className="grid grid-cols-1 gap-3 px-5 py-4 hover:bg-[#F7F8FA]/60 lg:grid-cols-12 lg:gap-6"
              >
                <div className="flex items-baseline gap-3.5 lg:col-span-5">
                  <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                    {item.number}
                  </span>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                      {item.title}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      {item.categoryLabel} · {item.scope}
                    </p>
                  </div>
                </div>
                <div className="lg:col-span-7">
                  <p className="text-xs leading-relaxed text-[#334155]">{item.summary}</p>
                  <p className="mt-1 font-mono text-[11px] text-[#64748B]">{item.technicalNote}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
