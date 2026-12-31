import { conversationManager as baseConversationManager } from '../conversationManager';
import { localStore } from '../storage';
import { securityGuard } from '../security';
import {
  ASSISTANT_LIMITS,
  type AssistantPreference,
} from './assistantTypes';

const PREFERENCES_KEY = 'assistant_preferences';

interface StoredPreferencesRecord {
  id: string;
  items: AssistantPreference[];
  updatedAt: number;
}

/**
 * Phase 20 Personal Assistant Conversation Manager.
 * Directly reuses the existing Phase 13 ConversationManager & IndexedDB
 * (`aetheris_local_db` -> `conversations` and `settings` stores).
 * Adds bounded context retention, deterministic session summaries,
 * duplicate-request protection, and user-approved preferences/instructions.
 */
export class AssistantConversationManager {
  private preferences: AssistantPreference[] = [];
  private recentSignatures = new Map<string, number>();
  private hydrated = false;

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    await baseConversationManager.hydrate(true);
    try {
      const stored = await localStore.get<StoredPreferencesRecord>('settings', PREFERENCES_KEY);
      if (stored && Array.isArray(stored.items)) {
        this.preferences = stored.items.slice(0, ASSISTANT_LIMITS.MAX_PREFERENCES_STORED);
      }
    } catch {
      this.preferences = [];
    }
    this.hydrated = true;
  }

  getBaseManager() {
    return baseConversationManager;
  }

  getRecentTurns(maxTurns = ASSISTANT_LIMITS.MAX_CONTEXT_TURNS) {
    const snap = baseConversationManager.getSnapshot();
    return snap.currentSession.entries.slice(-maxTurns);
  }

  getSessionId(): string {
    return baseConversationManager.getSnapshot().currentSession.id;
  }

  /**
   * Deterministic structural summary of the current session (never fabricated reasoning).
   */
  buildSessionSummary(maxTurns = ASSISTANT_LIMITS.MAX_CONTEXT_TURNS): string {
    const turns = this.getRecentTurns(maxTurns);
    if (turns.length === 0) return 'New session — no turns recorded yet.';
    const userCount = turns.filter((t) => t.role === 'user').length;
    const assistantCount = turns.filter((t) => t.role === 'assistant').length;
    const voiceCount = turns.filter((t) => t.source === 'voice').length;
    const recentUserTopics = turns
      .filter((t) => t.role === 'user')
      .slice(-3)
      .map((t) => `"${t.text.slice(0, 48)}"`);
    return `${turns.length} bounded turn(s) (${userCount} user, ${assistantCount} assistant${voiceCount > 0 ? `, ${voiceCount} voice` : ''}). Recent topics: ${recentUserTopics.join(', ') || 'none'}.`;
  }

  isDuplicateRequest(signature: string, now = Date.now()): boolean {
    for (const [sig, ts] of this.recentSignatures.entries()) {
      if (now - ts > ASSISTANT_LIMITS.DUPLICATE_WINDOW_MS) {
        this.recentSignatures.delete(sig);
      }
    }
    const prev = this.recentSignatures.get(signature);
    if (prev && now - prev <= ASSISTANT_LIMITS.DUPLICATE_WINDOW_MS) {
      return true;
    }
    this.recentSignatures.set(signature, now);
    return false;
  }

  clearDuplicateCache(): void {
    this.recentSignatures.clear();
  }

  async recordTurn(params: {
    role: 'user' | 'assistant' | 'system';
    source: 'text' | 'voice';
    agentId: string;
    agentName: string;
    text: string;
    missionId?: string;
    collaborators?: string[];
  }) {
    const boundedText = params.text.slice(0, ASSISTANT_LIMITS.MAX_INPUT_CHARS);
    return baseConversationManager.addEntry({
      ...params,
      text: boundedText,
    });
  }

  setPendingVoiceTranscript(text: string): void {
    baseConversationManager.setTempVoiceBuffer(text);
  }

  getPendingVoiceTranscript(): string {
    return baseConversationManager.getSnapshot().tempVoiceBuffer;
  }

  clearSession(): void {
    baseConversationManager.clearCurrentConversation();
    this.clearDuplicateCache();
  }

  async clearAllHistory(): Promise<void> {
    await baseConversationManager.clearAllHistory();
    this.clearDuplicateCache();
  }

  getPreferences(approvedOnly = false): AssistantPreference[] {
    return approvedOnly
      ? this.preferences.filter((p) => p.approved)
      : [...this.preferences];
  }

  async setPreference(key: string, value: string, approved: boolean): Promise<AssistantPreference> {
    await this.hydrate();
    const cleanKey = key.trim().slice(0, 64);
    const cleanValue = value.trim().slice(0, 240);
    if (!cleanKey || !cleanValue) {
      throw new Error('Preference key and value must be non-empty.');
    }

    const existingIdx = this.preferences.findIndex(
      (p) => p.key.toLowerCase() === cleanKey.toLowerCase()
    );
    const pref: AssistantPreference = {
      id: existingIdx >= 0 ? this.preferences[existingIdx].id : `pref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      key: cleanKey,
      value: cleanValue,
      approved,
      updatedAt: Date.now(),
    };

    if (existingIdx >= 0) this.preferences[existingIdx] = pref;
    else this.preferences.unshift(pref);

    this.preferences = this.preferences.slice(0, ASSISTANT_LIMITS.MAX_PREFERENCES_STORED);
    await localStore.put('settings', {
      id: PREFERENCES_KEY,
      items: this.preferences,
      updatedAt: Date.now(),
    });
    securityGuard.recordAudit(
      'user',
      `assistant_pref:${cleanKey}`,
      'allowed',
      `Saved preference "${cleanKey}" (approved=${approved}).`,
      'info'
    );
    return pref;
  }

  async deletePreference(id: string): Promise<boolean> {
    const before = this.preferences.length;
    this.preferences = this.preferences.filter((p) => p.id !== id);
    if (this.preferences.length === before) return false;
    await localStore.put('settings', {
      id: PREFERENCES_KEY,
      items: this.preferences,
      updatedAt: Date.now(),
    });
    return true;
  }

  async clearPreferencesForTest(): Promise<void> {
    this.preferences = [];
    await localStore.delete('settings', PREFERENCES_KEY);
  }
}

export const assistantConversationManager = new AssistantConversationManager();
