import type {
  AgentConfig,
  AuditLogEntry,
  CapabilityId,
  PermissionScope,
} from './types';

export const CAPABILITY_PERMISSION_MAP: Record<CapabilityId, PermissionScope> = {
  knowledge_search: 'read_memory',
  document_summary: 'read_files',
  relation_extraction: 'read_memory',
  image_analysis: 'analyze_images',
  pattern_detection: 'analyze_images',
  task_planning: 'coordinate_agents',
  dependency_analysis: 'coordinate_agents',
  approach_evaluation: 'coordinate_agents',
  code_analysis: 'analyze_code',
  template_generation: 'analyze_code',
  structure_check: 'analyze_code',
  memory_store: 'write_memory',
  memory_retrieve: 'read_memory',
  provenance_audit: 'read_memory',
  workflow_execute: 'run_workflows',
  sequence_control: 'run_workflows',
  health_check: 'system_monitor',
  permission_validate: 'security_audit',
  audit_record: 'security_audit',
  task_dispatch: 'coordinate_agents',
  result_synthesis: 'coordinate_agents',
  daily_planning: 'write_memory',
  env_diagnostics: 'system_monitor',
  infra_orchestration: 'run_workflows',
  logic_evaluation: 'compute_data',
  ops_monitoring: 'system_monitor',
  notification_manage: 'manage_notifications',
  math_computation: 'compute_data',
  statistical_analysis: 'compute_data',
  project_admin: 'coordinate_agents',
  performance_monitor: 'system_monitor',
  graph_management: 'read_memory',
  batch_computation: 'compute_data',
  scenario_simulation: 'compute_data',
  event_monitoring: 'system_monitor',
  media_management: 'read_files',
  emergency_recovery: 'emergency_control',
};

const DANGEROUS_PATTERNS = [
  /<\s*script\b/i,
  /javascript\s*:/i,
  /on\w+\s*=\s*['"]/i,
  /\b(rm\s+-rf|del\s+\/f|format\s+c:|shutdown\s+-h|drop\s+table)\b/i,
];

const MAX_INPUT_LENGTH = 16000;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB default for chat command attachments
export const MODALITY_MAX_BYTES = {
  document: 20 * 1024 * 1024, // 20 MB
  data: 15 * 1024 * 1024, // 15 MB
  image: 15 * 1024 * 1024, // 15 MB
  audio: 30 * 1024 * 1024, // 30 MB
  video: 60 * 1024 * 1024, // 60 MB
} as const;

export interface ValidationOutcome {
  allowed: boolean;
  reason: string;
  severity: AuditLogEntry['severity'];
}

export class SecurityGuard {
  private auditLogs: AuditLogEntry[] = [];
  private emergencyStopped = false;
  private listeners = new Set<(stopped: boolean) => void>();
  private auditListeners = new Set<(entry: AuditLogEntry) => void>();

  sanitizeInput(raw: string): string {
    if (typeof raw !== 'string') return '';
    return raw
      .slice(0, MAX_INPUT_LENGTH)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
  }

  detectSuspiciousInput(raw: string): { flagged: boolean; reason?: string } {
    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(raw)) {
        return {
          flagged: true,
          reason: `Matched safety pattern (${pattern.source}). External shell/script execution is disabled in Aetheris.`,
        };
      }
    }
    return { flagged: false };
  }

  validateFile(
    name: string,
    sizeBytes: number,
    mimeType: string,
    options?: { allowMultimodal?: boolean; maxBytesOverride?: number }
  ): ValidationOutcome {
    const lowerName = name.toLowerCase();
    const blockedExts = [
      '.exe', '.dll', '.bat', '.sh', '.cmd', '.msi', '.app',
      '.vbs', '.ps1', '.scr', '.com', '.jar', '.docm', '.xlsm', '.pptm',
    ];
    if (blockedExts.some((ext) => lowerName.endsWith(ext))) {
      return {
        allowed: false,
        reason: `Executable or macro-enabled file "${name}" is blocked for local safety.`,
        severity: 'blocked',
      };
    }
    if (sizeBytes < 0 || !Number.isFinite(sizeBytes)) {
      return {
        allowed: false,
        reason: `Invalid file size reported for "${name}".`,
        severity: 'blocked',
      };
    }
    if (mimeType.includes('svg+xml') || lowerName.endsWith('.svg')) {
      return {
        allowed: false,
        reason: `SVG file "${name}" is blocked because embedded scripts are disallowed.`,
        severity: 'blocked',
      };
    }

    const allowedText =
      mimeType.startsWith('text/') ||
      mimeType === 'application/json' ||
      /\.(md|markdown|txt|json|csv|tsv|ts|tsx|js|jsx|py|html|css|yml|yaml|sql|xml|log)$/i.test(lowerName);
    const allowedDoc =
      mimeType === 'application/pdf' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      /\.(pdf|docx|xlsx)$/i.test(lowerName);
    const allowedImage = mimeType.startsWith('image/') && !mimeType.includes('svg+xml');
    const allowedAudio =
      mimeType.startsWith('audio/') || /\.(wav|mp3|ogg|oga|m4a|flac|aac|weba)$/i.test(lowerName);
    const allowedVideo =
      mimeType.startsWith('video/') || /\.(mp4|webm|ogv|mov)$/i.test(lowerName);

    const maxBytes = options?.maxBytesOverride ?? (
      options?.allowMultimodal
        ? allowedVideo
          ? MODALITY_MAX_BYTES.video
          : allowedAudio
            ? MODALITY_MAX_BYTES.audio
            : allowedDoc
              ? MODALITY_MAX_BYTES.document
              : allowedImage
                ? MODALITY_MAX_BYTES.image
                : MODALITY_MAX_BYTES.data
        : MAX_FILE_BYTES
    );

    if (sizeBytes > maxBytes) {
      return {
        allowed: false,
        reason: `File "${name}" (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB) exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB local safety limit.`,
        severity: 'blocked',
      };
    }

    const isAllowed = options?.allowMultimodal
      ? allowedText || allowedDoc || allowedImage || allowedAudio || allowedVideo
      : allowedText || allowedImage;

    if (!isAllowed) {
      return {
        allowed: false,
        reason: `Unsupported file type (${mimeType || 'unknown'}) for "${name}".`,
        severity: 'warning',
      };
    }
    return { allowed: true, reason: 'File passed local safety validation.', severity: 'info' };
  }

  validateAgentExecution(
    agent: AgentConfig,
    capability: CapabilityId,
    missionId?: string
  ): ValidationOutcome {
    // Even HULK cannot override security restrictions or bypass emergency stop during normal execution
    if (this.emergencyStopped && capability !== 'emergency_recovery') {
      const outcome: ValidationOutcome = {
        allowed: false,
        reason: 'Global emergency stop is active. All new operations are suspended.',
        severity: 'critical',
      };
      this.recordAudit('ultron', `exec:${agent.id}:${capability}`, 'stopped', outcome.reason, 'critical', missionId);
      return outcome;
    }

    if (!agent.enabled || agent.status === 'OFFLINE') {
      const outcome: ValidationOutcome = {
        allowed: false,
        reason: `Agent ${agent.name} is currently offline/disabled.`,
        severity: 'warning',
      };
      this.recordAudit('ultron', `exec:${agent.id}:${capability}`, 'denied', outcome.reason, 'warning', missionId);
      return outcome;
    }

    if (agent.status === 'PAUSED') {
      const outcome: ValidationOutcome = {
        allowed: false,
        reason: `Agent ${agent.name} is currently paused.`,
        severity: 'warning',
      };
      this.recordAudit('ultron', `exec:${agent.id}:${capability}`, 'denied', outcome.reason, 'warning', missionId);
      return outcome;
    }

    if (!agent.capabilities.includes(capability)) {
      const outcome: ValidationOutcome = {
        allowed: false,
        reason: `Agent ${agent.name} does not declare capability "${capability}".`,
        severity: 'blocked',
      };
      this.recordAudit('ultron', `capability:${agent.id}:${capability}`, 'denied', outcome.reason, 'blocked', missionId);
      return outcome;
    }

    const requiredPermission = CAPABILITY_PERMISSION_MAP[capability];
    if (!agent.permissions.includes(requiredPermission)) {
      const outcome: ValidationOutcome = {
        allowed: false,
        reason: `Agent ${agent.name} lacks required permission "${requiredPermission}" for "${capability}".`,
        severity: 'blocked',
      };
      this.recordAudit('ultron', `perm:${agent.id}:${requiredPermission}`, 'denied', outcome.reason, 'blocked', missionId);
      return outcome;
    }

    this.recordAudit(
      'ultron',
      `validate:${agent.id}:${capability}`,
      'allowed',
      `Verified ${agent.name} holds "${requiredPermission}" and "${capability}".`,
      'info',
      missionId
    );
    return {
      allowed: true,
      reason: `Validated permission "${requiredPermission}" for ${agent.name}.`,
      severity: 'info',
    };
  }

  validateCommunication(from: AgentConfig, toAgentId: string): ValidationOutcome {
    const allowedTargets: readonly string[] = from.canCommunicateWith;
    if (allowedTargets.includes('*') || allowedTargets.includes(toAgentId)) {
      return {
        allowed: true,
        reason: `${from.name} is permitted to message ${toAgentId}.`,
        severity: 'info',
      };
    }
    return {
      allowed: false,
      reason: `${from.name} is restricted from messaging ${toAgentId}.`,
      severity: 'blocked',
    };
  }

  recordAudit(
    actor: string,
    action: string,
    outcome: AuditLogEntry['outcome'],
    detail: string,
    severity: AuditLogEntry['severity'] = 'info',
    missionId?: string
  ): AuditLogEntry {
    const entry: AuditLogEntry = {
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      severity,
      actor,
      action,
      outcome,
      detail,
      missionId,
    };
    this.auditLogs.push(entry);
    if (this.auditLogs.length > 500) {
      this.auditLogs.splice(0, this.auditLogs.length - 500);
    }
    for (const listener of this.auditListeners) {
      try {
        listener(entry);
      } catch {
        // Ignore observer errors
      }
    }
    return entry;
  }

  getAuditLogs(limit = 200): AuditLogEntry[] {
    return this.auditLogs.slice(-limit).reverse();
  }

  setEmergencyStop(stopped: boolean, reason?: string): void {
    this.emergencyStopped = stopped;
    this.recordAudit(
      stopped ? 'hulk' : 'user',
      stopped ? 'emergency_stop_engaged' : 'emergency_stop_released',
      stopped ? 'stopped' : 'allowed',
      reason ??
        (stopped
          ? 'Global emergency stop engaged.'
          : 'System cleared to resume normal operations.'),
      stopped ? 'critical' : 'info'
    );
    for (const listener of this.listeners) {
      listener(stopped);
    }
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  onEmergencyStopChange(listener: (stopped: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onAuditLog(listener: (entry: AuditLogEntry) => void): () => void {
    this.auditListeners.add(listener);
    return () => this.auditListeners.delete(listener);
  }

  hydrateAuditLogs(logs: AuditLogEntry[]): void {
    this.auditLogs = [...logs].slice(-500);
  }

  /**
   * Local virtual path confinement & overwrite protection.
   * Rejects directory traversal (".."), absolute OS paths, null bytes, and executable suffixes.
   */
  validateVirtualPath(
    rawPath: string,
    options?: { existingPaths?: string[]; allowOverwrite?: boolean }
  ): ValidationOutcome {
    const p = String(rawPath ?? '').trim();
    if (!p) {
      return { allowed: false, reason: 'Path must not be empty.', severity: 'blocked' };
    }
    if (p.includes('\0')) {
      return { allowed: false, reason: 'Null byte detected in path.', severity: 'blocked' };
    }
    if (p.startsWith('/') || p.startsWith('\\') || /^[a-zA-Z]:[\\/]/.test(p)) {
      return {
        allowed: false,
        reason: `Absolute path "${p}" is forbidden outside the confined workspace.`,
        severity: 'blocked',
      };
    }
    const normalized = p.replace(/\\/g, '/');
    if (normalized.split('/').some((seg) => seg === '..')) {
      return {
        allowed: false,
        reason: `Directory traversal detected in "${p}".`,
        severity: 'blocked',
      };
    }
    const blockedExts = ['.exe', '.dll', '.bat', '.sh', '.cmd', '.msi', '.app'];
    if (blockedExts.some((ext) => normalized.toLowerCase().endsWith(ext))) {
      return {
        allowed: false,
        reason: `Restricted executable extension in "${p}".`,
        severity: 'blocked',
      };
    }
    if (
      options?.existingPaths?.includes(normalized) &&
      !options.allowOverwrite
    ) {
      return {
        allowed: false,
        reason: `Overwrite protection blocked replacing existing "${normalized}" without explicit approval.`,
        severity: 'warning',
      };
    }
    return { allowed: true, reason: `Path "${normalized}" passed confinement check.`, severity: 'info' };
  }

  /**
   * Deterministic postcondition validator for every executed step result.
   */
  validateStepResult(
    stepTitle: string,
    result: { summary?: unknown; content?: unknown; data?: unknown } | null | undefined
  ): { valid: boolean; notes: string[] } {
    const notes: string[] = [];
    if (!result || typeof result !== 'object') {
      return { valid: false, notes: [`Step "${stepTitle}" returned an empty/invalid result object.`] };
    }
    if (typeof result.summary !== 'string' || result.summary.trim().length < 3) {
      notes.push('Summary is empty or shorter than 3 characters.');
    }
    if (result.data !== undefined && (typeof result.data !== 'object' || result.data === null)) {
      notes.push('Structured data payload must be a non-null object.');
    }
    if (notes.length === 0) {
      return { valid: true, notes: ['Postconditions verified: summary and structured output valid.'] };
    }
    return { valid: false, notes };
  }
}

export const securityGuard = new SecurityGuard();
