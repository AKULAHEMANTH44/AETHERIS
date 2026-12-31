import { securityEventEngine } from './securityEventEngine';

export interface RegisteredProcessProfile {
  serviceId: string;
  executablePath: string;
  approvedArgs: string[];
  workingDirectory: string;
  maxRestarts: number;
}

export interface ObservedProcessState {
  serviceId: string;
  pid: number;
  executablePath: string;
  args: string[];
  workingDirectory: string;
  restartCount: number;
  status: string;
}

export interface ProcessSecurityCheckResult {
  serviceId: string;
  matchesProfile: boolean;
  anomalies: string[];
  severity: 'INFO' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

/**
 * Process & Runtime Security Monitor (Phase 32).
 * Integrates with Phase 28 managed process profiles. Never terminates unrelated
 * host processes and flags any deviation from registered execution profiles.
 */
export class ProcessSecurityMonitor {
  private profiles = new Map<string, RegisteredProcessProfile>();

  registerProfile(profile: RegisteredProcessProfile): void {
    this.profiles.set(profile.serviceId, { ...profile, approvedArgs: [...profile.approvedArgs] });
  }

  inspectProcess(observed: ObservedProcessState): ProcessSecurityCheckResult {
    const profile = this.profiles.get(observed.serviceId);
    if (!profile) {
      securityEventEngine.record({
        component: 'process_monitor',
        category: 'unregistered_process',
        severity: 'HIGH',
        description: `Observed process for "${observed.serviceId}" has no registered execution profile.`,
        evidence: `pid=${observed.pid}, exe=${observed.executablePath}`,
        relatedOperation: 'process.inspect',
        policyResult: 'warning',
      });
      return {
        serviceId: observed.serviceId,
        matchesProfile: false,
        anomalies: ['No registered execution profile found for this serviceId.'],
        severity: 'HIGH',
      };
    }

    const anomalies: string[] = [];
    if (observed.executablePath !== profile.executablePath) {
      anomalies.push(`Executable mismatch: expected "${profile.executablePath}", saw "${observed.executablePath}".`);
    }
    if (observed.workingDirectory !== profile.workingDirectory) {
      anomalies.push(`Working directory mismatch: expected "${profile.workingDirectory}", saw "${observed.workingDirectory}".`);
    }
    const unexpectedArg = observed.args.find((a) => !profile.approvedArgs.includes(a));
    if (unexpectedArg !== undefined) {
      anomalies.push(`Unapproved command argument detected: "${unexpectedArg}".`);
    }
    if (observed.restartCount > profile.maxRestarts) {
      anomalies.push(`Restart count (${observed.restartCount}) exceeds policy limit (${profile.maxRestarts}).`);
    }

    const severity: ProcessSecurityCheckResult['severity'] =
      anomalies.some((a) => a.startsWith('Executable mismatch'))
        ? 'CRITICAL'
        : anomalies.length > 0
          ? 'HIGH'
          : 'INFO';

    if (anomalies.length > 0) {
      securityEventEngine.record({
        component: 'process_monitor',
        category: 'process_profile_deviation',
        severity,
        description: `Process "${observed.serviceId}" deviated from registered execution profile.`,
        evidence: anomalies.join(' | '),
        relatedOperation: 'process.inspect',
        policyResult: severity === 'CRITICAL' ? 'deny' : 'warning',
      });
    }

    return {
      serviceId: observed.serviceId,
      matchesProfile: anomalies.length === 0,
      anomalies,
      severity,
    };
  }

  listProfiles(): RegisteredProcessProfile[] {
    return Array.from(this.profiles.values()).map((p) => ({ ...p }));
  }

  clear(): void {
    this.profiles.clear();
  }
}

export const processSecurityMonitor = new ProcessSecurityMonitor();
