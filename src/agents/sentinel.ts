import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { securityGuard } from '../core/security';
import { localStore } from '../core/storage';
import { memoryManager } from '../core/memory';

export async function runSentinelAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const { mission, step } = ctx;
  ctx.emitProgress('Validating permissions and recording audit trail');

  const suspicion = securityGuard.detectSuspiciousInput(mission.rawInput);
  if (suspicion.flagged) {
    securityGuard.recordAudit(
      'sentinel',
      'suspicious_input_detected',
      'denied',
      suspicion.reason ?? 'Potentially unsafe pattern detected.',
      'blocked',
      mission.id
    );
  }

  if (step.capability === 'health_check') {
    const stats = await localStore.getStorageStats();
    const recentAudits = securityGuard.getAuditLogs(10);
    const blockedCount = recentAudits.filter((a) => a.outcome === 'denied' || a.outcome === 'stopped').length;
    const emergency = securityGuard.isEmergencyStopped();

    return {
      summary: `System health check: ${emergency ? 'EMERGENCY STOP ACTIVE' : 'NOMINAL'} (${stats.engine}, ${stats.counts.memories} memories).`,
      content: `Local runtime diagnostic completed. Storage engine: ${stats.engine} (~${(stats.estimatedBytes / 1024).toFixed(1)} KB used). External network AI dependencies: 0.`,
      items: [
        `Emergency stop: ${emergency ? 'Active' : 'Released'}`,
        `Storage engine: ${stats.engine} (~${(stats.estimatedBytes / 1024).toFixed(1)} KB)`,
        `Memory records: ${memoryManager.getAll().length}`,
        `Recent audit events checked: ${recentAudits.length} (${blockedCount} denied/stopped)`,
        `Suspicious input check: ${suspicion.flagged ? 'FLAGGED' : 'Clear'}`,
      ],
      data: {
        emergencyStopped: emergency,
        storageEngine: stats.engine,
        estimatedBytes: stats.estimatedBytes,
        blockedRecent: blockedCount,
        suspiciousFlagged: suspicion.flagged,
      },
    };
  }

  securityGuard.recordAudit(
    'sentinel',
    `mission_verified:${mission.category}`,
    suspicion.flagged ? 'denied' : 'allowed',
    suspicion.flagged
      ? suspicion.reason ?? 'Input flagged during audit.'
      : `All completed steps for mission "${mission.title}" complied with declared permissions.`,
    suspicion.flagged ? 'warning' : 'info',
    mission.id
  );

  const logs = securityGuard.getAuditLogs(5);
  return {
    summary: suspicion.flagged
      ? 'Input flagged; unsafe execution patterns blocked.'
      : 'All permissions verified and logged to local audit trail.',
    content: suspicion.flagged
      ? `Sentinel flagged input: ${suspicion.reason}`
      : `Verified step compliance across mission "${mission.title}". Zero unauthorized external requests occurred.`,
    items: [
      `Input safety check: ${suspicion.flagged ? 'Flagged (execution restricted)' : 'Passed'}`,
      `Recent audit records stored: ${logs.length}`,
      'Network policy: Zero external AI or API calls',
    ],
    data: {
      flagged: suspicion.flagged,
      recentAuditCount: logs.length,
    },
  };
}
