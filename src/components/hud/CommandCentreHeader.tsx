import { useEffect, useState } from 'react';
import {
  Bell,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Settings,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppView } from '../../core/types';

export type CommandNavView =
  | AppView
  | 'delivery_centre'
  | 'project_intelligence'
  | 'knowledge_skills_centre'
  | 'skill_execution_centre'
  | 'project_operations_centre'
  | 'digital_workspace_centre'
  | 'monitoring_centre'
  | 'persistent_runtime_centre'
  | 'integration_centre'
  | 'connected_workspace_centre'
  | 'transaction_centre'
  | 'governance_centre'
  | 'logs'
  | 'conversation'
  | 'system'
  | 'security'
  | 'settings';

interface CommandCentreHeaderProps {
  activeView: CommandNavView;
  onlineCount: number;
  totalAgents: number;
  isExecuting: boolean;
  unreadNotifications: number;
  emergencyStopped: boolean;
  isFullscreen: boolean;
  soundEnabled: boolean;
  speechSupported: boolean;
  speechListening: boolean;
  speechSpeaking: boolean;
  micEnabled: boolean;
  onToggleListening: () => void;
  onStopSpeaking: () => void;
  onSelectView: (view: CommandNavView) => void;
  onOpenNotifications: () => void;
  onToggleFullscreen: () => void;
  onToggleSound: () => void;
  onToggleEmergencyStop: () => void;
}

const NAV_ITEMS: Array<{ id: CommandNavView; label: string }> = [
  { id: 'core', label: 'COMMAND CENTRE' },
  { id: 'assistant', label: 'ASSISTANT' },
  { id: 'projects', label: 'PROJECTS' },
  { id: 'vault', label: 'LOCAL VAULT' },
  { id: 'desktop', label: 'DESKTOP' },
  { id: 'software', label: 'SOFTWARE STUDIO' },
  { id: 'build', label: 'BUILD & PREVIEW' },
  { id: 'runtime', label: 'RUNTIME' },
  { id: 'browser', label: 'BROWSER' },
  { id: 'universal', label: 'UNIVERSAL AUTOMATION' },
  { id: 'quality', label: 'QUALITY CENTRE' },
  { id: 'security_centre', label: 'SECURITY CENTRE' },
  { id: 'identity', label: 'IDENTITY CENTRE' },
  { id: 'workflow_centre', label: 'WORKFLOW CENTRE' },
  { id: 'research_centre', label: 'RESEARCH CENTRE' },
  { id: 'analytics_centre', label: 'ANALYTICS CENTRE' },
  { id: 'communication_centre', label: 'COMMUNICATION CENTRE' },
  { id: 'web_intelligence_centre', label: 'WEB INTELLIGENCE CENTRE' },
  { id: 'app_development_centre', label: 'APPLICATION DEVELOPMENT CENTRE' },
  { id: 'delivery_centre', label: 'DELIVERY CENTRE' },
  { id: 'project_intelligence', label: 'PROJECT INTELLIGENCE' },
  { id: 'knowledge_skills_centre', label: 'KNOWLEDGE & SKILLS CENTRE' },
  { id: 'skill_execution_centre', label: 'SKILL EXECUTION CENTRE' },
  { id: 'project_operations_centre', label: 'PROJECT OPERATIONS CENTRE' },
  { id: 'digital_workspace_centre', label: 'DIGITAL WORKSPACE CENTRE' },
  { id: 'monitoring_centre', label: 'MONITORING CENTRE' },
  { id: 'persistent_runtime_centre', label: 'PERSISTENT RUNTIME CENTRE' },
  { id: 'integration_centre', label: 'INTEGRATION CENTRE' },
  { id: 'connected_workspace_centre', label: 'CONNECTED WORKSPACE CENTRE' },
  { id: 'transaction_centre', label: 'TRANSACTION CENTRE' },
  { id: 'governance_centre', label: 'GOVERNANCE CENTRE' },
  { id: 'agents', label: 'AGENTS' },
  { id: 'missions', label: 'MISSIONS' },
  { id: 'multimodal', label: 'MULTIMODAL' },
  { id: 'knowledge', label: 'KNOWLEDGE' },
  { id: 'memory', label: 'MEMORY' },
  { id: 'conversation', label: 'VOICE' },
  { id: 'system', label: 'SYSTEM' },
  { id: 'security', label: 'SECURITY' },
  { id: 'workflows', label: 'WORKFLOWS' },
  { id: 'studio', label: 'STUDIO' },
  { id: 'logs', label: 'LOGS' },
];

export function CommandCentreHeader({
  activeView,
  onlineCount,
  totalAgents,
  isExecuting,
  unreadNotifications,
  emergencyStopped,
  isFullscreen,
  soundEnabled,
  speechSupported,
  speechListening,
  speechSpeaking,
  micEnabled,
  onToggleListening,
  onStopSpeaking,
  onSelectView,
  onOpenNotifications,
  onToggleFullscreen,
  onToggleSound,
  onToggleEmergencyStop,
}: CommandCentreHeaderProps) {
  const [clock, setClock] = useState('');

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setClock(
        d.toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const opLabel = emergencyStopped
    ? 'HALTED'
    : isExecuting
      ? 'EXECUTING'
      : 'OPERATIONAL';
  const opColor = emergencyStopped
    ? 'text-rose-400'
    : isExecuting
      ? 'text-cyan-300'
      : 'text-emerald-400';
  const dotColor = emergencyStopped
    ? 'bg-rose-500'
    : isExecuting
      ? 'bg-cyan-400 animate-pulse-dot'
      : 'bg-emerald-400';

  return (
    <header className="z-40 shrink-0 border-b border-white/8 bg-[#05070b]">
      {/* Primary compact command bar */}
      <div className="flex h-11 items-center justify-between gap-3 px-3 sm:px-4">
        {/* Brand + Status */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectView('core')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 hover:opacity-90"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
              <circle cx="12" cy="12" r="10.5" fill="none" stroke="var(--hud-accent)" strokeWidth="1" strokeOpacity="0.65" strokeDasharray="3 2" />
              <circle cx="12" cy="12" r="5.5" fill="var(--hud-accent)" fillOpacity="0.16" stroke="var(--hud-accent)" strokeWidth="1.2" />
              <circle cx="12" cy="12" r="2" fill="#e2e8f0" />
            </svg>
            <span className="font-display text-xs font-bold tracking-[0.22em] text-slate-100">
              AETHERIS
            </span>
          </button>

          <span className="hidden h-3.5 w-px bg-white/10 sm:inline-block" />

          <span className="hidden font-mono-tabular text-[10px] tracking-[0.18em] text-slate-400 sm:inline">
            COMMAND CENTRE
          </span>

          <div className="hidden items-center gap-1.5 font-mono-tabular text-[10px] tracking-[0.14em] md:flex">
            <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
            <span className={opColor}>{opLabel}</span>
          </div>

          <span className="hidden font-mono-tabular text-[10px] text-slate-500 lg:inline">
            {onlineCount}/{totalAgents} ONLINE
          </span>
        </div>

        {/* Right utilities */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden font-mono-tabular text-[10px] text-slate-400 xl:inline mr-1">
            {clock}
          </span>

          {speechSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="inline-flex items-center gap-1 border border-cyan-400/50 bg-cyan-500/15 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25"
              title="Stop active speech output"
            >
              <VolumeX className="h-3 w-3" />
              <span className="hidden sm:inline">MUTE</span>
            </button>
          )}

          {speechSupported && (
            <button
              type="button"
              onClick={onToggleListening}
              disabled={!micEnabled}
              className={`inline-flex h-7 w-7 items-center justify-center border transition-colors disabled:opacity-40 ${
                speechListening
                  ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-[#080a0f] text-slate-400 hover:border-white/25 hover:text-slate-100'
              }`}
              title={
                !micEnabled
                  ? 'Microphone disabled in Voice Centre'
                  : speechListening
                    ? 'Stop voice listening'
                    : 'Start voice command'
              }
              aria-label="Toggle voice microphone"
            >
              {speechListening || !micEnabled ? (
                <MicOff className="h-3.5 w-3.5" />
              ) : (
                <Mic className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            className="hidden h-7 w-7 items-center justify-center border border-white/10 bg-[#080a0f] text-slate-400 transition-colors hover:border-white/25 hover:text-slate-100 sm:inline-flex"
            title={soundEnabled ? 'Mute UI audio' : 'Enable subtle UI audio'}
            aria-label="Toggle UI sound"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative inline-flex h-7 items-center justify-center gap-1 border border-white/10 bg-[#080a0f] px-1.5 font-mono-tabular text-[10px] text-slate-300 transition-colors hover:border-white/25 hover:text-slate-100"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="h-3.5 w-3.5" />
            {unreadNotifications > 0 && (
              <span className="text-cyan-300">{unreadNotifications}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectView('settings')}
            className={`inline-flex h-7 w-7 items-center justify-center border transition-colors ${
              activeView === 'settings'
                ? 'border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] text-[var(--hud-accent)]'
                : 'border-white/10 bg-[#080a0f] text-slate-400 hover:border-white/25 hover:text-slate-100'
            }`}
            title="Settings"
            aria-label="Settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex h-7 w-7 items-center justify-center border border-white/10 bg-[#080a0f] text-slate-400 transition-colors hover:border-white/25 hover:text-slate-100"
            title={isFullscreen ? 'Exit fullscreen (ESC)' : 'Enter fullscreen'}
            aria-label="Toggle fullscreen"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5 text-cyan-300" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleEmergencyStop}
            className={`inline-flex h-7 items-center gap-1 border px-2 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] transition-colors whitespace-nowrap shrink-0 ${
              emergencyStopped
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                : 'border-rose-500/50 bg-rose-500/12 text-rose-300 hover:bg-rose-500/25'
            }`}
            title={emergencyStopped ? 'Release emergency stop' : 'Emergency stop all missions'}
          >
            <ShieldAlert className="h-3 w-3" />
            <span>{emergencyStopped ? 'RESUME' : 'STOP'}</span>
          </button>
        </div>
      </div>

      {/* Ultra-slim navigation strip */}
      <nav
        className="flex items-center gap-1 overflow-x-auto border-t border-white/6 bg-[#040508] px-3 sm:px-4"
        aria-label="Command Centre navigation"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={`border-b-2 px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.14em] transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-[var(--hud-accent)] text-slate-100 bg-white/[0.025]'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
