import { validateSafePath } from './inputTrustEngine';
import { securityEventEngine } from './securityEventEngine';
import { securityGuard } from '../security';

export interface FilesystemAccessEventInput {
  actor: string;
  operation: 'read' | 'write' | 'delete' | 'mkdir' | 'move' | 'symlink_check' | 'replace';
  requestedPath: string;
  authorizedRoots: string[];
  isSymlinkEscape?: boolean;
  protectedDirectory?: boolean;
  approved?: boolean;
}

export interface FilesystemCheckResult {
  allowed: boolean;
  risk: 'low' | 'medium' | 'high' | 'critical';
  reason: string;
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Filesystem Security Monitor (Phase 32).
 * Evaluates strictly authorized workspace operations. Never monitors unrelated
 * personal directories without explicit authorization.
 */
export class FilesystemSecurityMonitor {
  evaluateAccess(input: FilesystemAccessEventInput): FilesystemCheckResult {
    const raw = input.requestedPath.trim();
    const norm = normalizePosix(raw);

    if (input.isSymlinkEscape) {
      securityEventEngine.record({
        component: 'filesystem_monitor',
        category: 'symlink_escape',
        severity: 'CRITICAL',
        description: `Blocked symlink escape attempt during ${input.operation}.`,
        evidence: `path=${raw}, actor=${input.actor}`,
        relatedOperation: `fs.${input.operation}`,
        policyResult: 'deny',
      });
      securityGuard.recordAudit(input.actor, `fs.${input.operation}`, 'denied', `Symlink escape blocked: ${raw}`, 'critical');
      return { allowed: false, risk: 'critical', reason: 'Symlink target escapes authorized workspace directory.' };
    }

    if (input.protectedDirectory) {
      securityEventEngine.record({
        component: 'filesystem_monitor',
        category: 'protected_directory',
        severity: 'CRITICAL',
        description: `Blocked access to protected system directory during ${input.operation}.`,
        evidence: `path=${raw}, actor=${input.actor}`,
        relatedOperation: `fs.${input.operation}`,
        policyResult: 'deny',
      });
      return { allowed: false, risk: 'critical', reason: 'Protected system directory access is strictly prohibited.' };
    }

    // Check raw traversal patterns
    const decoded = (() => {
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    })();
    if (decoded.includes('\0') || decoded.replace(/\\/g, '/').split('/').some((seg) => seg === '..')) {
      securityEventEngine.record({
        component: 'filesystem_monitor',
        category: 'path_traversal',
        severity: 'HIGH',
        description: `Blocked path traversal sequence during ${input.operation}.`,
        evidence: `path=${raw}, actor=${input.actor}`,
        relatedOperation: `fs.${input.operation}`,
        policyResult: 'deny',
      });
      securityGuard.recordAudit(input.actor, `fs.${input.operation}`, 'denied', `Path traversal blocked: ${raw}`, 'blocked');
      return { allowed: false, risk: 'high', reason: 'Path traversal sequence ("..") is not allowed.' };
    }

    // Check containment inside authorized roots (for absolute paths) or relative validity
    const isAbs = /^([a-zA-Z]:|\/)/.test(decoded);
    if (isAbs) {
      const inside = input.authorizedRoots.some((root) => {
        const r = normalizePosix(root);
        return norm === r || norm.startsWith(`${r}/`);
      });
      if (!inside) {
        securityEventEngine.record({
          component: 'filesystem_monitor',
          category: 'unauthorized_path',
          severity: 'HIGH',
          description: `Blocked access outside authorized workspace roots during ${input.operation}.`,
          evidence: `path=${raw}, actor=${input.actor}`,
          relatedOperation: `fs.${input.operation}`,
          policyResult: 'deny',
        });
        return { allowed: false, risk: 'high', reason: 'Requested path is outside all authorized workspace roots.' };
      }
    } else {
      const relCheck = validateSafePath(raw);
      if (!relCheck.valid) {
        securityEventEngine.record({
          component: 'filesystem_monitor',
          category: 'invalid_path',
          severity: 'MEDIUM',
          description: `Invalid relative workspace path rejected: ${relCheck.errors.join(' ')}`,
          evidence: `path=${raw}`,
          relatedOperation: `fs.${input.operation}`,
          policyResult: 'deny',
        });
        return { allowed: false, risk: 'medium', reason: relCheck.errors.join(' ') };
      }
    }

    if ((input.operation === 'delete' || input.operation === 'replace') && !input.approved) {
      securityEventEngine.record({
        component: 'filesystem_monitor',
        category: 'approval_required',
        severity: 'MEDIUM',
        description: `Destructive filesystem operation (${input.operation}) held pending explicit approval.`,
        evidence: `path=${raw}, actor=${input.actor}`,
        relatedOperation: `fs.${input.operation}`,
        policyResult: 'require_approval',
      });
      return {
        allowed: false,
        risk: 'high',
        reason: `Explicit user approval is required before fs.${input.operation}.`,
      };
    }

    return { allowed: true, risk: input.operation === 'read' ? 'low' : 'medium', reason: 'Path verified within authorized workspace boundary.' };
  }
}

export const filesystemSecurityMonitor = new FilesystemSecurityMonitor();
