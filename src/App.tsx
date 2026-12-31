import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Cpu } from 'lucide-react';
import type { AgentConfig, MemoryAccessEvent, Mission, ParsedAttachment } from './core/types';
import { orchestrator } from './core/orchestrator';
import { parseCommand } from './core/parser';
import { memoryManager } from './core/memory';
import { conversationManager } from './core/conversationManager';
import { DEFAULT_VOICE_SETTINGS } from './core/voiceEngine';
import { useAetheris } from './hooks/useAetheris';
import { useSpeech } from './hooks/useSpeech';
import { CommandCentreHeader, type CommandNavView } from './components/hud/CommandCentreHeader';
import { AgentGrid21 } from './components/hud/AgentGrid21';
import { LiveTerminalConsole, type ConsoleEvent } from './components/hud/LiveTerminalConsole';
import { StartupSequence, type StartupStep } from './components/hud/StartupSequence';
import { SystemMonitorView } from './components/hud/SystemMonitorView';
import { SecurityCentreView } from './components/hud/SecurityCentreView';
import { SettingsView, type HudAccentTheme } from './components/hud/SettingsView';
import { LeftHudPanel } from './components/hud/LeftHudPanel';
import { RightHudPanel } from './components/hud/RightHudPanel';
import { CommandConsole } from './components/hud/CommandConsole';
import { ConversationPanel } from './components/hud/ConversationPanel';
import { IntelligenceLogsView, SmoothHudDrawer } from './components/hud/IntelligenceLogsView';
import { uiAudio } from './components/hud/uiAudio';
import { MissionDrawer } from './components/MissionDrawer';
import { MissionControlView } from './components/MissionControlView';
import { AgentsView } from './components/AgentsView';
import { StudioView } from './components/StudioView';
import { MemoryView } from './components/MemoryView';
import { WorkflowsView } from './components/WorkflowsView';
import { MultimodalView } from './components/MultimodalView';
import { KnowledgeView } from './components/KnowledgeView';
import { AssistantView } from './components/AssistantView';
import { ProjectWorkspaceView } from './components/ProjectWorkspaceView';
import { LocalVaultView } from './components/LocalVaultView';
import { DesktopBridgeView } from './components/DesktopBridgeView';
import { SoftwareStudioView } from './components/SoftwareStudioView';
import { BuildPreviewCentreView } from './components/BuildPreviewCentreView';
import { RuntimeCommandCentreView } from './components/RuntimeCommandCentreView';
import { BrowserCommandCentreView } from './components/BrowserCommandCentreView';
import { UniversalAutomationCentreView } from './components/UniversalAutomationCentreView';
import { QualityCommandCentreView } from './components/QualityCommandCentreView';
import { SecurityCommandCentreView } from './components/SecurityCommandCentreView';
import { IdentityCentreView } from './components/IdentityCentreView';
import { WorkflowCentreView } from './components/WorkflowCentreView';
import { ResearchCentreView } from './components/ResearchCentreView';
import { AnalyticsCentreView } from './components/AnalyticsCentreView';
import { CommunicationCentreView } from './components/CommunicationCentreView';
import { WebIntelligenceCentreView } from './components/WebIntelligenceCentreView';
import { ApplicationDevelopmentCentreView } from './components/ApplicationDevelopmentCentreView';
import { DeliveryCentreView } from './components/DeliveryCentreView';
import { ProjectIntelligenceCentreView } from './components/ProjectIntelligenceCentreView';
import { KnowledgeSkillsCentreView } from './components/KnowledgeSkillsCentreView';
import { SkillExecutionCentreView } from './components/SkillExecutionCentreView';
import { ProjectOperationsCentreView } from './components/ProjectOperationsCentreView';
import { DigitalWorkspaceCentreView } from './components/DigitalWorkspaceCentreView';
import { MonitoringCentreView } from './components/MonitoringCentreView';
import { PersistentRuntimeCentreView } from './components/PersistentRuntimeCentreView';
import { IntegrationCentreView } from './components/IntegrationCentreView';
import { ConnectedWorkspaceCentreView } from './components/ConnectedWorkspaceCentreView';
import { TransactionCentreView } from './components/TransactionCentreView';
import { GovernanceCentreView } from './components/GovernanceCentreView';
import { UtilityPanel } from './components/UtilityPanel';
import { ErrorBoundary } from './components/ErrorBoundary';

const HolographicCore = lazy(() =>
  import('./components/hud/HolographicCore').then((m) => ({ default: m.HolographicCore }))
);

const STARTUP_SEEN_KEY = 'aetheris_startup_seen_v15';
const ACCENT_THEME_KEY = 'aetheris_accent_theme';

function AetherisShell() {
  const {
    ready,
    agents,
    snapshot,
    messages,
    latestSignal,
    memories,
    workflows,
    auditLogs,
    emergencyStopped,
    notifications,
    settings,
    storageEngine,
    conversation,
    submitCommand,
    runWorkflow,
    saveWorkflow,
    deleteWorkflow,
    updateAgent,
    deleteAgent,
    toggleEmergencyStop,
    updateSettings,
    cancelMission,
    markAllNotificationsRead,
    resetAllLocalData,
  } = useAetheris();

  const [view, setView] = useState<CommandNavView>('core');
  const [show3DCore, setShow3DCore] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'mission' | 'agent'>('mission');
  const [inspectedMissionId, setInspectedMissionId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [utilityPanel, setUtilityPanel] = useState<'notifications' | 'settings' | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [memoryEvents, setMemoryEvents] = useState<MemoryAccessEvent[]>([]);
  const [startupVisible, setStartupVisible] = useState(true);
  const [startupSeenBefore, setStartupSeenBefore] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STARTUP_SEEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [accentTheme, setAccentTheme] = useState<HudAccentTheme>(() => {
    try {
      const saved = window.localStorage.getItem(ACCENT_THEME_KEY) as HudAccentTheme | null;
      return saved && ['cyan', 'emerald', 'violet', 'amber'].includes(saved) ? saved : 'cyan';
    } catch {
      return 'cyan';
    }
  });
  const [pendingConfirm, setPendingConfirm] = useState<{
    text: string;
    attachments: ParsedAttachment[];
    targetAgentId: string | null;
    source: 'text' | 'voice';
    reason: string;
  } | null>(null);

  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const welcomePlayedRef = useRef(false);
  const bootTimestampRef = useRef<number>(Date.now());

  const unreadCount = notifications.filter((n) => !n.read).length;
  const onlineCount = agents.filter((a) => a.enabled && a.status !== 'OFFLINE').length;

  // Apply configurable HUD accent theme cleanly on documentElement
  useEffect(() => {
    document.documentElement.setAttribute('data-accent', accentTheme);
    try {
      window.localStorage.setItem(ACCENT_THEME_KEY, accentTheme);
    } catch {
      // ignore storage errors
    }
  }, [accentTheme]);

  // Keep memory access logs synced for LiveTerminalConsole and Security Centre
  useEffect(() => {
    const syncLogs = () => setMemoryEvents(memoryManager.getAccessLogs(60));
    syncLogs();
    const unsub = memoryManager.subscribe(syncLogs);
    return () => unsub();
  }, []);

  const speech = useSpeech((transcript) => {
    if (transcript.trim()) {
      void handleCommandSubmit(transcript, [], null, 'voice');
    }
  });

  // Real startup sequence steps reflecting actual hydration progress
  const startupSteps = useMemo<StartupStep[]>(() => {
    const agentsLoaded = ready && agents.length > 0;
    const storageOk = ready;
    const memOk = ready;
    const wfOk = ready;
    const voiceChecked = ready;
    return [
      {
        id: 'storage',
        label: 'Local Persistence Engine',
        detail: storageOk ? `${storageEngine} ready` : 'Mounting IndexedDB v3…',
        status: storageOk ? 'done' : 'active',
      },
      {
        id: 'agents',
        label: 'Agent Registry Matrix',
        detail: agentsLoaded ? `${agents.length} units initialized` : 'Hydrating 21 agents…',
        status: agentsLoaded ? 'done' : storageOk ? 'active' : 'pending',
      },
      {
        id: 'memory',
        label: '5-Layer Memory Engine',
        detail: memOk ? `${memories.length} records indexed` : 'Checking memory layers…',
        status: memOk ? 'done' : 'pending',
      },
      {
        id: 'workflows',
        label: 'Workflow & Security Guard',
        detail: wfOk ? `${workflows.length} workflows · ULTRON active` : 'Loading policies…',
        status: wfOk ? 'done' : 'pending',
      },
      {
        id: 'voice',
        label: 'Voice Interface Subsystem',
        detail: voiceChecked
          ? speech.capabilities.sttSupported
            ? 'STT/TTS detected'
            : 'TTS-only browser runtime'
          : 'Probing Web Speech…',
        status: voiceChecked ? 'done' : 'pending',
      },
    ];
  }, [ready, storageEngine, agents.length, memories.length, workflows.length, speech.capabilities.sttSupported]);

  const startupProgress = useMemo(() => {
    const done = startupSteps.filter((s) => s.status === 'done').length;
    return Math.round((done / startupSteps.length) * 100);
  }, [startupSteps]);

  // Real startup events fed into the Live Activity Console (zero fabricated logs)
  const startupEvents = useMemo<ConsoleEvent[]>(() => {
    if (!ready) return [];
    const base = bootTimestampRef.current;
    return [
      {
        id: 'boot_storage',
        timestamp: base,
        source: 'KERNEL',
        accent: '#06b6d4',
        prefix: 'SYS',
        text: `Local persistence mounted (${storageEngine}) · Zero API keys required.`,
      },
      {
        id: 'boot_agents',
        timestamp: base + 1,
        source: 'JARVIS',
        accent: '#10b981',
        prefix: 'INIT',
        text: `${onlineCount}/${agents.length} agents online · ${workflows.length} workflows · ${memories.length} memory records.`,
      },
    ];
  }, [ready, storageEngine, onlineCount, agents.length, workflows.length, memories.length]);

  const finishStartup = () => {
    setStartupVisible(false);
    setStartupSeenBefore(true);
    try {
      window.localStorage.setItem(STARTUP_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  // Sync temporary session-only voice capture buffer (never persisted)
  useEffect(() => {
    conversationManager.setTempVoiceBuffer(speech.interimTranscript);
  }, [speech.interimTranscript]);

  // Sync orchestrator coreState & voice engine visual state authentically
  useEffect(() => {
    if (speech.listening && !snapshot.activeMissionId) {
      orchestrator.setCoreState('LISTENING');
    } else if (!speech.listening && snapshot.coreState === 'LISTENING') {
      orchestrator.setCoreState('IDLE');
    }
  }, [speech.listening, snapshot.activeMissionId, snapshot.coreState]);

  useEffect(() => {
    if (snapshot.coreState === 'THINKING') speech.setExternalPhase('PROCESSING');
    else if (snapshot.coreState === 'EXECUTING' || snapshot.coreState === 'COLLABORATING')
      speech.setExternalPhase('EXECUTING');
    else if (snapshot.coreState === 'COMPLETED') speech.setExternalPhase('COMPLETED');
    else if (snapshot.coreState === 'ERROR') speech.setExternalPhase('ERROR');
    else if (!speech.listening && !speech.speaking) speech.setExternalPhase('IDLE');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.coreState]);

  // Optional welcome greeting after settings hydrate
  useEffect(() => {
    if (
      ready &&
      !startupVisible &&
      !welcomePlayedRef.current &&
      settings.voice?.announceWelcome &&
      settings.voice?.voiceOutputEnabled
    ) {
      welcomePlayedRef.current = true;
      speech.announceWelcome();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, startupVisible, settings.voice?.announceWelcome, settings.voice?.voiceOutputEnabled]);

  // Sync browser fullscreen events cleanly
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => undefined);
      }
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (ev.key === 'Escape') {
        if (isFullscreen) {
          setIsFullscreen(false);
          if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
        }
        setDrawerOpen(false);
        setUtilityPanel(null);
        return;
      }
      if (inInput) return;
      if (ev.key === '/') {
        ev.preventDefault();
        setView('core');
        setDockCollapsed(false);
        setTimeout(() => commandInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const handleCommandSubmit = async (
    text: string,
    attachments: ParsedAttachment[],
    targetAgentId: string | null,
    source: 'text' | 'voice' = 'text',
    bypassConfirm = false
  ) => {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;

    speech.interruptForNewCommand();

    const parsedPreview = parseCommand(trimmed, attachments, targetAgentId);
    if (!bypassConfirm && parsedPreview.requiresConfirmation) {
      setPendingConfirm({
        text,
        attachments,
        targetAgentId,
        source,
        reason:
          parsedPreview.confirmationReason ??
          'Please confirm this sensitive command before executing.',
      });
      if (settings.voice?.voiceOutputEnabled) {
        speech.announceError('Confirmation required before executing this command.');
      }
      return;
    }

    if (settings.soundEnabled) uiAudio.activate();
    setPendingConfirm(null);
    setUtilityPanel(null);
    setDrawerMode('mission');
    setDrawerOpen(true);

    const collabNames = parsedPreview.collaboratingAgentIds.map(
      (id) => agents.find((a) => a.id === id)?.name ?? id.toUpperCase()
    );
    const targetName =
      (targetAgentId && agents.find((a) => a.id === targetAgentId)?.name) ||
      (parsedPreview.directCommandAgentId &&
        agents.find((a) => a.id === parsedPreview.directCommandAgentId)?.name) ||
      'JARVIS';

    void conversationManager.addEntry({
      role: 'user',
      source,
      agentId: 'user',
      agentName: 'USER',
      text: trimmed || `Attached ${attachments.length} file(s)`,
      collaborators: collabNames.length > 1 ? collabNames : undefined,
    });

    if (settings.voice?.voiceOutputEnabled && !parsedPreview.isEmergencyStopCommand) {
      speech.announceTaskStart(
        parsedPreview.extractedTopic,
        collabNames.length > 1 ? collabNames : [targetName]
      );
    }

    const mission = await submitCommand(text, attachments, targetAgentId);
    if (mission) {
      setInspectedMissionId(mission.id);
      if (settings.soundEnabled) {
        if (mission.status === 'completed') uiAudio.complete();
        else uiAudio.warning();
      }
      const replyText =
        mission.finalReport?.summary ??
        mission.error ??
        `Mission "${mission.title}" finished with status: ${mission.status}.`;
      const participatingNames = Array.from(
        new Set(
          mission.steps
            .map((s) => agents.find((a) => a.id === s.agentId)?.name ?? s.agentId.toUpperCase())
            .filter((n) => n !== 'JARVIS')
        )
      );

      void conversationManager.addEntry({
        role: 'assistant',
        source,
        agentId: 'jarvis',
        agentName: 'JARVIS',
        text: replyText,
        missionId: mission.id,
        collaborators: participatingNames.length > 1 ? participatingNames : undefined,
      });

      if (settings.speechOutputEnabled || settings.voice?.voiceOutputEnabled) {
        if (mission.status === 'completed' && mission.finalReport) {
          speech.announceCompletion(mission.finalReport.summary);
        } else if (mission.status === 'failed' || mission.status === 'cancelled') {
          speech.announceError(mission.error ?? `Mission ${mission.status}.`);
        }
      }
    }
  };

  const handleSelectAgentNode = (agentId: string) => {
    if (settings.soundEnabled) uiAudio.activate();
    setSelectedAgentId(agentId);
    setDrawerMode('agent');
    setUtilityPanel(null);
    setDrawerOpen(true);
  };

  const handleInspectMission = (mission: Mission) => {
    setInspectedMissionId(mission.id);
    setDrawerMode('mission');
    setUtilityPanel(null);
    setDrawerOpen(true);
  };

  const handleToggleAgentPause = (agent: AgentConfig) => {
    if (!agent.enabled) return;
    void updateAgent({
      ...agent,
      status: agent.status === 'PAUSED' ? 'ONLINE' : 'PAUSED',
    });
  };

  const handleToggleAgentEnabled = (agent: AgentConfig) => {
    void updateAgent({
      ...agent,
      enabled: !agent.enabled,
      status: agent.enabled ? 'OFFLINE' : 'ONLINE',
    });
  };

  const inspectedMission =
    snapshot.missions.find((m) => m.id === inspectedMissionId) ??
    snapshot.missions[0] ??
    null;

  const activeMission =
    snapshot.missions.find((m) => m.id === snapshot.activeMissionId) ?? null;

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;
  const selectedAgentMessages = selectedAgent
    ? messages.filter(
        (m) => m.fromAgentId === selectedAgent.id || m.toAgentId === selectedAgent.id
      )
    : [];

  const isRunning = Boolean(snapshot.activeMissionId);
  const use2D = settings.renderMode === '2d' || webglFailed;

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#020204] text-slate-200 cmd-grid-bg">
      {startupVisible && (
        <StartupSequence
          steps={startupSteps}
          progress={startupProgress}
          ready={ready}
          canSkip={startupSeenBefore || ready}
          reducedMotion={settings.reducedMotion}
          onComplete={finishStartup}
        />
      )}

      <CommandCentreHeader
        activeView={view}
        onlineCount={onlineCount}
        totalAgents={agents.length}
        isExecuting={isRunning}
        unreadNotifications={unreadCount}
        emergencyStopped={emergencyStopped}
        isFullscreen={isFullscreen}
        soundEnabled={settings.soundEnabled}
        speechSupported={speech.capabilities.sttSupported}
        speechListening={speech.listening}
        speechSpeaking={speech.speaking}
        micEnabled={speech.settings.micEnabled}
        onToggleListening={speech.toggleListening}
        onStopSpeaking={speech.stopSpeaking}
        onSelectView={(v) => {
          setView(v);
          setUtilityPanel(null);
        }}
        onOpenNotifications={() =>
          setUtilityPanel((p) => (p === 'notifications' ? null : 'notifications'))
        }
        onToggleFullscreen={toggleFullscreen}
        onToggleSound={() => void updateSettings({ soundEnabled: !settings.soundEnabled })}
        onToggleEmergencyStop={() => {
          speech.stopSpeaking();
          if (settings.soundEnabled) uiAudio.warning();
          toggleEmergencyStop();
        }}
      />

      {pendingConfirm && (
        <div className="z-40 flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/40 bg-amber-950/80 px-4 py-2 font-mono-tabular text-xs text-amber-100">
          <span>
            CONFIRMATION REQUIRED: {pendingConfirm.reason} — &ldquo;{pendingConfirm.text}&rdquo;
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingConfirm(null)}
              className="border border-white/20 px-3 py-1 text-[10px] text-slate-200 hover:bg-white/10"
            >
              CANCEL
            </button>
            <button
              type="button"
              onClick={() => {
                const req = pendingConfirm;
                setPendingConfirm(null);
                void handleCommandSubmit(req.text, req.attachments, req.targetAgentId, req.source, true);
              }}
              className="border border-amber-400/70 bg-amber-500/25 px-3 py-1 text-[10px] font-semibold text-amber-100 hover:bg-amber-500/35"
            >
              CONFIRM &amp; EXECUTE
            </button>
          </div>
        </div>
      )}

      <main className="relative flex-1 overflow-y-auto overflow-x-hidden">
        {!ready ? (
          <div className="flex h-full items-center justify-center font-mono-tabular text-xs tracking-widest text-cyan-300/80">
            INITIALIZING AETHERIS LOCAL ECOSYSTEM…
          </div>
        ) : view === 'core' ? (
          show3DCore ? (
            <div className="relative h-full w-full overflow-hidden">
              <div className="fixed left-3 top-[86px] z-20 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShow3DCore(false)}
                  className="inline-flex items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[#080a0f]/95 px-2.5 py-1 font-mono-tabular text-[10px] text-[var(--hud-accent)] hover:bg-white/10"
                >
                  <span>← GRID VIEW</span>
                </button>
                <button
                  type="button"
                  onClick={() => void updateSettings({ renderMode: use2D ? '3d' : '2d' })}
                  disabled={webglFailed}
                  className="inline-flex items-center gap-1.5 border border-white/15 bg-[#080a0f]/95 px-2.5 py-1 font-mono-tabular text-[10px] text-slate-300 hover:text-cyan-200 disabled:opacity-45"
                >
                  {use2D ? <Cpu className="h-3 w-3 text-cyan-300" /> : <Box className="h-3 w-3 text-cyan-300" />}
                  <span>{use2D ? '2D' : '3D'}</span>
                </button>
              </div>

              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center font-mono-tabular text-xs tracking-widest text-cyan-300/70">
                    LOADING HOLOGRAPHIC CORE…
                  </div>
                }
              >
                <HolographicCore
                  coreState={snapshot.coreState}
                  voiceState={speech.visualState}
                  agents={agents}
                  activeAgentIds={snapshot.activeAgentIds}
                  selectedAgentId={selectedAgentId}
                  latestSignal={latestSignal}
                  reducedMotion={settings.reducedMotion}
                  use2D={use2D}
                  onSelectAgent={handleSelectAgentNode}
                  onWebGLUnavailable={() => setWebglFailed(true)}
                />
              </Suspense>

              <LeftHudPanel
                coreState={snapshot.coreState}
                agents={agents}
                activeAgentIds={snapshot.activeAgentIds}
                missions={snapshot.missions}
                storageEngine={storageEngine}
                emergencyStopped={emergencyStopped}
                collapsed={leftCollapsed}
                immersive={isFullscreen}
                onToggleCollapse={() => setLeftCollapsed((p) => !p)}
                onSelectView={(v) => setView(v)}
              />

              <RightHudPanel
                activeMission={activeMission}
                messages={messages}
                auditLogs={auditLogs}
                storageEngine={storageEngine}
                collapsed={rightCollapsed}
                immersive={isFullscreen}
                onToggleCollapse={() => setRightCollapsed((p) => !p)}
                onInspectMission={handleInspectMission}
              />

              <CommandConsole
                variant="floating"
                coreState={snapshot.coreState}
                voiceState={speech.visualState}
                agents={agents}
                isRunning={isRunning}
                emergencyStopped={emergencyStopped}
                collapsed={dockCollapsed}
                speechSupported={speech.supportedStt}
                speechListening={speech.listening}
                speechSpeaking={speech.speaking}
                speechPaused={speech.paused}
                speechQueueLength={speech.queueLength}
                interimTranscript={speech.interimTranscript}
                micEnabled={speech.settings.micEnabled}
                micPermission={speech.micPermission}
                voiceError={speech.lastError}
                onToggleCollapse={() => setDockCollapsed((p) => !p)}
                onToggleSpeech={speech.toggleListening}
                onDisableMic={() => {
                  speech.disableMicImmediately();
                  void updateSettings({
                    voice: { ...(settings.voice ?? DEFAULT_VOICE_SETTINGS), micEnabled: false },
                  });
                }}
                onPauseSpeech={speech.pauseSpeaking}
                onResumeSpeech={speech.resumeSpeaking}
                onStopSpeech={speech.stopSpeaking}
                onSubmit={(text, atts, targetId) => void handleCommandSubmit(text, atts, targetId, 'text')}
                onCancelActive={() => {
                  if (snapshot.activeMissionId) cancelMission(snapshot.activeMissionId);
                }}
                inputRef={commandInputRef}
              />
            </div>
          ) : (
            <div className="flex min-h-full flex-col gap-2.5 p-2.5 sm:p-3 lg:h-full">
              <AgentGrid21
                agents={agents}
                metrics={snapshot.metrics}
                activeAgentIds={snapshot.activeAgentIds}
                activeMission={activeMission}
                selectedAgentId={drawerOpen && drawerMode === 'agent' ? selectedAgentId : null}
                onSelectAgent={handleSelectAgentNode}
              />

              <LiveTerminalConsole
                agents={agents}
                messages={messages}
                auditLogs={auditLogs}
                missions={snapshot.missions}
                memoryEvents={memoryEvents}
                startupEvents={startupEvents}
                show3DCore={show3DCore}
                onToggle3DCore={() => setShow3DCore((p) => !p)}
              />

              <CommandConsole
                variant="docked"
                coreState={snapshot.coreState}
                voiceState={speech.visualState}
                agents={agents}
                isRunning={isRunning}
                emergencyStopped={emergencyStopped}
                collapsed={false}
                speechSupported={speech.supportedStt}
                speechListening={speech.listening}
                speechSpeaking={speech.speaking}
                speechPaused={speech.paused}
                speechQueueLength={speech.queueLength}
                interimTranscript={speech.interimTranscript}
                micEnabled={speech.settings.micEnabled}
                micPermission={speech.micPermission}
                voiceError={speech.lastError}
                onToggleCollapse={() => undefined}
                onToggleSpeech={speech.toggleListening}
                onDisableMic={() => {
                  speech.disableMicImmediately();
                  void updateSettings({
                    voice: { ...(settings.voice ?? DEFAULT_VOICE_SETTINGS), micEnabled: false },
                  });
                }}
                onPauseSpeech={speech.pauseSpeaking}
                onResumeSpeech={speech.resumeSpeaking}
                onStopSpeech={speech.stopSpeaking}
                onSubmit={(text, atts, targetId) => void handleCommandSubmit(text, atts, targetId, 'text')}
                onCancelActive={() => {
                  if (snapshot.activeMissionId) cancelMission(snapshot.activeMissionId);
                }}
                inputRef={commandInputRef}
              />
            </div>
          )
        ) : view === 'missions' ? (
          <MissionControlView
            agents={agents}
            missions={snapshot.missions}
            auditLogs={auditLogs}
            storageEngine={storageEngine}
            emergencyStopped={emergencyStopped}
            onInspectMission={handleInspectMission}
            onCancelMission={cancelMission}
            onPlanMission={(opts) =>
              orchestrator.previewMission({
                input: opts.input,
                agents,
                priority: opts.priority,
                dryRun: opts.dryRun,
                concurrencyLimit: opts.concurrencyLimit,
                deadlineAt: opts.deadlineAt,
              })
            }
            onApproveMission={(missionId, stepIds) => {
              orchestrator.approveMissionSteps(missionId, stepIds);
            }}
            onRejectMission={(missionId) => {
              orchestrator.rejectMission(missionId);
            }}
            onExecuteMission={(missionId) => {
              void orchestrator.executePreparedMission(missionId, agents);
            }}
            onPauseMission={(missionId) => {
              orchestrator.pauseMission(missionId);
            }}
            onResumeMission={(missionId) => {
              orchestrator.resumeMission(missionId, agents);
            }}
            onRetryMission={(missionId) => {
              void orchestrator.retryFailedSteps(missionId, agents);
            }}
          />
        ) : view === 'system' ? (
          <SystemMonitorView
            agents={agents}
            activeAgentIds={snapshot.activeAgentIds}
            missions={snapshot.missions}
            storageEngine={storageEngine}
            voiceCapabilities={speech.capabilities}
            emergencyStopped={emergencyStopped}
            onSelectAgent={handleSelectAgentNode}
          />
        ) : view === 'security' ? (
          <SecurityCentreView
            agents={agents}
            auditLogs={auditLogs}
            memoryEvents={memoryEvents}
            emergencyStopped={emergencyStopped}
            onUpdateAgent={(a) => void updateAgent(a)}
            onToggleEmergencyStop={toggleEmergencyStop}
          />
        ) : view === 'settings' ? (
          <SettingsView
            settings={settings}
            accentTheme={accentTheme}
            storageEngine={storageEngine}
            onChangeAccent={setAccentTheme}
            onUpdateSettings={(p) => void updateSettings(p)}
            onReplayStartup={() => setStartupVisible(true)}
            onOpenVoiceCentre={() => setView('conversation')}
            onResetAllData={() => void resetAllLocalData()}
          />
        ) : view === 'agents' ? (
          <AgentsView
            agents={agents}
            metrics={snapshot.metrics}
            messages={messages}
            missions={snapshot.missions}
            activeAgentIds={snapshot.activeAgentIds}
            onUpdateAgent={(a) => void updateAgent(a)}
            onInspectAgent={(a) => handleSelectAgentNode(a.id)}
            onOpenStudio={() => setView('studio')}
          />
        ) : view === 'studio' ? (
          <StudioView
            agents={agents}
            onSaveAgent={(a) => void updateAgent(a)}
            onDeleteAgent={(id) => void deleteAgent(id)}
          />
        ) : view === 'conversation' ? (
          <ConversationPanel
            currentSession={conversation.currentSession}
            history={conversation.history}
            tempVoiceBuffer={conversation.tempVoiceBuffer}
            persistenceEnabled={conversation.persistenceEnabled}
            capabilities={speech.capabilities}
            micPermission={speech.micPermission}
            voices={speech.voices}
            supportedLanguages={speech.supportedLanguages}
            voiceSettings={settings.voice ?? DEFAULT_VOICE_SETTINGS}
            speaking={speech.speaking}
            paused={speech.paused}
            queueLength={speech.queueLength}
            listening={speech.listening}
            lastError={speech.lastError}
            onStartNewSession={() => conversationManager.startNewSession()}
            onLoadSession={(id) => conversationManager.loadSession(id)}
            onDeleteSession={(id) => void conversationManager.deleteSession(id)}
            onClearCurrent={() => conversationManager.clearCurrentConversation()}
            onClearAllHistory={() => void conversationManager.clearAllHistory()}
            onUpdateVoiceSettings={(patch) => {
              const merged = { ...(settings.voice ?? DEFAULT_VOICE_SETTINGS), ...patch };
              void updateSettings({
                speechOutputEnabled: merged.voiceOutputEnabled,
                voice: merged,
              });
            }}
            onTestVoice={() =>
              speech.speak(
                'JARVIS online. Local voice synthesis test completed using your browser system voice.',
                { force: true, interrupt: true }
              )
            }
            onToggleListening={speech.toggleListening}
            onDisableMic={() => {
              speech.disableMicImmediately();
              void updateSettings({
                voice: { ...(settings.voice ?? DEFAULT_VOICE_SETTINGS), micEnabled: false },
              });
            }}
            onPauseSpeech={speech.pauseSpeaking}
            onResumeSpeech={speech.resumeSpeaking}
            onStopSpeech={speech.stopSpeaking}
            onRefreshVoices={() => speech.refreshVoices()}
            onOpenMission={(missionId) => {
              setInspectedMissionId(missionId);
              setDrawerMode('mission');
              setDrawerOpen(true);
            }}
            onRunQuickCommand={(cmd) => void handleCommandSubmit(cmd, [], null, 'text')}
          />
        ) : view === 'multimodal' ? (
          <MultimodalView />
        ) : view === 'assistant' ? (
          <AssistantView
            agents={agents}
            missions={snapshot.missions}
            messages={messages}
            emergencyStopped={emergencyStopped}
            voiceCapabilities={speech.capabilities}
            micPermission={speech.micPermission}
            voiceSettings={settings.voice ?? DEFAULT_VOICE_SETTINGS}
            listening={speech.listening}
            speaking={speech.speaking}
            interimTranscript={speech.interimTranscript}
            onToggleListening={speech.toggleListening}
            onSpeak={(text) => speech.speak(text, { force: true, interrupt: true })}
            onStopSpeaking={speech.stopSpeaking}
            onToggleEmergencyStop={toggleEmergencyStop}
            onInspectMission={handleInspectMission}
            onCancelMission={cancelMission}
            onOpenVoiceCentre={() => setView('conversation')}
          />
        ) : view === 'projects' ? (
          <ProjectWorkspaceView
            missions={snapshot.missions}
            storageEngine={storageEngine}
          />
        ) : view === 'vault' ? (
          <LocalVaultView storageEngine={storageEngine} />
        ) : view === 'desktop' ? (
          <DesktopBridgeView />
        ) : view === 'software' ? (
          <SoftwareStudioView />
        ) : view === 'build' ? (
          <BuildPreviewCentreView />
        ) : view === 'runtime' ? (
          <RuntimeCommandCentreView />
        ) : view === 'browser' ? (
          <BrowserCommandCentreView />
        ) : view === 'universal' ? (
          <UniversalAutomationCentreView />
        ) : view === 'quality' ? (
          <QualityCommandCentreView />
        ) : view === 'security_centre' ? (
          <SecurityCommandCentreView />
        ) : view === 'identity' ? (
          <IdentityCentreView />
        ) : view === 'workflow_centre' ? (
          <WorkflowCentreView />
        ) : view === 'research_centre' ? (
          <ResearchCentreView />
        ) : view === 'analytics_centre' ? (
          <AnalyticsCentreView />
        ) : view === 'communication_centre' ? (
          <CommunicationCentreView />
        ) : view === 'web_intelligence_centre' ? (
          <WebIntelligenceCentreView />
        ) : view === 'app_development_centre' ? (
          <ApplicationDevelopmentCentreView />
        ) : view === 'project_intelligence' ? (
          <ProjectIntelligenceCentreView />
        ) : view === 'knowledge_skills_centre' ? (
          <KnowledgeSkillsCentreView />
        ) : view === 'skill_execution_centre' ? (
          <SkillExecutionCentreView />
        ) : view === 'project_operations_centre' ? (
          <ProjectOperationsCentreView />
        ) : view === 'digital_workspace_centre' ? (
          <DigitalWorkspaceCentreView />
        ) : view === 'monitoring_centre' ? (
          <MonitoringCentreView />
        ) : view === 'persistent_runtime_centre' ? (
          <PersistentRuntimeCentreView />
        ) : view === 'integration_centre' ? (
          <IntegrationCentreView />
        ) : view === 'connected_workspace_centre' ? (
          <ConnectedWorkspaceCentreView />
        ) : view === 'transaction_centre' ? (
          <TransactionCentreView />
        ) : view === 'governance_centre' ? (
          <GovernanceCentreView />
        ) : view === 'knowledge' ? (
          <KnowledgeView memories={memories} missions={snapshot.missions} />
        ) : view === 'memory' ? (
          <MemoryView
            memories={memories}
            agents={agents}
            settings={settings}
            onUpdateSettings={(p) => void updateSettings(p)}
          />
        ) : view === 'logs' ? (
          <IntelligenceLogsView
            messages={messages}
            auditLogs={auditLogs}
            missions={snapshot.missions}
          />
        ) : (
          <WorkflowsView
            workflows={workflows}
            agents={agents}
            emergencyStopped={emergencyStopped}
            onRunWorkflow={(wf, input) => {
              setView('core');
              setDrawerMode('mission');
              setDrawerOpen(true);
              void runWorkflow(wf, input).then((m) => setInspectedMissionId(m.id));
            }}
            onSaveWorkflow={(wf) => void saveWorkflow(wf)}
            onDeleteWorkflow={(id) => void deleteWorkflow(id)}
          />
        )}
      </main>

      <SmoothHudDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        <MissionDrawer
          open={drawerOpen}
          mode={drawerMode}
          mission={inspectedMission}
          agent={selectedAgent}
          agentMetrics={selectedAgent ? snapshot.metrics[selectedAgent.id] : undefined}
          agentMessages={selectedAgentMessages}
          activeAgentIds={snapshot.activeAgentIds}
          activeMission={activeMission}
          onClose={() => setDrawerOpen(false)}
          onToggleAgentPause={handleToggleAgentPause}
          onToggleAgentEnabled={handleToggleAgentEnabled}
          onOpenAgentsTab={() => {
            setDrawerOpen(false);
            setView('security');
          }}
        />
      </SmoothHudDrawer>

      <UtilityPanel
        openPanel={utilityPanel}
        notifications={notifications}
        settings={settings}
        storageEngine={storageEngine}
        onClose={() => setUtilityPanel(null)}
        onMarkAllRead={markAllNotificationsRead}
        onUpdateSettings={(p) => void updateSettings(p)}
        onResetAllData={() => void resetAllLocalData()}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AetherisShell />
    </ErrorBoundary>
  );
}
