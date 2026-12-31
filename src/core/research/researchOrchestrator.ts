import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { browserSecurity } from '../browser/browserSecurity';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { parseResearchRequest } from './researchIntentParser';
import { buildResearchPlan } from './researchPlanner';
import { collectResearchSources } from './researchCollector';
import { parseAdaptedSourceToDocument } from './researchDocumentParser';
import { extractClaimsFromDocument } from './researchClaimExtractor';
import { crossCheckClaims } from './researchCrossChecker';
import { researchEvidenceEngine } from './researchEvidenceEngine';
import { researchCitationManager } from './researchCitationManager';
import { buildResearchReport } from './researchReportBuilder';
import { researchSourceRegistry } from './researchSourceRegistry';
import type {
  EvidenceVerificationLabel,
  ResearchOutputFormat,
  ResearchSessionResult,
  ResearchSourceInput,
  ResearchSourceType,
  ResearchTimelineEntry,
} from './researchSpecification';

/**
 * Universal Knowledge, Research & Evidence Intelligence Orchestrator (Phase 35).
 * Coordinates deterministic parsing, multi-source retrieval, claim extraction,
 * normalized cross-verification, explainable evidence factors, citation integrity,
 * Phase 19 knowledge integration, and structured reporting across all 21 agents.
 */
export class ResearchOrchestrator {
  private history: ResearchSessionResult[] = [];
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
        // isolate UI subscriber errors
      }
    }
  }

  async conductResearch(params: {
    rawRequest: string;
    sources?: ResearchSourceInput[];
    callerPrincipalId: string;
    explicitSources?: ResearchSourceType[];
    outputFormat?: ResearchOutputFormat;
    allowRemoteFetch?: boolean;
    userApprovedRetention?: boolean;
  }): Promise<ResearchSessionResult> {
    identityOrchestrator.ensureInitialized();
    const sessionId = `rses_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const timeline: ResearchTimelineEntry[] = [];

    // 1. Parse Specification
    const specification = parseResearchRequest(params.rawRequest, {
      explicitSources: params.explicitSources,
      outputFormat: params.outputFormat,
    });
    timeline.push({
      timestamp: Date.now(),
      stage: 'parse',
      agentId: 'athena',
      detail: specification.needsClarification
        ? `Clarification needed: ${specification.missingInformation.join(' ')}`
        : `Parsed ${specification.category} objective (${specification.timeSensitivity}).`,
      outcome: specification.needsClarification ? 'warning' : 'ok',
    });

    // 2. Plan 21-Agent Coordination
    const plan = buildResearchPlan(specification);

    if (securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped()) {
      for (const s of plan.steps) s.status = 'blocked';
      const report = buildResearchReport({
        spec: specification,
        sources: [],
        claims: [],
        evidence: [],
        comparisons: [],
        assessments: [],
        citations: [],
      });
      const halted: ResearchSessionResult = {
        sessionId,
        specification,
        plan,
        sources: [],
        claims: [],
        evidence: [],
        comparisons: [],
        confidenceAssessments: [],
        citations: [],
        report,
        timeline: [
          ...timeline,
          {
            timestamp: Date.now(),
            stage: 'emergency_stop',
            agentId: 'hulk',
            detail: 'HULK emergency stop active — halted research execution immediately.',
            outcome: 'blocked',
          },
        ],
        overallStatus: 'INSUFFICIENT_EVIDENCE',
        haltedByEmergencyStop: true,
        honestNotice: 'Research halted by HULK emergency stop.',
      };
      this.history.unshift(halted);
      this.notify();
      return halted;
    }

    plan.steps[0].status = 'completed';

    // Default sources include Knowledge Index when caller doesn't specify explicit inputs
    const sourceInputs: ResearchSourceInput[] =
      params.sources && params.sources.length > 0
        ? params.sources
        : [
            {
              sourceType: 'knowledge_index',
              originKind: 'previously_indexed',
              title: 'Cross-Modal Knowledge Index',
              urlOrPath: 'knowledge://cross-modal-index',
            },
          ];

    // Time-sensitive safety notice if only previously_indexed sources are present
    const timeSensitiveStaleWarning =
      specification.timeSensitivity === 'current_realtime' &&
      !sourceInputs.some((s) => s.originKind === 'online_retrieved' || s.sourceType === 'public_docs_web' || s.sourceType === 'browser_web');

    if (timeSensitiveStaleWarning) {
      timeline.push({
        timestamp: Date.now(),
        stage: 'freshness',
        agentId: 'spectre',
        detail: 'Time-sensitive query uses previously indexed/local sources only; current online retrieval not supplied.',
        outcome: 'warning',
      });
    }

    // 3. Collect from Authorized Sources
    const collection = await collectResearchSources({
      spec: specification,
      sources: sourceInputs,
      callerPrincipalId: params.callerPrincipalId,
      allowRemoteFetch: params.allowRemoteFetch,
      approvalConfirmed: true,
    });
    timeline.push(...collection.timeline);

    if (collection.haltedByEmergencyStop) {
      for (const s of plan.steps) if (s.status === 'pending') s.status = 'blocked';
    } else {
      for (const s of plan.steps.slice(1, 5)) s.status = 'completed';
    }

    // 4. Parse & Extract Claims
    const sources = collection.results.map((r) => r.record);
    const docs = collection.results.map((r) => parseAdaptedSourceToDocument(r));
    const claims = docs.flatMap((d) => extractClaimsFromDocument(d));
    plan.steps[5].status = 'completed';
    timeline.push({
      timestamp: Date.now(),
      stage: 'extract',
      agentId: 'hercules',
      detail: `Parsed ${docs.length} source(s) and extracted ${claims.length} verifiable claim(s).`,
      outcome: 'ok',
    });

    // 5. Cross-Check Claims & Detect Contradictions
    const comparisons = crossCheckClaims({ claims, sources });
    plan.steps[6].status = 'completed';

    // 6. Evidence Provenance & Factor Assessment
    const { evidence, assessments } = researchEvidenceEngine.buildEvidenceAndAssess({
      claims,
      sources,
      comparisons,
    });
    plan.steps[7].status = 'completed';

    // 7. Citations & Integrity Checks
    const citations = researchCitationManager.buildCitations({ evidence, sources });

    // 8. Integrate Incrementally into Phase 19 Knowledge Index & Graph
    if (!collection.haltedByEmergencyStop && params.userApprovedRetention !== false) {
      const kgSync = await researchEvidenceEngine.integrateWithKnowledgeSystems({
        sessionId,
        objective: specification.objective,
        sources,
        evidence,
        comparisons,
        userApprovedRetention: params.userApprovedRetention,
      });
      timeline.push({
        timestamp: Date.now(),
        stage: 'index',
        agentId: 'atlas',
        detail: `Synced ${kgSync.indexedRecordIds.length} record(s) to Phase 19 Index and added ${kgSync.graphEdgesAdded} graph edge(s).`,
        outcome: 'ok',
      });
    }
    plan.steps[8].status = 'completed';

    // 9. Build Final Report
    const report = buildResearchReport({
      spec: specification,
      sources,
      claims,
      evidence,
      comparisons,
      assessments,
      citations,
    });
    plan.steps[9].status = 'completed';

    let overallStatus: EvidenceVerificationLabel = 'INSUFFICIENT_EVIDENCE';
    if (evidence.length === 0 || sources.every((s) => !s.available)) {
      overallStatus = 'INSUFFICIENT_EVIDENCE';
    } else if (report.conflictingInformation.length > 0) {
      overallStatus = 'CONFLICTING';
    } else if (sources.some((s) => s.available && s.isOutdated) || timeSensitiveStaleWarning) {
      overallStatus = 'OUTDATED';
    } else if (evidence.some((e) => e.verificationStatus === 'VERIFIED')) {
      overallStatus = 'VERIFIED';
    } else if (evidence.some((e) => e.verificationStatus === 'CORROBORATED')) {
      overallStatus = 'CORROBORATED';
    } else if (evidence.some((e) => e.verificationStatus === 'PARTIALLY_SUPPORTED')) {
      overallStatus = 'PARTIALLY_SUPPORTED';
    } else {
      overallStatus = 'UNVERIFIED';
    }

    const sessionResult: ResearchSessionResult = {
      sessionId,
      specification,
      plan,
      sources,
      claims,
      evidence,
      comparisons,
      confidenceAssessments: assessments,
      citations,
      report,
      timeline,
      overallStatus,
      haltedByEmergencyStop: collection.haltedByEmergencyStop,
      honestNotice:
        overallStatus === 'INSUFFICIENT_EVIDENCE'
          ? 'Insufficient verified evidence collected; missing facts are not fabricated.'
          : report.conflictingInformation.length > 0
            ? `${report.conflictingInformation.length} unresolved contradiction(s) detected and preserved explicitly.`
            : `Completed deterministic evidence research (${overallStatus}).`,
    };

    this.history.unshift(sessionResult);
    if (this.history.length > 40) this.history.pop();

    securityGuard.recordAudit(
      'jarvis',
      'research_session_complete',
      collection.haltedByEmergencyStop ? 'stopped' : 'allowed',
      `Research session ${sessionId} finished (${overallStatus}) with ${sources.length} source(s) and ${claims.length} claim(s).`,
      'info'
    );

    messageBus.emit({
      missionId: sessionId,
      fromAgentId: 'jarvis',
      toAgentId: 'friday',
      type: 'result_submit',
      summary: `Research session ${sessionId} completed with status ${overallStatus}.`,
    });

    this.notify();
    return sessionResult;
  }

  triggerEmergencyStop(reason = 'HULK emergency stop from Research Centre'): void {
    identityOrchestrator.triggerEmergencyRevocation(reason);
    browserSecurity.setEmergencyStop(true, 'hulk');
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped();
  }

  getHistory(): ResearchSessionResult[] {
    return [...this.history];
  }

  clear(): void {
    this.history = [];
    researchSourceRegistry.clear();
    researchEvidenceEngine.clear();
    this.notify();
  }
}

export const researchOrchestrator = new ResearchOrchestrator();
