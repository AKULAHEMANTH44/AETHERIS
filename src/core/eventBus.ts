import type { AgentConfig, AgentMessage, MessageType } from './types';
import { securityGuard } from './security';

export type MessageListener = (message: AgentMessage) => void;

const VALID_MESSAGE_TYPES = new Set<MessageType>([
  'task_assign',
  'task_accept',
  'progress_update',
  'data_query',
  'data_response',
  'validation_request',
  'validation_result',
  'result_submit',
  'error_report',
  'cancel_signal',
]);

/**
 * Deterministic local message bus powering real agent-to-agent communication.
 * Includes message validation, duplicate-message protection (dedupKey),
 * permission-checked agent handoffs, and traceable bounded history.
 */
export class MessageBus {
  private listeners = new Set<MessageListener>();
  private history: AgentMessage[] = [];
  private dedupMap = new Map<string, AgentMessage>();
  private maxHistory: number;
  private rejectedCount = 0;
  private dedupedCount = 0;

  constructor(maxHistory = 500) {
    this.maxHistory = maxHistory;
  }

  subscribe(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(params: {
    missionId: string;
    fromAgentId: string;
    toAgentId: string;
    type: MessageType;
    summary: string;
    payload?: Record<string, unknown>;
    dedupKey?: string;
  }): AgentMessage {
    if (
      !params.missionId?.trim() ||
      !params.fromAgentId?.trim() ||
      !params.toAgentId?.trim() ||
      !params.summary?.trim() ||
      !VALID_MESSAGE_TYPES.has(params.type)
    ) {
      this.rejectedCount++;
      throw new Error('Invalid MessageBus payload: missing required fields or invalid message type.');
    }

    if (params.dedupKey && this.dedupMap.has(params.dedupKey)) {
      this.dedupedCount++;
      return this.dedupMap.get(params.dedupKey)!;
    }

    const message: AgentMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      missionId: params.missionId.trim(),
      fromAgentId: params.fromAgentId.trim(),
      toAgentId: params.toAgentId.trim(),
      type: params.type,
      summary: params.summary.trim().slice(0, 600),
      payload: params.payload,
      timestamp: Date.now(),
    };

    this.history.push(message);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }

    if (params.dedupKey) {
      this.dedupMap.set(params.dedupKey, message);
      if (this.dedupMap.size > this.maxHistory) {
        const firstKey = this.dedupMap.keys().next().value;
        if (firstKey) this.dedupMap.delete(firstKey);
      }
    }

    for (const listener of this.listeners) {
      try {
        listener(message);
      } catch {
        // Isolate subscriber faults so one UI observer never stalls orchestration
      }
    }

    return message;
  }

  /**
   * Permission-checked agent-to-agent handoff enforced through SecurityGuard.
   */
  emitHandoff(params: {
    missionId: string;
    fromAgent: AgentConfig;
    toAgentId: string;
    summary: string;
    payload?: Record<string, unknown>;
    dedupKey?: string;
  }): { ok: boolean; message?: AgentMessage; reason?: string } {
    const check = securityGuard.validateCommunication(params.fromAgent, params.toAgentId);
    if (!check.allowed) {
      this.rejectedCount++;
      securityGuard.recordAudit(
        params.fromAgent.id,
        `handoff_denied:${params.toAgentId}`,
        'denied',
        check.reason,
        'blocked',
        params.missionId
      );
      return { ok: false, reason: check.reason };
    }
    const msg = this.emit({
      missionId: params.missionId,
      fromAgentId: params.fromAgent.id,
      toAgentId: params.toAgentId,
      type: 'data_response',
      summary: params.summary,
      payload: params.payload,
      dedupKey: params.dedupKey,
    });
    return { ok: true, message: msg };
  }

  getHistory(filter?: { agentId?: string; missionId?: string; limit?: number }): AgentMessage[] {
    let result = this.history;
    if (filter?.missionId) {
      result = result.filter((m) => m.missionId === filter.missionId);
    }
    if (filter?.agentId) {
      result = result.filter(
        (m) => m.fromAgentId === filter.agentId || m.toAgentId === filter.agentId
      );
    }
    const limit = filter?.limit ?? 100;
    return result.slice(-limit);
  }

  getStats(): { buffered: number; rejected: number; deduped: number } {
    return {
      buffered: this.history.length,
      rejected: this.rejectedCount,
      deduped: this.dedupedCount,
    };
  }

  clear(): void {
    this.history = [];
    this.dedupMap.clear();
  }
}

export const messageBus = new MessageBus();
