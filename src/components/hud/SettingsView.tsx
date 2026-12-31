import { useState } from 'react';
import { Mic, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import type { AppSettings } from '../../core/types';

export type HudAccentTheme = 'cyan' | 'emerald' | 'violet' | 'amber';

interface SettingsViewProps {
  settings: AppSettings;
  accentTheme: HudAccentTheme;
  storageEngine: 'IndexedDB' | 'In-Memory';
  onChangeAccent: (accent: HudAccentTheme) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onReplayStartup: () => void;
  onOpenVoiceCentre: () => void;
  onResetAllData: () => void;
}

const ACCENT_OPTIONS: Array<{ id: HudAccentTheme; label: string; color: string }> = [
  { id: 'cyan', label: 'CYAN', color: '#06b6d4' },
  { id: 'emerald', label: 'GREEN', color: '#10b981' },
  { id: 'violet', label: 'VIOLET', color: '#a855f7' },
  { id: 'amber', label: 'AMBER', color: '#f59e0b' },
];

export function SettingsView({
  settings,
  accentTheme,
  storageEngine,
  onChangeAccent,
  onUpdateSettings,
  onReplayStartup,
  onOpenVoiceCentre,
  onResetAllData,
}: SettingsViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="mx-auto max-w-[1000px] space-y-4 p-4 sm:p-5">
      <div className="border-b border-white/8 pb-3">
        <h1 className="font-display text-base font-bold tracking-[0.2em] text-slate-100">
          SETTINGS
        </h1>
        <p className="mt-0.5 font-mono-tabular text-[10px] tracking-[0.1em] text-slate-500">
          INTERFACE · ANIMATION · VOICE · PRIVACY · LOCAL STORAGE ({storageEngine})
        </p>
      </div>

      {/* Theme Accent */}
      <section className="border border-white/8 bg-[#080a0f] p-4">
        <h2 className="mb-3 font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
          HUD ACCENT THEME
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ACCENT_OPTIONS.map((opt) => {
            const active = accentTheme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeAccent(opt.id)}
                className={`flex items-center gap-2 border px-3 py-2 font-mono-tabular text-[11px] transition-colors ${
                  active
                    ? 'border-white/40 bg-white/[0.05] text-slate-100'
                    : 'border-white/8 bg-[#05070b] text-slate-400 hover:border-white/20'
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: opt.color }} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Display & Motion */}
      <section className="space-y-2.5 border border-white/8 bg-[#080a0f] p-4">
        <h2 className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
          DISPLAY &amp; MOTION
        </h2>

        <label className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-xs text-slate-200">
          <span>Reduced Motion Mode</span>
          <input
            type="checkbox"
            checked={settings.reducedMotion}
            onChange={(e) => onUpdateSettings({ reducedMotion: e.target.checked })}
            className="accent-cyan-400"
          />
        </label>

        <label className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-xs text-slate-200">
          <span>Subtle Interface Audio Cues</span>
          <input
            type="checkbox"
            checked={settings.soundEnabled}
            onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
            className="accent-cyan-400"
          />
        </label>

        <div className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-xs text-slate-200">
          <span>Holographic Core Renderer</span>
          <div className="flex gap-1 font-mono-tabular text-[10px]">
            {(['3d', '2d'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateSettings({ renderMode: mode })}
                className={`border px-2.5 py-1 uppercase ${
                  settings.renderMode === mode
                    ? 'border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] text-[var(--hud-accent)]'
                    : 'border-white/10 text-slate-500 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs text-slate-300">Holographic Startup Experience</span>
          <button
            type="button"
            onClick={onReplayStartup}
            className="inline-flex items-center gap-1.5 border border-white/15 bg-[#05070b] px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-slate-200 hover:border-[var(--hud-accent-border)] hover:text-[var(--hud-accent)]"
          >
            <Sparkles className="h-3 w-3" />
            <span>REPLAY STARTUP</span>
          </button>
        </div>
      </section>

      {/* Voice & Privacy */}
      <section className="space-y-2.5 border border-white/8 bg-[#080a0f] p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
            PRIVACY, MEMORY &amp; VOICE
          </h2>
          <button
            type="button"
            onClick={onOpenVoiceCentre}
            className="inline-flex items-center gap-1 border border-white/12 bg-[#05070b] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-300 hover:text-cyan-300"
          >
            <Mic className="h-3 w-3" />
            <span>OPEN VOICE CENTRE</span>
          </button>
        </div>

        <label className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-xs text-slate-200">
          <span>Require Approval Before Agent Memory Writes</span>
          <input
            type="checkbox"
            checked={settings.requireApprovalForMemoryWrite}
            onChange={(e) => onUpdateSettings({ requireApprovalForMemoryWrite: e.target.checked })}
            className="accent-cyan-400"
          />
        </label>

        <label className="flex items-center justify-between gap-3 border-b border-white/5 pb-2 text-xs text-slate-200">
          <span>Auto-Save Mission Summaries to Episodic Memory (L2)</span>
          <input
            type="checkbox"
            checked={settings.autoSaveEpisodicMemory ?? true}
            onChange={(e) => onUpdateSettings({ autoSaveEpisodicMemory: e.target.checked })}
            className="accent-cyan-400"
          />
        </label>

        <label className="flex items-center justify-between gap-3 text-xs text-slate-200">
          <span>Auto-Index Uploaded Local Attachments</span>
          <input
            type="checkbox"
            checked={settings.autoIndexAttachments ?? true}
            onChange={(e) => onUpdateSettings({ autoIndexAttachments: e.target.checked })}
            className="accent-cyan-400"
          />
        </label>
      </section>

      {/* Storage Reset (inline confirmation — never window.confirm) */}
      <section className="border border-rose-500/25 bg-[#080a0f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-mono-tabular text-[10px] tracking-[0.16em] text-rose-300">
              STORAGE MANAGEMENT
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Clears all local IndexedDB stores (missions, memories, conversations, audit logs) and restores the 21 default agents.
            </p>
          </div>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 border border-rose-500/45 bg-rose-500/12 px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-rose-200 hover:bg-rose-500/22"
            >
              <Trash2 className="h-3 w-3" />
              <span>RESET LOCAL DATA</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="inline-flex items-center gap-1 border border-white/15 px-3 py-1.5 font-mono-tabular text-[10px] text-slate-300 hover:bg-white/5"
              >
                <RotateCcw className="h-3 w-3" />
                <span>CANCEL</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  onResetAllData();
                }}
                className="border border-rose-500 bg-rose-600 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold text-white hover:bg-rose-500"
              >
                CONFIRM RESET
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
