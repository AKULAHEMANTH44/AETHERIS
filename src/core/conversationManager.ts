/**
 * Local-first Conversation Manager for Aetheris (Phase 13).
 *
 * Maintains a strict separation between:
 * 1. Temporary voice-session state (live interim transcript, active turn flags) — never persisted.
 * 2. Stored conversation history (text & voice transcripts) — user-controlled IndexedDB persistence.
 */

import type { ConversationEntry, ConversationSession } from './types';
import { localStore } from './storage';

export interface ConversationSnapshot {
  currentSession: ConversationSession;
  history: ConversationSession[];
  tempVoiceBuffer: string;
  persistenceEnabled: boolean;
}

function createEmptySession(title = 'New Session'): ConversationSession {
  const now = Date.now();
  return {
    id: `conv_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    entries: [],
    createdAt: now,
    updatedAt: now,
  };
}

export class ConversationManager {
  private currentSession: ConversationSession = createEmptySession();
  private history: ConversationSession[] = [];
  private tempVoiceBuffer = '';
  private persistenceEnabled = true;
  private listeners = new Set<(snap: ConversationSnapshot) => void>();
  private hydrated = false;

  subscribe(listener: (snap: ConversationSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {
        // Ignore subscriber failures
      }
    }
  }

  getSnapshot(): ConversationSnapshot {
    return {
      currentSession: {
        ...this.currentSession,
        entries: [...this.currentSession.entries],
      },
      history: [...this.history].sort((a, b) => b.updatedAt - a.updatedAt),
      tempVoiceBuffer: this.tempVoiceBuffer,
      persistenceEnabled: this.persistenceEnabled,
    };
  }

  async hydrate(persistenceEnabled = true): Promise<void> {
    this.persistenceEnabled = persistenceEnabled;
    if (this.hydrated) return;
    try {
      const saved = await localStore.getAll<ConversationSession>('conversations');
      this.history = saved.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80);
    } catch {
      this.history = [];
    }
    this.hydrated = true;
    this.emit();
  }

  setPersistenceEnabled(enabled: boolean): void {
    this.persistenceEnabled = enabled;
    this.emit();
  }

  /** Updates ephemeral voice-session buffer without ever touching IndexedDB. */
  setTempVoiceBuffer(text: string): void {
    this.tempVoiceBuffer = text;
    this.emit();
  }

  async addEntry(params: {
    role: ConversationEntry['role'];
    source: ConversationEntry['source'];
    agentId: string;
    agentName: string;
    text: string;
    missionId?: string;
    collaborators?: string[];
  }): Promise<ConversationEntry> {
    const cleaned = params.text.trim();
    const entry: ConversationEntry = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: this.currentSession.id,
      role: params.role,
      source: params.source,
      agentId: params.agentId,
      agentName: params.agentName,
      text: cleaned,
      missionId: params.missionId,
      collaborators: params.collaborators,
      timestamp: Date.now(),
    };

    if (this.currentSession.entries.length === 0 && params.role === 'user') {
      this.currentSession.title = cleaned.slice(0, 52) || 'Conversation';
    }
    this.currentSession.entries.push(entry);
    this.currentSession.updatedAt = entry.timestamp;

    if (this.persistenceEnabled) {
      await this.upsertCurrentIntoHistory();
    }
    this.emit();
    return entry;
  }

  private async upsertCurrentIntoHistory(): Promise<void> {
    const clone: ConversationSession = structuredClone(this.currentSession);
    const idx = this.history.findIndex((s) => s.id === clone.id);
    if (idx >= 0) this.history[idx] = clone;
    else this.history.unshift(clone);
    this.history = this.history.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80);
    await localStore.put('conversations', clone);
  }

  startNewSession(): ConversationSession {
    this.currentSession = createEmptySession();
    this.tempVoiceBuffer = '';
    this.emit();
    return this.currentSession;
  }

  loadSession(sessionId: string): boolean {
    const match = this.history.find((s) => s.id === sessionId);
    if (!match) return false;
    this.currentSession = structuredClone(match);
    this.tempVoiceBuffer = '';
    this.emit();
    return true;
  }

  clearCurrentConversation(): void {
    this.currentSession = createEmptySession();
    this.tempVoiceBuffer = '';
    this.emit();
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.history = this.history.filter((s) => s.id !== sessionId);
    if (this.currentSession.id === sessionId) {
      this.currentSession = createEmptySession();
    }
    await localStore.delete('conversations', sessionId);
    this.emit();
  }

  async clearAllHistory(): Promise<void> {
    this.history = [];
    this.currentSession = createEmptySession();
    this.tempVoiceBuffer = '';
    await localStore.clearStore('conversations');
    this.emit();
  }

  searchHistory(query: string): Array<{ session: ConversationSession; matches: ConversationEntry[] }> {
    const q = query.trim().toLowerCase();
    if (!q) {
      return this.history.map((session) => ({ session, matches: session.entries }));
    }
    const results: Array<{ session: ConversationSession; matches: ConversationEntry[] }> = [];
    for (const session of this.history) {
      const matches = session.entries.filter(
        (e) =>
          e.text.toLowerCase().includes(q) ||
          e.agentName.toLowerCase().includes(q) ||
          e.source.toLowerCase().includes(q)
      );
      if (matches.length > 0 || session.title.toLowerCase().includes(q)) {
        results.push({ session, matches });
      }
    }
    return results;
  }
}

export const conversationManager = new ConversationManager();
