import { useEffect, useState } from 'react';
import {
  Bell,
  Maximize2,
  Minimize2,
  Settings,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppView } from '../../core/types';

export type HudNavView = AppView | 'logs' | 'conversation';

interface HudNavigationProps {
  activeView: HudNavView;
  onlineCount: number;
  totalAgents: number;
  unreadNotifications: number;
  emergencyStopped: boolean;
  isFullscreen: boolean;
  soundEnabled: boolean;
  voiceSpeaking?: boolean;
  onStopSpeaking?: () => void;
  onSelectView: (view: HudNavView) => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
  onToggleSound: () => void;
  onToggleEmergencyStop: () => void;
}

const NAV_LINKS: Array<{ id: HudNavView; label: string }> = [
  { id: 'core', label: 'COMMAND CENTER' },
  { id: 'agents', label: 'AGENT NETWORK' },
  { id: 'missions', label: 'MISSIONS' },
  { id: 'conversation', label: 'CONVERSATION' },
  { id: 'memory', label: 'MEMORY' },
  { id: 'workflows', label: 'WORKFLOWS' },
  { id: 'logs', label: 'INTELLIGENCE LOGS' },
];

export function HudNavigation({
  activeView,
  onlineCount,
  totalAgents,
  unreadNotifications,
  emergencyStopped,
  isFullscreen,
  soundEnabled,
  voiceSpeaking = false,
  onStopSpeaking,
  onSelectView,
  onOpenNotifications,
  onOpenSettings,
  onToggleFullscreen,
  onToggleSound,
  onToggleEmergencyStop,
}: HudNavigationProps) {
  const [nowStr, setNowStr] = useState('');

  useEffect(() => {
    const updateClock = () => {
      const d = new Date();
      setNowStr(
        d.toLocaleString(undefined, {
          month: 'short',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    };
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="z-40 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-cyan-500/20 bg-[#040812] px-3 sm:px-5">
      {/* Left: Brand Logo & System Identity */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => onSelectView('core')}
          className="flex items-center gap-2 text-left transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
        >
          <svg viewBox="0 0 28 28" className="h-6 w-6 shrink-0" aria-hidden="true">
            <circle cx="14" cy="14" r="12" fill="none" stroke="#06B6D4" strokeWidth="1.2" strokeOpacity="0.6" strokeDasharray="4 2" />
            <circle cx="14" cy="14" r="7" fill="#06B6D4" fillOpacity="0.18" stroke="#38BDF8" strokeWidth="1.3" />
            <circle cx="14" cy="14" r="2.6" fill="#E0F2FE" />
          </svg>
          <span className="font-display text-sm font-bold tracking-[0.2em] text-slate-100">
            AETHERIS
          </span>
        </button>
        <span className="hidden text-[10px] font-mono-tabular text-cyan-400/80 xl:inline">
          LOCAL · {onlineCount}/{totalAgents} ONLINE
        </span>
      </div>

      {/* Center: Navigation Links */}
      <nav
        className="flex items-center gap-3 overflow-x-auto text-[11px] font-medium tracking-[0.12em] text-slate-400 lg:gap-4"
        aria-label="Primary HUD navigation"
      >
        {NAV_LINKS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`border-b py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-cyan-400 text-cyan-200'
                  : 'border-transparent hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Clock, Utilities, Fullscreen, Stop */}
      <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
        <span className="hidden font-mono-tabular text-[10px] text-slate-400 2xl:inline">
          {nowStr}
        </span>

        {voiceSpeaking && onStopSpeaking && (
          <button
            type="button"
            onClick={onStopSpeaking}
            className="inline-flex items-center gap-1 rounded border border-teal-400/60 bg-teal-500/20 px-2 py-1 font-mono-tabular text-[10px] font-semibold text-teal-200 hover:bg-teal-500/30 whitespace-nowrap shrink-0"
            title="Stop JARVIS speech output"
          >
            <VolumeX className="h-3 w-3" />
            <span>MUTE</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleSound}
          className="hidden rounded border border-slate-800 p-1.5 text-slate-400 transition-colors hover:border-cyan-500/40 hover:text-cyan-300 sm:inline-flex"
          title={soundEnabled ? 'Mute interface audio' : 'Enable subtle interface audio'}
          aria-label="Toggle interface sound"
        >
          {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-cyan-300" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={onOpenNotifications}
          className="inline-flex items-center gap-1 rounded border border-slate-800 px-1.5 py-1.5 text-[10px] font-mono-tabular text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-cyan-300"
          title="Notifications"
          aria-label="Notifications"
        >
          <Bell className="h-3.5 w-3.5" />
          {unreadNotifications > 0 && <span className="text-cyan-300">{unreadNotifications}</span>}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex rounded border border-slate-800 p-1.5 text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-cyan-300"
          title="Settings"
          aria-label="Settings"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          className="inline-flex rounded border border-slate-800 p-1.5 text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-cyan-300"
          title={isFullscreen ? 'Exit fullscreen (ESC)' : 'Enter immersive fullscreen'}
          aria-label="Toggle fullscreen mode"
        >
          {isFullscreen ? <Minimize2 className="h-3.5 w-3.5 text-cyan-300" /> : <Maximize2 className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={onToggleEmergencyStop}
          className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-[10px] font-semibold tracking-wider transition-colors whitespace-nowrap shrink-0 ${
            emergencyStopped
              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              : 'border border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
          }`}
        >
          <ShieldAlert className="h-3 w-3" />
          <span>{emergencyStopped ? 'RESUME' : 'STOP'}</span>
        </button>
      </div>
    </header>
  );
}
