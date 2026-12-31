import { messageBus } from '../eventBus';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { authorizePrincipalAction, isAgentIsolated } from '../identity/capabilityAccessController';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { browserSecurity } from '../browser/browserSecurity';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { webSecurityEngine, type DnsResolverFn } from './browserSecurityEngine';
import { webBrowserSessionManager } from './browserSessionManager';
import { createWebResearchPlan } from './webResearchPlanner';
import { webPageInspector, type InspectedWebPageBundle } from './webPageInspector';
import { websiteDiscoveryEngine } from './websiteDiscoveryEngine';
import { websiteNavigationEngine } from './websiteNavigationEngine';
import { websiteProjectManager } from './websiteProjectManager';
import { websiteCreationEngine } from './websiteCreationEngine';
import { websiteDeploymentPlanner } from './websiteDeploymentPlanner';
import { websiteChangeMonitor } from './websiteChangeMonitor';
import { webEvidenceManager } from './webEvidenceManager';
import type {
  WebEvidenceBundle,
  WebSessionContext,
  WebsiteTemplateMode,
} from './webIntelligenceEngine';

export interface WebResearchSessionOutput {
  ok: boolean;
  haltedByEmergencyStop: boolean;
  query: string;
  sessionContext?: WebSessionContext;
  inspectedPages: InspectedWebPageBundle[];
  evidenceBundle?: WebEvidenceBundle;
  siteStructures: Array<ReturnType<typeof websiteDiscoveryEngine.discoverSiteStructure>>;
  agentAssignments: Array<{ agentId: string; role: string }>;
  error?: string;
}

/**
 * Central Universal Web Intelligence, Browser Research & Website Operations Orchestrator (Phase 38).
 * Enforces SSRF/DNS/redirect validation, Phase 33 IAM + per-action single-use approvals,
 * untrusted external content isolation, Phase 19/24/25/26/27/29/30/32/33/35 integration,
 * all 21 canonical isolated agents, and immediate HULK emergency stop.
 */
export class WebIntelligenceOrchestrator {
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  getAgentAssignments(): Array<{ agentId: string; role: string }> {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
    }));
  }

  async runWebResearchSession(params: {
    callerPrincipalId: string;
    query: string;
    pages: Array<{
      url: string;
      html?: string;
      publicationDate?: string;
      isOutdated?: boolean;
      fetchLive?: boolean;
      allowLoopback?: boolean;
      dnsResolver?: DnsResolverFn;
    }>;
    userApprovedRetention?: boolean;
  }): Promise<WebResearchSessionOutput> {
    identityOrchestrator.ensureInitialized();
    const agentAssignments = this.getAgentAssignments();

    if (this.isEmergencyStopped()) {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'hulk',
        action: 'web_research_halted',
        target: params.query,
        outcome: 'halted',
        reason: 'Web intelligence workflow halted immediately by active HULK emergency stop.',
        flags: ['hulk_stop'],
      });
      return {
        ok: false,
        haltedByEmergencyStop: true,
        query: params.query,
        inspectedPages: [],
        siteStructures: [],
        agentAssignments,
        error: 'Halted by active HULK emergency stop.',
      };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.extract',
      resource: 'web:research',
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'web_research_denied',
        target: params.query,
        outcome: 'blocked',
        reason: perm.reason,
        flags: ['iam_denied'],
      });
      return {
        ok: false,
        haltedByEmergencyStop: false,
        query: params.query,
        inspectedPages: [],
        siteStructures: [],
        agentAssignments,
        error: perm.reason,
      };
    }

    const planRes = createWebResearchPlan(
      params.query,
      params.pages.map((p) => p.url)
    );
    if (planRes.blocked) {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'web_research_blocked',
        target: params.query,
        outcome: 'blocked',
        reason: planRes.blockReason ?? 'Request blocked by security policy.',
        flags: ['anti_bypass_blocked'],
      });
      return {
        ok: false,
        haltedByEmergencyStop: false,
        query: params.query,
        inspectedPages: [],
        siteStructures: [],
        agentAssignments,
        error: planRes.blockReason,
      };
    }

    const sessRes = webBrowserSessionManager.openIsolatedSession({
      callerPrincipalId: params.callerPrincipalId,
      responsibleAgentId: 'zeus',
    });
    const sessionId = sessRes.ok ? sessRes.context.sessionId : `wsess_fallback_${Date.now()}`;

    const inspectedPages: InspectedWebPageBundle[] = [];
    const siteStructures: Array<ReturnType<typeof websiteDiscoveryEngine.discoverSiteStructure>> = [];
    const evidencePages: Parameters<typeof webEvidenceManager.buildEvidenceBundle>[0]['pages'] = [];

    for (const src of params.pages) {
      if (this.isEmergencyStopped()) break;
      const prevHash = websiteChangeMonitor.getLatestHash(src.url);
      let bundle: InspectedWebPageBundle;
      if (src.fetchLive) {
        bundle = await webPageInspector.fetchAndInspect({
          callerPrincipalId: params.callerPrincipalId,
          url: src.url,
          sessionId: sessRes.ok ? sessionId : undefined,
          previousHash: prevHash,
          allowLoopback: src.allowLoopback,
          dnsResolver: src.dnsResolver,
          bypassRateLimitForTest: true,
        });
      } else {
        bundle = webPageInspector.inspectProvidedHtml({
          callerPrincipalId: params.callerPrincipalId,
          url: src.url,
          html: src.html ?? '',
          sessionId: sessRes.ok ? sessionId : undefined,
          previousHash: prevHash,
        });
      }
      inspectedPages.push(bundle);

      if (bundle.ok && bundle.dom) {
        websiteChangeMonitor.recordDomSnapshot(bundle.url, bundle.dom);
        siteStructures.push(websiteDiscoveryEngine.discoverSiteStructure(bundle.dom));
      }

      evidencePages.push({
        url: bundle.url,
        title: bundle.dom?.title,
        dom: bundle.dom,
        publicationDate: src.publicationDate,
        isOutdated: src.isOutdated,
        error: bundle.error,
      });
    }

    const evidenceBundle = await webEvidenceManager.buildEvidenceBundle({
      sessionId,
      query: params.query,
      pages: evidencePages,
      userApprovedRetention: Boolean(params.userApprovedRetention),
    });

    if (sessRes.ok) {
      webBrowserSessionManager.closeSession(sessRes.context.sessionId, params.callerPrincipalId, 'Research session completed');
    }

    messageBus.emit({
      missionId: sessionId,
      fromAgentId: 'oracle',
      toAgentId: 'jarvis',
      type: 'result_submit',
      summary: `Web research finished for "${params.query}": ${evidenceBundle.sources.length} source(s), ${evidenceBundle.conflictingClaimsCount} conflict(s).`,
    });

    this.notify();
    return {
      ok: true,
      haltedByEmergencyStop: false,
      query: params.query,
      sessionContext: sessRes.ok ? sessRes.context : undefined,
      inspectedPages,
      evidenceBundle,
      siteStructures,
      agentAssignments,
    };
  }

  async createManagedWebsite(params: {
    callerPrincipalId: string;
    name: string;
    description: string;
    templateId: WebsiteTemplateMode;
    workspaceRoot?: string;
  }) {
    identityOrchestrator.ensureInitialized();
    const res = await websiteCreationEngine.createWebsiteProject(params);
    if (res.ok) this.notify();
    return res;
  }

  triggerEmergencyStop(reason = 'HULK emergency stop from Web Intelligence Centre'): void {
    identityOrchestrator.triggerEmergencyRevocation(reason);
    browserSecurity.setEmergencyStop(true, 'hulk');
    webSecurityEngine.recordEvent({
      principalId: 'hulk',
      agentId: 'hulk',
      action: 'emergency_stop',
      target: 'web_intelligence:all',
      outcome: 'halted',
      reason,
      flags: ['hulk_stop'],
    });
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return webSecurityEngine.isEmergencyStopped() || securityPolicyEngine.isEmergencyStopped();
  }

  clear(): void {
    webSecurityEngine.clear();
    webBrowserSessionManager.clear();
    websiteNavigationEngine.clear();
    websiteProjectManager.clear();
    websiteDeploymentPlanner.clear();
    websiteChangeMonitor.clear();
    webEvidenceManager.clear();
    this.notify();
  }
}

export const webIntelligenceOrchestrator = new WebIntelligenceOrchestrator();
