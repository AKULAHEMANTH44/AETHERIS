import { useCallback, useEffect, useState } from 'react';
import type {
  AgentConfig,
  AgentMessage,
  AppNotification,
  AppSettings,
  AuditLogEntry,
  MemoryRecord,
  Mission,
  ParsedAttachment,
  WorkflowDefinition,
} from '../core/types';
import { createDefaultAgents } from '../agents/registry';
import { orchestrator, type OrchestratorSnapshot } from '../core/orchestrator';
import { messageBus } from '../core/eventBus';
import { memoryManager } from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { securityGuard } from '../core/security';
import { localStore } from '../core/storage';
import { workflowEngine } from '../core/workflowEngine';
import { conversationManager, type ConversationSnapshot } from '../core/conversationManager';
import { DEFAULT_VOICE_SETTINGS, voiceEngine } from '../core/voiceEngine';

const DEFAULT_SETTINGS: AppSettings = {
  renderMode: '3d',
  reducedMotion: false,
  soundEnabled: false,
  speechOutputEnabled: false,
  requireApprovalForMemoryWrite: true,
  autoSaveEpisodicMemory: true,
  autoIndexAttachments: true,
  maxHistoryRecords: 60,
  voice: DEFAULT_VOICE_SETTINGS,
};

function makeNotification(
  title: string,
  message: string,
  level: AppNotification['level'],
  missionId?: string
): AppNotification {
  return {
    id: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    message,
    level,
    read: false,
    timestamp: Date.now(),
    missionId,
  };
}

export function useAetheris() {
  const [ready, setReady] = useState(false);
  const [agents, setAgents] = useState<AgentConfig[]>(() => createDefaultAgents());
  const [snapshot, setSnapshot] = useState<OrchestratorSnapshot>(() =>
    orchestrator.getSnapshot()
  );
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [latestSignal, setLatestSignal] = useState<AgentMessage | null>(null);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [emergencyStopped, setEmergencyStopped] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [storageEngine, setStorageEngine] = useState<'IndexedDB' | 'In-Memory'>('IndexedDB');
  const [conversation, setConversation] = useState<ConversationSnapshot>(() =>
    conversationManager.getSnapshot()
  );

  const pushNotification = useCallback(
    (title: string, message: string, level: AppNotification['level'], missionId?: string) => {
      setNotifications((prev) => [makeNotification(title, message, level, missionId), ...prev].slice(0, 40));
    },
    []
  );

  // Hydrate all local stores on mount
  useEffect(() => {
    let active = true;
    async function init() {
      const savedSettings = await localStore.get<{ id: string; value: AppSettings }>('settings', 'app');
      let persistConv = true;
      if (active && savedSettings?.value) {
        const mergedVoice = {
          ...DEFAULT_VOICE_SETTINGS,
          ...(savedSettings.value.voice ?? {}),
          voiceOutputEnabled:
            savedSettings.value.voice?.voiceOutputEnabled ??
            savedSettings.value.speechOutputEnabled ??
            false,
        };
        persistConv = mergedVoice.persistConversations;
        voiceEngine.updateSettings(mergedVoice);
        orchestrator.autoSaveEpisodicMemory = savedSettings.value.autoSaveEpisodicMemory ?? true;
        orchestrator.autoIndexAttachments = savedSettings.value.autoIndexAttachments ?? true;
        setSettings({ ...DEFAULT_SETTINGS, ...savedSettings.value, voice: mergedVoice });
      } else if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        setSettings((prev) => ({ ...prev, reducedMotion: true }));
      }
      await conversationManager.hydrate(persistConv);

      const savedAgents = await localStore.getAll<AgentConfig>('agents');
      const defaults = createDefaultAgents();
      let initialAgents: AgentConfig[];
      if (savedAgents.length === 0) {
        initialAgents = defaults;
        await localStore.putMany('agents', defaults);
      } else {
        const legacyIds = new Set(['coordinator', 'strategist', 'builder', 'sentinel', 'memory', 'automator']);
        const customSaved = savedAgents.filter((a) => !a.isBuiltin);
        const builtinSavedMap = new Map(
          savedAgents.filter((a) => a.isBuiltin && !legacyIds.has(a.id)).map((a) => [a.id, a])
        );

        const mergedBuiltins = defaults.map((def) => {
          const prev = builtinSavedMap.get(def.id);
          if (!prev) return def;
          const statusMap: Record<string, AgentConfig['status']> = {
            active: 'ONLINE',
            busy: 'EXECUTING',
            paused: 'PAUSED',
            disabled: 'OFFLINE',
            error: 'ERROR',
          };
          const normalizedStatus = statusMap[String(prev.status)] ?? prev.status ?? 'ONLINE';
          return {
            ...def,
            enabled: prev.enabled,
            status: normalizedStatus,
            executionRules: prev.executionRules ?? def.executionRules,
          };
        });

        initialAgents = [...mergedBuiltins, ...customSaved];
        await localStore.putMany('agents', initialAgents);
      }

      await orchestrator.hydrate(initialAgents);
      const loadedWorkflows = await workflowEngine.hydrate();
      const savedAudits = await localStore.getAll<AuditLogEntry>('audit_logs');
      if (savedAudits.length > 0) {
        securityGuard.hydrateAuditLogs(savedAudits.sort((a, b) => a.timestamp - b.timestamp));
      }

      if (!active) return;
      setAgents(initialAgents);
      setWorkflows(loadedWorkflows);
      setMemories(memoryManager.getAll());
      setAuditLogs(securityGuard.getAuditLogs());
      setSnapshot(orchestrator.getSnapshot());
      setStorageEngine(localStore.isUsingFallback() ? 'In-Memory' : 'IndexedDB');
      setReady(true);
    }
    void init();

    const unsubOrch = orchestrator.subscribe((snap) => {
      if (active) setSnapshot(snap);
    });
    const unsubBus = messageBus.subscribe((msg) => {
      if (!active) return;
      setLatestSignal(msg);
      setMessages((prev) => [...prev.slice(-199), msg]);
    });
    const unsubMem = memoryManager.subscribe(() => {
      if (active) setMemories(memoryManager.getAll());
    });
    const unsubStop = securityGuard.onEmergencyStopChange((stopped) => {
      if (active) setEmergencyStopped(stopped);
    });
    const unsubAudit = securityGuard.onAuditLog((entry) => {
      if (active) {
        setAuditLogs(securityGuard.getAuditLogs());
        void localStore.put('audit_logs', entry);
      }
    });
    const unsubConv = conversationManager.subscribe((snap) => {
      if (active) setConversation(snap);
    });

    return () => {
      active = false;
      unsubOrch();
      unsubBus();
      unsubMem();
      unsubStop();
      unsubAudit();
      unsubConv();
    };
  }, []);

  const submitCommand = useCallback(
    async (
      input: string,
      attachments: ParsedAttachment[] = [],
      targetAgentId: string | null = null
    ): Promise<Mission | null> => {
      const trimmed = input.trim();
      if (!trimmed && attachments.length === 0) return null;
      const effectiveInput =
        trimmed ||
        `Analyze attached file${attachments.length > 1 ? 's' : ''}: ${attachments.map((a) => a.name).join(', ')}`;

      const mission = await orchestrator.runMission({
        input: effectiveInput,
        agents,
        attachments,
        targetAgentId,
      });

      if (mission.status === 'completed') {
        pushNotification('Mission Completed', mission.finalReport?.summary ?? mission.title, 'success', mission.id);
      } else if (mission.status === 'cancelled') {
        pushNotification('Mission Cancelled', mission.error ?? `"${mission.title}" was stopped.`, 'warning', mission.id);
      } else if (mission.status === 'failed') {
        pushNotification('Mission Failed', mission.error ?? 'Unexpected error during execution.', 'error', mission.id);
      }
      return mission;
    },
    [agents, pushNotification]
  );

  const runWorkflow = useCallback(
    async (workflow: WorkflowDefinition, input: string, attachments: ParsedAttachment[] = []) => {
      const mission = await workflowEngine.execute(workflow, input, agents, attachments);
      setWorkflows(workflowEngine.getAll());
      pushNotification(
        mission.status === 'completed' ? 'Workflow Finished' : 'Workflow Stopped',
        `${workflow.name} — ${mission.finalReport?.summary ?? mission.error ?? mission.status}`,
        mission.status === 'completed' ? 'success' : 'warning',
        mission.id
      );
      return mission;
    },
    [agents, pushNotification]
  );

  const saveWorkflow = useCallback(async (wf: WorkflowDefinition) => {
    await workflowEngine.save(wf);
    setWorkflows(workflowEngine.getAll());
    pushNotification('Workflow Saved', `"${wf.name}" saved locally.`, 'info');
  }, [pushNotification]);

  const deleteWorkflow = useCallback(async (id: string) => {
    await workflowEngine.remove(id);
    setWorkflows(workflowEngine.getAll());
  }, []);

  const updateAgent = useCallback(async (updated: AgentConfig) => {
    const next: AgentConfig = { ...updated, updatedAt: Date.now() };
    setAgents((prev) => {
      const exists = prev.some((a) => a.id === next.id);
      return exists ? prev.map((a) => (a.id === next.id ? next : a)) : [...prev, next];
    });
    orchestrator.ensureMetrics(next.id);
    await localStore.put('agents', next);
    securityGuard.recordAudit(
      'user',
      `agent_saved:${next.id}`,
      'allowed',
      `Updated agent "${next.name}" (${next.status}, ${next.capabilities.length} capabilities).`
    );
  }, []);

  const deleteAgent = useCallback(async (id: string) => {
    const target = agents.find((a) => a.id === id);
    if (!target || target.isBuiltin) return;
    setAgents((prev) => prev.filter((a) => a.id !== id));
    await localStore.delete('agents', id);
    securityGuard.recordAudit('user', `agent_deleted:${id}`, 'allowed', `Deleted custom agent "${target.name}".`);
    pushNotification('Agent Deleted', `Removed custom agent "${target.name}".`, 'info');
  }, [agents, pushNotification]);

  const toggleEmergencyStop = useCallback(() => {
    const next = !securityGuard.isEmergencyStopped();
    securityGuard.setEmergencyStop(next);
    if (next) {
      const cancelled = orchestrator.cancelAllActive();
      orchestrator.setCoreState('ERROR');
      pushNotification(
        'Emergency Stop Active',
        `Halted ${cancelled} active mission(s). New executions are blocked until released.`,
        'error'
      );
    } else {
      orchestrator.setCoreState('IDLE');
      pushNotification('System Resumed', 'Emergency stop released. Ready for new commands.', 'success');
    }
  }, [pushNotification]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const mergedVoice = patch.voice
        ? { ...DEFAULT_VOICE_SETTINGS, ...(prev.voice ?? {}), ...patch.voice }
        : prev.voice
          ? {
              ...prev.voice,
              ...(patch.speechOutputEnabled !== undefined
                ? { voiceOutputEnabled: patch.speechOutputEnabled }
                : {}),
            }
          : DEFAULT_VOICE_SETTINGS;
      const next: AppSettings = {
        ...prev,
        ...patch,
        speechOutputEnabled: mergedVoice.voiceOutputEnabled,
        voice: mergedVoice,
      };
      voiceEngine.updateSettings(mergedVoice);
      conversationManager.setPersistenceEnabled(mergedVoice.persistConversations);
      if (patch.autoSaveEpisodicMemory !== undefined) {
        orchestrator.autoSaveEpisodicMemory = patch.autoSaveEpisodicMemory;
      }
      if (patch.autoIndexAttachments !== undefined) {
        orchestrator.autoIndexAttachments = patch.autoIndexAttachments;
      }
      void localStore.put('settings', { id: 'app', value: next });
      return next;
    });
  }, []);

  const cancelMission = useCallback((missionId: string) => {
    orchestrator.cancelMission(missionId);
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const resetAllLocalData = useCallback(async () => {
    orchestrator.cancelAllActive();
    await Promise.all([
      memoryManager.clearAll(),
      knowledgeGraph.clear(),
      orchestrator.clearHistory(),
      conversationManager.clearAllHistory(),
      localStore.clearAll(),
    ]);
    voiceEngine.stopSpeaking();
    voiceEngine.stopListening(true);
    messageBus.clear();
    const freshAgents = createDefaultAgents();
    await localStore.putMany('agents', freshAgents);
    setAgents(freshAgents);
    setMessages([]);
    setLatestSignal(null);
    await workflowEngine.hydrate();
    setWorkflows(workflowEngine.getAll());
    setAuditLogs([]);
    securityGuard.setEmergencyStop(false, 'Local workspace reset by user.');
    pushNotification('Local Data Reset', 'All local IndexedDB stores have been cleared and re-initialized.', 'info');
  }, [pushNotification]);

  return {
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
  };
}
