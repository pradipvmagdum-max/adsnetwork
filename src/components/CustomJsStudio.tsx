import { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import type { BrowserTab, CustomJsScript, EngineSettings } from '../types/autopilot';

interface CustomJsStudioProps {
  scripts: CustomJsScript[];
  activeTab: BrowserTab | undefined;
  settings: EngineSettings;
  onAddScript: (script: CustomJsScript) => void;
  onUpdateScript: (id: string, patch: Partial<CustomJsScript>) => void;
  onDeleteScript: (id: string) => void;
  onLogRun: (scriptName: string, outcome: 'ok' | 'error', detail: string) => void;
}

export function CustomJsStudio({
  scripts,
  activeTab,
  settings,
  onAddScript,
  onUpdateScript,
  onDeleteScript,
  onLogRun,
}: CustomJsStudioProps) {
  const [selectedId, setSelectedId] = useState<string>(scripts[0]?.id ?? '');
  const [lastOutput, setLastOutput] = useState<{
    status: 'ok' | 'error';
    text: string;
  } | null>(null);

  const selectedScript = scripts.find((s) => s.id === selectedId) ?? scripts[0];

  function handleCreateScript() {
    const newScript: CustomJsScript = {
      id: `js-${Date.now()}`,
      name: `Custom Hook ${scripts.length + 1}`,
      trigger: 'Post-Load',
      enabled: true,
      code: `// Runs inside the live browser tab during Process All or manual Run JS\nreturn {\n  title: context.title,\n  url: context.url,\n  clickableTargets: context.targetCount\n};`,
      lastRunStatus: 'ok',
      lastRunMessage: 'Draft created',
    };
    onAddScript(newScript);
    setSelectedId(newScript.id);
    setLastOutput(null);
  }

  function handleExecuteScript() {
    if (!selectedScript) return;

    const context = {
      title: activeTab?.title ?? 'No Active Tab',
      url: activeTab?.canonicalUrl ?? activeTab?.url ?? 'about:blank',
      targetCount: activeTab?.targetCount ?? 0,
      linkCount: activeTab?.targetCount ?? 0,
      refreshCount: activeTab?.refreshCount ?? 0,
      clickCount: activeTab?.clickCount ?? 0,
      targetSelector: settings.targetSelector,
      smartAutoClick: settings.smartAutoClick,
    };

    const runToken = `cjs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const safeToken = JSON.stringify(runToken).replace(/<\//g, '<\\/');
    const safeContext = JSON.stringify(context).replace(/<\//g, '<\\/');
    const safeCode = JSON.stringify(selectedScript.code).replace(/<\//g, '<\\/');

    const sandboxFrame = document.createElement('iframe');
    sandboxFrame.setAttribute('sandbox', 'allow-scripts');
    sandboxFrame.style.display = 'none';

    let finished = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      if (sandboxFrame.parentNode) {
        sandboxFrame.parentNode.removeChild(sandboxFrame);
      }
    };

    const onMessage = (ev: MessageEvent) => {
      const msg = ev.data as {
        source?: string;
        token?: string;
        ok?: boolean;
        output?: string;
      };
      if (!msg || msg.source !== 'autopilot-cjs-sandbox' || msg.token !== runToken || finished) {
        return;
      }
      finished = true;
      cleanup();

      const text = typeof msg.output === 'string' ? msg.output : 'undefined (completed cleanly)';
      if (msg.ok) {
        setLastOutput({ status: 'ok', text });
        onUpdateScript(selectedScript.id, {
          lastRunStatus: 'ok',
          lastRunMessage: 'Executed cleanly in sandbox',
        });
        onLogRun(
          selectedScript.name,
          'ok',
          `Ran "${selectedScript.name}" (${selectedScript.trigger}) on ${context.title}`
        );
      } else {
        setLastOutput({ status: 'error', text });
        onUpdateScript(selectedScript.id, {
          lastRunStatus: 'error',
          lastRunMessage: text,
        });
        onLogRun(selectedScript.name, 'error', `Script error in "${selectedScript.name}": ${text}`);
      }
    };

    const timer = window.setTimeout(() => {
      if (finished) return;
      finished = true;
      cleanup();
      const timeoutMsg = 'Script timed out after 3000 ms in sandbox.';
      setLastOutput({ status: 'error', text: timeoutMsg });
      onUpdateScript(selectedScript.id, {
        lastRunStatus: 'error',
        lastRunMessage: timeoutMsg,
      });
      onLogRun(selectedScript.name, 'error', `Script timeout in "${selectedScript.name}"`);
    }, 3000);

    window.addEventListener('message', onMessage);
    sandboxFrame.srcdoc = `<!doctype html><html><body><script>
      (function() {
        var token = ${safeToken};
        var ctx = ${safeContext};
        var code = ${safeCode};
        try {
          var fn = new Function('context', '"use strict";\\n' + code);
          var res = fn(ctx);
          var out = res === undefined ? 'undefined (completed cleanly)' : JSON.stringify(res, null, 2);
          window.parent.postMessage({ source: 'autopilot-cjs-sandbox', token: token, ok: true, output: out }, '*');
        } catch (err) {
          var msg = err && err.message ? String(err.message) : 'Unknown script error';
          window.parent.postMessage({ source: 'autopilot-cjs-sandbox', token: token, ok: false, output: msg }, '*');
        }
      })();
    </script></body></html>`;
    document.body.appendChild(sandboxFrame);
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-[#0F172A]">
            Custom JS Injection Studio
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Enabled scripts automatically inject into the live embedded browser tabs during Process
            All and Auto-Loop runs.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCreateScript}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Script</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E2E8F0] bg-white lg:col-span-4">
          <div className="border-b border-[#E2E8F0] px-4 py-3 text-xs font-semibold text-[#334155]">
            Saved Hooks ({scripts.length})
          </div>

          {scripts.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              No Custom JS scripts configured. Click &ldquo;New Script&rdquo; to create one.
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {scripts.map((script) => {
                const isSelected = script.id === selectedScript?.id;
                return (
                  <li key={script.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(script.id);
                        setLastOutput(null);
                      }}
                      className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                        isSelected ? 'bg-[#EFF6FF]' : 'hover:bg-[#F7F8FA]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#0F172A]">
                          {script.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                          {script.trigger} · {script.enabled ? 'Enabled' : 'Paused'}
                        </p>
                      </div>
                      <span
                        className={`mt-0.5 font-mono text-[11px] font-semibold ${
                          script.lastRunStatus === 'error' ? 'text-[#DC2626]' : 'text-[#15803D]'
                        }`}
                      >
                        {script.lastRunStatus === 'error' ? 'ERR' : 'OK'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 lg:col-span-8">
          {selectedScript ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label
                    htmlFor="script-name-input"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Script name
                  </label>
                  <input
                    id="script-name-input"
                    type="text"
                    value={selectedScript.name}
                    onChange={(e) =>
                      onUpdateScript(selectedScript.id, { name: e.target.value })
                    }
                    className="mt-1.5 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-1.5 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor="script-trigger-select"
                    className="block text-xs font-semibold text-[#334155]"
                  >
                    Injection phase
                  </label>
                  <select
                    id="script-trigger-select"
                    value={selectedScript.trigger}
                    onChange={(e) =>
                      onUpdateScript(selectedScript.id, {
                        trigger: e.target.value as CustomJsScript['trigger'],
                      })
                    }
                    className="mt-1.5 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F7F8FA] px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                  >
                    <option value="DOMContentLoaded">DOMContentLoaded</option>
                    <option value="Post-Load">Post-Load</option>
                    <option value="Pre-Click">Pre-Click</option>
                  </select>
                </div>

                <div className="flex items-end justify-between gap-2 sm:col-span-3">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateScript(selectedScript.id, { enabled: !selectedScript.enabled })
                    }
                    className={`min-h-[38px] flex-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      selectedScript.enabled
                        ? 'border-[#1D4ED8]/30 bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#CBD5E1] bg-white text-[#64748B]'
                    }`}
                  >
                    {selectedScript.enabled ? 'Active' : 'Paused'}
                  </button>

                  <button
                    type="button"
                    aria-label={`Delete ${selectedScript.name}`}
                    onClick={() => {
                      const remaining = scripts.filter((s) => s.id !== selectedScript.id);
                      onDeleteScript(selectedScript.id);
                      setSelectedId(remaining[0]?.id ?? '');
                    }}
                    className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#CBD5E1] text-[#64748B] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <label htmlFor="script-code-editor" className="font-semibold text-[#334155]">
                    JavaScript payload (receives <code className="font-mono">context</code>)
                  </label>
                  <span className="font-mono text-[11px]">
                    Active tab: {activeTab?.title ?? 'None'}
                  </span>
                </div>
                <textarea
                  id="script-code-editor"
                  rows={10}
                  spellCheck={false}
                  value={selectedScript.code}
                  onChange={(e) =>
                    onUpdateScript(selectedScript.id, { code: e.target.value })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-[#0F172A] p-4 font-mono text-xs leading-relaxed text-[#E2E8F0] focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-mono text-xs text-[#64748B]">
                  Context: context.url, context.title, context.targetCount, context.linkCount
                </p>
                <button
                  type="button"
                  onClick={handleExecuteScript}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#1E40AF]"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Test Against Active Tab</span>
                </button>
              </div>

              {lastOutput ? (
                <div
                  className={`rounded-lg border p-4 font-mono text-xs ${
                    lastOutput.status === 'ok'
                      ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]'
                      : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  <p className="font-semibold">
                    {lastOutput.status === 'ok'
                      ? 'Execution Result (Clean Return)'
                      : 'Caught Runtime Error'}
                  </p>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{lastOutput.text}</pre>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-[#64748B]">
              Select or create a Custom JS script to start editing.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
