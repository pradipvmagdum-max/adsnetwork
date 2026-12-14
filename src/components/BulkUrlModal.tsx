import { useState } from 'react';
import { Layers, Play, X } from 'lucide-react';
import { normalizeHttpUrl } from '../data/releaseData';

interface BulkUrlModalProps {
  open: boolean;
  onClose: () => void;
  onImportUrls: (urls: string[], startProcessAll: boolean) => void;
}

const SAMPLE_BATCH = `https://example.com
https://en.wikipedia.org/wiki/Automation
https://news.ycombinator.com
https://httpbin.org/html`;

export function BulkUrlModal({ open, onClose, onImportUrls }: BulkUrlModalProps) {
  const [rawText, setRawText] = useState<string>(SAMPLE_BATCH);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function parseUrls(): string[] | null {
    const lines = rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setError('Enter at least one http:// or https:// URL.');
      return null;
    }

    const valid: string[] = [];
    for (const line of lines) {
      const normalized = normalizeHttpUrl(line);
      if (normalized) {
        valid.push(normalized);
      }
    }

    if (valid.length === 0) {
      setError('No valid http:// or https:// URLs found. Check your list and try again.');
      return null;
    }

    setError(null);
    return valid;
  }

  function handleSubmit(startProcessAll: boolean) {
    const urls = parseUrls();
    if (!urls) return;
    onImportUrls(urls, startProcessAll);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-url-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#E2E8F0] bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="bulk-url-title" className="font-display text-lg font-bold text-[#0F172A]">
              Bulk Open URLs &amp; Process All
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
              Paste one URL per line. AutoPilot opens each site in its own browser tab (respecting
              Duplicate Tab Guard) and can process all tabs sequentially.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close bulk URL dialog"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4">
          <label htmlFor="bulk-url-textarea" className="block text-xs font-semibold text-[#334155]">
            Target URLs (one per line)
          </label>
          <textarea
            id="bulk-url-textarea"
            rows={6}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="https://example.com&#10;https://en.wikipedia.org/wiki/Automation"
            className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] p-3 font-mono text-xs leading-relaxed text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
          />
          {error ? <p className="mt-1.5 text-xs font-medium text-[#DC2626]">{error}</p> : null}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[38px] items-center rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#475569] hover:bg-[#F7F8FA]"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={() => handleSubmit(false)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F7F8FA]"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Tabs Only</span>
          </button>

          <button
            type="button"
            onClick={() => handleSubmit(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF]"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Open &amp; Process All</span>
          </button>
        </div>
      </div>
    </div>
  );
}
