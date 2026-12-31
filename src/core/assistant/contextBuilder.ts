import type { AgentConfig, Mission } from '../types';
import { memoryManager } from '../memory';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { assistantConversationManager } from './conversationManager';
import {
  ASSISTANT_LIMITS,
  type AssistantContextBundle,
  type AssistantGoalRecord,
  type ContextMemoryItem,
  type ParsedAssistantIntent,
} from './assistantTypes';

/**
 * Builds permission-checked, bounded personal context for the assistant
 * directly on top of existing Aetheris memory layers & conversation manager.
 * Applies namespace isolation, expiration policy, old-vs-new conflict detection,
 * and explicit provenance tracking without creating a second memory store.
 */
export function buildAssistantContext(params: {
  intent: ParsedAssistantIntent;
  requestingAgent?: AgentConfig;
  missions: Mission[];
  activeGoal?: AssistantGoalRecord | null;
}): AssistantContextBundle {
  const { intent, requestingAgent, missions, activeGoal } = params;
  const now = Date.now();
  const expiryMs = ASSISTANT_LIMITS.MEMORY_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
  const query = intent.keywords.join(' ') || intent.sanitizedInput;

  const canReadMemory = !requestingAgent || requestingAgent.permissions.includes('read_memory');
  const rawResults = canReadMemory
    ? memoryManager.search(query, {
        limit: ASSISTANT_LIMITS.MAX_MEMORIES_IN_CONTEXT * 2,
        includeArchived: false,
      })
    : [];

  let expiredMemoriesSkipped = 0;
  const memories: ContextMemoryItem[] = [];
  let totalChars = 0;

  for (const res of rawResults) {
    const rec = res.record;
    // Private namespace isolation
    const layer = rec.layer ?? rec.tier;
    if (layer === 'agent' && requestingAgent && rec.agentId !== requestingAgent.id) {
      continue;
    }
    // Expiration policy (working/episodic older than retention window skipped)
    if ((layer === 'working' || layer === 'episodic') && now - rec.updatedAt > expiryMs) {
      expiredMemoriesSkipped++;
      continue;
    }

    const boundedContent = rec.content.slice(0, 400);
    if (totalChars + boundedContent.length > ASSISTANT_LIMITS.MAX_CONTEXT_CHARS) {
      break;
    }
    totalChars += boundedContent.length;
    memories.push({
      memoryId: rec.id,
      title: rec.title,
      content: boundedContent,
      layer: String(layer),
      agentId: rec.agentId,
      source: rec.source,
      relevanceScore: res.score,
      verificationStatus: res.verificationStatus,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      provenanceOrigin: rec.provenance.originType,
      reason: res.retrievalReason,
    });
    if (memories.length >= ASSISTANT_LIMITS.MAX_MEMORIES_IN_CONTEXT) break;
  }

  // Detect conflicts between older/newer memories and indexed knowledge attributes
  const indexConflicts = crossModalIndex.getConflicts().map((c) => {
    const sorted = [...c.records].sort((a, b) => a.timestamp - b.timestamp);
    const oldest = sorted[0];
    const newest = sorted[sorted.length - 1];
    return {
      key: c.attributeKey,
      oldSource: oldest.sourceName,
      oldValue: oldest.value,
      newSource: newest.sourceName,
      newValue: newest.value,
    };
  });

  // Also detect simple key: value conflicts between retrieved memories
  const memKv = new Map<string, { source: string; value: string; ts: number }>();
  for (const m of [...memories].sort((a, b) => a.updatedAt - b.updatedAt)) {
    for (const line of m.content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z][A-Za-z0-9_\s-]{1,28})\s*[:=]\s*([^\r\n]{1,100})$/);
      if (!match) continue;
      const key = match[1].trim().toLowerCase();
      const val = match[2].trim();
      const prev = memKv.get(key);
      if (prev && prev.value.toLowerCase() !== val.toLowerCase() && prev.source !== m.source) {
        if (!indexConflicts.some((c) => c.key.toLowerCase() === key)) {
          indexConflicts.push({
            key: match[1].trim(),
            oldSource: prev.source,
            oldValue: prev.value,
            newSource: m.source,
            newValue: val,
          });
        }
      } else {
        memKv.set(key, { source: m.source, value: val, ts: m.updatedAt });
      }
    }
  }

  const preferences = assistantConversationManager.getPreferences(true);
  const recentTurns = assistantConversationManager.getRecentTurns();
  const activeMissionsCount = missions.filter(
    (m) => m.status === 'running' || m.status === 'paused' || m.status === 'awaiting_approval'
  ).length;

  const provenanceNotes: string[] = [];
  if (!canReadMemory) {
    provenanceNotes.push(
      `Memory access restricted: ${requestingAgent?.name ?? 'agent'} lacks "read_memory" permission.`
    );
  }
  if (expiredMemoriesSkipped > 0) {
    provenanceNotes.push(`Skipped ${expiredMemoriesSkipped} expired working/episodic memory record(s).`);
  }
  if (preferences.length > 0) {
    provenanceNotes.push(`Loaded ${preferences.length} user-approved preference(s).`);
  }

  return {
    sessionId: assistantConversationManager.getSessionId(),
    sessionSummary: assistantConversationManager.buildSessionSummary(),
    recentTurnsCount: recentTurns.length,
    memories,
    preferences,
    activeProjectTitle: activeGoal?.title,
    activeMissionsCount,
    memoryConflicts: indexConflicts.slice(0, 8),
    expiredMemoriesSkipped,
    totalContextChars: totalChars,
    provenanceNotes,
  };
}
