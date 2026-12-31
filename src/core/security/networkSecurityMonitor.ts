import { securityEventEngine } from './securityEventEngine';

export interface MonitoredEndpointSnapshot {
  serviceId: string;
  name: string;
  host: string;
  port: number;
  externallyExposedAuthorized?: boolean;
  reachable?: boolean;
}

export interface NetworkFinding {
  serviceId: string;
  severity: 'INFO' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  issue: string;
  recommendation: string;
}

export interface NetworkSecurityReport {
  checkedAt: number;
  endpointsInspected: number;
  findings: NetworkFinding[];
  limitations: string[];
}

function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

/**
 * Local Network Security Monitor (Phase 32).
 * Inspects strictly Aetheris-controlled local services.
 * Never modifies firewall rules, scans unrelated networks, or sniffs traffic.
 */
export class NetworkSecurityMonitor {
  private previousBindings = new Map<string, string>();
  private lastReport: NetworkSecurityReport | null = null;

  inspectEndpoints(endpoints: MonitoredEndpointSnapshot[]): NetworkSecurityReport {
    const findings: NetworkFinding[] = [];

    for (const ep of endpoints) {
      const binding = `${ep.host}:${ep.port}`;
      const prev = this.previousBindings.get(ep.serviceId);
      if (prev && prev !== binding) {
        findings.push({
          serviceId: ep.serviceId,
          severity: 'MEDIUM',
          issue: `Endpoint "${ep.name}" changed binding from ${prev} to ${binding}.`,
          recommendation: 'Confirm the binding change was intentionally authorized.',
        });
        securityEventEngine.record({
          component: 'network_monitor',
          category: 'binding_changed',
          severity: 'MEDIUM',
          description: `Service "${ep.name}" changed binding (${prev} -> ${binding}).`,
          evidence: `serviceId=${ep.serviceId}`,
          relatedOperation: 'network.inspect',
          policyResult: 'warning',
        });
      }
      this.previousBindings.set(ep.serviceId, binding);

      if (!isLoopbackHost(ep.host)) {
        const severity = ep.externallyExposedAuthorized ? 'MEDIUM' : 'CRITICAL';
        findings.push({
          serviceId: ep.serviceId,
          severity,
          issue: ep.externallyExposedAuthorized
            ? `Service "${ep.name}" is bound to non-loopback host "${ep.host}" with recorded authorization.`
            : `Service "${ep.name}" is bound to non-loopback host "${ep.host}" without explicit external exposure authorization.`,
          recommendation: 'Bind local Aetheris services strictly to 127.0.0.1 unless explicitly required and authorized.',
        });
        securityEventEngine.record({
          component: 'network_monitor',
          category: 'non_loopback_binding',
          severity,
          description: `Non-loopback binding detected for "${ep.name}" on ${binding}.`,
          evidence: `authorized=${Boolean(ep.externallyExposedAuthorized)}`,
          relatedOperation: 'network.binding_check',
          policyResult: ep.externallyExposedAuthorized ? 'allow' : 'deny',
        });
      }

      if (ep.reachable === false) {
        findings.push({
          serviceId: ep.serviceId,
          severity: 'INFO',
          issue: `Managed local endpoint "${ep.name}" (${binding}) failed reachability check.`,
          recommendation: 'Verify the service process status via Runtime Centre.',
        });
      }
    }

    const report: NetworkSecurityReport = {
      checkedAt: Date.now(),
      endpointsInspected: endpoints.length,
      findings,
      limitations: [
        'Monitors Aetheris-registered local endpoints only; does not perform host-wide port scans.',
        'Does not modify OS firewall rules or inspect unrelated network traffic.',
      ],
    };
    this.lastReport = report;
    return report;
  }

  getLastReport(): NetworkSecurityReport | null {
    return this.lastReport;
  }

  reset(): void {
    this.previousBindings.clear();
    this.lastReport = null;
  }
}

export const networkSecurityMonitor = new NetworkSecurityMonitor();
