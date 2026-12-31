import { X, RotateCcw } from 'lucide-react';
import type { AppNotification, AppSettings } from '../core/types';

interface UtilityModalProps {
  openPanel: 'notifications' | 'settings' | null;
  notifications: AppNotification[];
  settings: AppSettings;
  storageEngine: 'IndexedDB' | 'In-Memory';
  onClose: () => void;
  onMarkAllRead: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetAllData: () => void;
}

export function UtilityPanel({
  openPanel,
  notifications,
  settings,
  storageEngine,
  onClose,
  onMarkAllRead,
  onUpdateSettings,
  onResetAllData,
}: UtilityModalProps) {
  if (!openPanel) return null;

  return (
    <aside className="fixed right-0 top-[76px] bottom-0 z-40 flex w-full max-w-[360px] flex-col border-l border-white/12 bg-[#05070b]">
      <header className="flex items-center justify-between border-b border-white/8 bg-[#080a0f] px-4 py-3">
        <h2 className="font-display text-xs font-bold tracking-[0.18em] text-slate-100">
          {openPanel === 'notifications' ? 'NOTIFICATIONS' : 'QUICK SETTINGS'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="border border-white/10 p-1 text-slate-400 hover:text-slate-100"
          aria-label="Close panel"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      {openPanel === 'notifications' ? (
        <div className="flex-1 overflow-y-auto p-4">
          {notifications.length > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="mb-3 font-mono-tabular text-[10px] tracking-[0.12em] text-cyan-300 hover:text-cyan-200"
            >
              MARK ALL READ
            </button>
          )}
          {notifications.length === 0 ? (
            <p className="py-8 text-center font-mono-tabular text-[10px] text-slate-600">
              NO NOTIFICATIONS
            </p>
          ) : (
            <div className="space-y-2.5">
              {notifications.map((n) => (
                <div key={n.id} className="border border-white/6 bg-[#080a0f] p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-100">{n.title}</span>
                    <span
                      className={`font-mono-tabular text-[9px] uppercase ${
                        n.level === 'error'
                          ? 'text-rose-400'
                          : n.level === 'warning'
                            ? 'text-amber-400'
                            : n.level === 'success'
                              ? 'text-emerald-400'
                              : 'text-slate-500'
                      }`}
                    >
                      {n.level}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          <div>
            <div className="mb-2 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-400">
              CORE RENDERER
            </div>
            <div className="flex gap-2">
              {(['3d', '2d'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdateSettings({ renderMode: mode })}
                  className={`flex-1 border py-1.5 font-mono-tabular text-[10px] uppercase transition-colors ${
                    settings.renderMode === mode
                      ? 'border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] text-[var(--hud-accent)]'
                      : 'border-white/10 bg-[#080a0f] text-slate-400'
                  }`}
                >
                  {mode === '3d' ? '3D WEBGL' : '2D SVG'}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-white/8 pt-3">
            <span className="text-slate-300">Reduced motion</span>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => onUpdateSettings({ reducedMotion: e.target.checked })}
              className="accent-cyan-400"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="text-slate-300">Voice readout (TTS)</span>
            <input
              type="checkbox"
              checked={settings.speechOutputEnabled}
              onChange={(e) => onUpdateSettings({ speechOutputEnabled: e.target.checked })}
              className="accent-cyan-400"
            />
          </label>

          <div className="space-y-1 border-t border-white/8 pt-3 font-mono-tabular text-[10px] text-slate-500">
            <div>ENGINE: <span className="text-slate-200">{storageEngine}</span></div>
            <div>CLOUD APIs: <span className="text-emerald-400">NONE</span></div>
            <div>SHORTCUTS: <span className="text-slate-300">/</span> focus · <span className="text-slate-300">ESC</span> close</div>
          </div>

          <div className="border-t border-white/8 pt-3">
            <button
              type="button"
              onClick={onResetAllData}
              className="inline-flex w-full items-center justify-center gap-1.5 border border-rose-500/40 bg-rose-500/10 py-2 font-mono-tabular text-[10px] tracking-[0.12em] text-rose-300 hover:bg-rose-500/20"
            >
              <RotateCcw className="h-3 w-3" />
              <span>RESET LOCAL DATA</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
