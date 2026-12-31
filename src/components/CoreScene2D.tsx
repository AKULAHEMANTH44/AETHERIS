import { useEffect, useState } from 'react';
import type { AgentConfig, AgentMessage, CoreState, VoiceVisualState } from '../core/types';

interface CoreScene2DProps {
  coreState: CoreState;
  voiceState?: VoiceVisualState;
  agents: AgentConfig[];
  activeAgentIds: string[];
  selectedAgentId: string | null;
  latestSignal: AgentMessage | null;
  onSelectAgent: (agentId: string) => void;
}

const STATE_HEX: Record<CoreState, string> = {
  IDLE: '#06B6D4',
  LISTENING: '#22D3EE',
  THINKING: '#8B5CF6',
  EXECUTING: '#3B82F6',
  COLLABORATING: '#2DD4BF',
  COMPLETED: '#10B981',
  ERROR: '#F43F5E',
};

/**
 * Lightweight, zero-GPU SVG/CSS 2D Intelligence Network view.
 * Places JARVIS at the center connected to all 20 specialized agent nodes in two clean rings.
 */
export function CoreScene2D({
  coreState,
  voiceState = 'IDLE',
  agents,
  activeAgentIds,
  selectedAgentId,
  latestSignal,
  onSelectAgent,
}: CoreScene2DProps) {
  const [recentBeam, setRecentBeam] = useState<{ from: string; to: string; id: string } | null>(null);
  const cx = 460;
  const cy = 290;
  const accent =
    voiceState === 'SPEAKING'
      ? '#2DD4BF'
      : voiceState === 'VOICE_CAPTURE'
        ? '#38BDF8'
        : STATE_HEX[coreState];
  const isVoiceRing =
    voiceState === 'LISTENING' || voiceState === 'VOICE_CAPTURE' || voiceState === 'SPEAKING';
  const activeSet = new Set(activeAgentIds);

  useEffect(() => {
    if (!latestSignal) return;
    setRecentBeam({ from: latestSignal.fromAgentId, to: latestSignal.toAgentId, id: latestSignal.id });
    const t = setTimeout(() => setRecentBeam((cur) => (cur?.id === latestSignal.id ? null : cur)), 950);
    return () => clearTimeout(t);
  }, [latestSignal]);

  const jarvis = agents.find((a) => a.id === 'jarvis');
  const orbiters = agents.filter((a) => a.id !== 'jarvis');
  const innerCount = Math.min(10, Math.ceil(orbiters.length / 2));

  const positioned = orbiters.map((agent, i) => {
    const isInner = i < innerCount;
    const ringIdx = isInner ? i : i - innerCount;
    const ringTotal = isInner ? innerCount : Math.max(1, orbiters.length - innerCount);
    const angle = (ringIdx / Math.max(1, ringTotal)) * Math.PI * 2 - Math.PI / 2 + (isInner ? 0 : Math.PI / ringTotal);
    const rx = isInner ? 185 : 335;
    const ry = isInner ? 132 : 225;
    return {
      agent,
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    };
  });

  const byId = new Map<string, { x: number; y: number }>();
  if (jarvis) byId.set('jarvis', { x: cx, y: cy });
  positioned.forEach((p) => byId.set(p.agent.id, { x: p.x, y: p.y }));

  return (
    <div className="relative flex h-full w-full items-center justify-center bg-[#020204] px-2">
      <svg
        viewBox="0 0 920 580"
        className="h-full max-h-[720px] w-full max-w-[1120px]"
        role="img"
        aria-label="2D 21-Agent Intelligence Network centered on JARVIS"
      >
        <defs>
          <radialGradient id="coreGlow2d" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.45" />
            <stop offset="55%" stopColor={accent} stopOpacity="0.08" />
            <stop offset="100%" stopColor="#020204" stopOpacity="0" />
          </radialGradient>
        </defs>

        <ellipse cx={cx} cy={cy} rx={335} ry={225} fill="none" stroke="rgba(148,163,184,0.1)" strokeDasharray="3 6" />
        <ellipse cx={cx} cy={cy} rx={185} ry={132} fill="none" stroke="rgba(6,182,212,0.16)" />
        <circle cx={cx} cy={cy} r={120} fill="url(#coreGlow2d)" />

        {/* Real core-to-agent connections */}
        {positioned.map(({ agent, x, y }) => {
          const isActive = activeSet.has(agent.id);
          return (
            <line
              key={`link_${agent.id}`}
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke={isActive ? agent.color : 'rgba(148,163,184,0.14)'}
              strokeWidth={isActive ? 2.2 : 0.9}
              strokeDasharray={isActive ? '6 4' : undefined}
              className={isActive ? 'animate-signal-dash' : undefined}
            />
          );
        })}

        {/* Active real MessageBus beam */}
        {recentBeam && byId.has(recentBeam.from) && byId.has(recentBeam.to) && (
          <line
            x1={byId.get(recentBeam.from)!.x}
            y1={byId.get(recentBeam.from)!.y}
            x2={byId.get(recentBeam.to)!.x}
            y2={byId.get(recentBeam.to)!.y}
            stroke={accent}
            strokeWidth={2.6}
            strokeDasharray="8 4"
            className="animate-signal-dash"
          />
        )}

        {/* Central JARVIS Core */}
        <g
          transform={`translate(${cx}, ${cy})`}
          className="cursor-pointer"
          onClick={() => jarvis && onSelectAgent(jarvis.id)}
        >
          {isVoiceRing && (
            <>
              <circle r={66} fill="none" stroke={accent} strokeWidth={1.2} strokeOpacity={0.55} strokeDasharray="6 6" className="animate-signal-dash" />
              <circle r={82} fill="none" stroke={accent} strokeWidth={0.9} strokeOpacity={0.35} />
            </>
          )}
          <circle r={52} fill="#080a0f" stroke={accent} strokeWidth={2.2} />
          <circle r={34} fill={accent} fillOpacity={0.22} stroke={accent} strokeWidth={1.2} />
          <text
            textAnchor="middle"
            dominantBaseline="middle"
            y={-4}
            fill="#F1F5F9"
            fontSize="13"
            fontWeight="700"
            className="font-display tracking-wider"
          >
            JARVIS
          </text>
          <text
            y={14}
            textAnchor="middle"
            fill={accent}
            fontSize="8.5"
            className="font-mono-tabular"
          >
            {voiceState !== 'IDLE' ? voiceState.replace('_', ' ') : coreState}
          </text>
        </g>

        {/* 20 Orbiting Specialized Agent Nodes */}
        {positioned.map(({ agent, x, y }) => {
          const isActive = activeSet.has(agent.id);
          const isSelected = selectedAgentId === agent.id;
          const isOffline = !agent.enabled || agent.status === 'OFFLINE';
          return (
            <g
              key={agent.id}
              transform={`translate(${x}, ${y})`}
              className="cursor-pointer"
              onClick={() => onSelectAgent(agent.id)}
              opacity={isOffline ? 0.4 : 1}
            >
              <circle
                r={isActive || isSelected ? 24 : 20}
                fill="#080a0f"
                stroke={agent.color}
                strokeWidth={isActive || isSelected ? 2.4 : 1.4}
              />
              <circle r={6} fill={agent.color} fillOpacity={isActive ? 0.95 : 0.7} />
              <text
                y={33}
                textAnchor="middle"
                fill="#F1F5F9"
                fontSize="9.5"
                fontWeight="600"
                className="font-display"
              >
                {agent.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
