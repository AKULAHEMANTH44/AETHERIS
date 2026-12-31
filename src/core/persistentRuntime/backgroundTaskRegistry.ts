/**
 * Aetheris Phase 47 — Background Task Registry.
 * Registers explicitly approved background tasks with strict schemas, versions,
 * resource scope, schedule, permissions, timeouts, retry/checkpoint policies, and expiration.
 * Rejects unknown task kinds and arbitrary scripts/commands.
 */

import {
  hasUnsafePathInput,
  validateAuthorizedPath,
  type BackgroundTaskKind,
  DEFAULT_RUNTIME_LIMITS,
} from './persistentRuntimeEngine';
import { runtimePermissionManager } from './runtimePermissionManager';
import { runtimeAuditManager } from './runtimeAuditManager';

export const ALLOWED_BACKGROUND_TASK_KINDS: BackgroundTaskKind[] = [
  'local_health_check',
  'file_change_monitoring',
  'project_diagnostics',
  'backup_integrity_check',
  'reminder_processing',
  'report_generation',
  'event_aggregation',
  'notification_preparation',
];

export interface BackgroundTaskDefinition {
  taskId: string;
  name: string;
  kind: BackgroundTaskKind;
  ownerPrincipalId: string;
  workflowRef: string;
  skillVersionRef: string;
  authorizedScope: string[];
  scheduleId?: string;
  requiredPermissions: string[];
  maxDurationMs: number;
  maxOutputBytes: number;
  retryLimit: number;
  checkpointEnabled: boolean;
  hasExternalSideEffects: boolean;
  expiresAt: number;
  enabled: boolean;
  cancelled: boolean;
  createdAt: number;
}

export interface RegisterBackgroundTaskInput {
  taskId?: string;
  name: string;
  kind: string;
  ownerPrincipalId: string;
  workflowRef: string;
  skillVersionRef: string;
  authorizedScope: string[];
  requiredPermissions: string[];
  maxDurationMs?: number;
  maxOutputBytes?: number;
  retryLimit?: number;
  checkpointEnabled?: boolean;
  hasExternalSideEffects?: boolean;
  expiresAt?: number;
  approvalId?: string;
  commandText?: string; // Rejected if arbitrary shell command supplied
}

const FORBIDDEN_SCRIPT_RE = /\b(sh\s+-c|cmd\.exe|powershell|bash\s+-c|eval\s*\(|rm\s+-rf)\b/i;

export class BackgroundTaskRegistry {
  private tasks = new Map<string, BackgroundTaskDefinition>();

  register(input: RegisterBackgroundTaskInput): { ok: boolean; task?: BackgroundTaskDefinition; error?: string } {
    if (!ALLOWED_BACKGROUND_TASK_KINDS.includes(input.kind as BackgroundTaskKind)) {
      return { ok: false, error: `Default-deny: unknown or unsupported background task kind "${input.kind}".` };
    }
    if (input.commandText && FORBIDDEN_SCRIPT_RE.test(input.commandText)) {
      return { ok: false, error: 'Arbitrary scripts and unrestricted shell commands are strictly rejected.' };
    }
    if (!input.authorizedScope || input.authorizedScope.length === 0) {
      return { ok: false, error: 'Background task must declare an explicit non-empty authorizedScope.' };
    }
    for (const scope of input.authorizedScope) {
      const unsafe = hasUnsafePathInput(scope);
      if (unsafe.unsafe) {
        return { ok: false, error: `Unsafe scope rejected: ${unsafe.reason}` };
      }
      if (scope.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(scope)) {
        const check = validateAuthorizedPath({ targetPath: scope, authorizedRoots: [scope] });
        if (!check.allowed) return { ok: false, error: check.reason };
      }
    }

    const auth = runtimePermissionManager.authorize({
      callerPrincipalId: input.ownerPrincipalId,
      operation: 'companion.task.register',
      resource: input.taskId ?? input.name,
      approvalId: input.approvalId,
    });
    if (!auth.ok) {
      return { ok: false, error: auth.reason };
    }

    const now = Date.now();
    const taskId = input.taskId ?? `btask_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const task: BackgroundTaskDefinition = {
      taskId,
      name: input.name.trim(),
      kind: input.kind as BackgroundTaskKind,
      ownerPrincipalId: input.ownerPrincipalId,
      workflowRef: input.workflowRef,
      skillVersionRef: input.skillVersionRef,
      authorizedScope: [...input.authorizedScope],
      requiredPermissions: [...input.requiredPermissions],
      maxDurationMs: Math.max(100, Math.min(input.maxDurationMs ?? 15_000, DEFAULT_RUNTIME_LIMITS.maxTaskDurationMs)),
      maxOutputBytes: Math.max(1024, Math.min(input.maxOutputBytes ?? 64 * 1024, DEFAULT_RUNTIME_LIMITS.maxOutputBytes)),
      retryLimit: Math.max(0, Math.min(input.retryLimit ?? 1, DEFAULT_RUNTIME_LIMITS.maxRetries)),
      checkpointEnabled: input.checkpointEnabled ?? true,
      hasExternalSideEffects: Boolean(input.hasExternalSideEffects),
      expiresAt: input.expiresAt ?? now + 7 * 24 * 60 * 60 * 1000,
      enabled: true,
      cancelled: false,
      createdAt: now,
    };

    this.tasks.set(taskId, task);
    runtimeAuditManager.record({
      actor: input.ownerPrincipalId,
      action: 'companion.task.register',
      resource: taskId,
      outcome: 'allowed',
      detail: `Registered ${task.kind} (${task.workflowRef} / ${task.skillVersionRef}).`,
    });
    return { ok: true, task: { ...task, authorizedScope: [...task.authorizedScope], requiredPermissions: [...task.requiredPermissions] } };
  }

  get(taskId: string): BackgroundTaskDefinition | undefined {
    const t = this.tasks.get(taskId);
    return t ? { ...t, authorizedScope: [...t.authorizedScope], requiredPermissions: [...t.requiredPermissions] } : undefined;
  }

  cancel(taskId: string, actor = 'system'): boolean {
    const t = this.tasks.get(taskId);
    if (!t) return false;
    t.cancelled = true;
    t.enabled = false;
    runtimeAuditManager.record({
      actor,
      action: 'companion.task.cancel',
      resource: taskId,
      outcome: 'allowed',
      detail: `Task "${t.name}" cancelled.`,
    });
    return true;
  }

  setScheduleId(taskId: string, scheduleId: string): void {
    const t = this.tasks.get(taskId);
    if (t) t.scheduleId = scheduleId;
  }

  list(): BackgroundTaskDefinition[] {
    return Array.from(this.tasks.values()).map((t) => ({
      ...t,
      authorizedScope: [...t.authorizedScope],
      requiredPermissions: [...t.requiredPermissions],
    }));
  }

  clear(): void {
    this.tasks.clear();
  }
}

export const backgroundTaskRegistry = new BackgroundTaskRegistry();
