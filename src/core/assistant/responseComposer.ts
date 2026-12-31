import type { AgentMessage, Mission } from '../types';
import type { EvidenceAnswerReport } from '../knowledge/queryEngine';
import {
  type AssistantContextBundle,
  type AssistantPlanDraft,
  type AssistantResponse,
  type ParsedAssistantIntent,
  type TaggedFact,
} from './assistantTypes';
import { CAPABILITY_EXPLANATION_LINES } from './intentParser';

const BASE_LIMITATIONS_NOTE =
  'Aetheris uses strictly local deterministic parsing, retrieval, TF-IDF ranking, rule-based planning, and authorized 21-agent execution. No external LLMs, API keys, cloud inference, or background work when closed/suspended are used.';

/**
 * Composes honest, concise, evidence-grounded responses that strictly distinguish:
 * - user_provided
 * - retrieved_source
 * - deterministic_rule
 * - executed_capability
 * - unknown
 * Never fabricates citations, facts, or execution outcomes.
 */
export function composeAssistantResponse(params: {
  requestId: string;
  input: string;
  intent: ParsedAssistantIntent;
  context: AssistantContextBundle;
  evidenceReport?: EvidenceAnswerReport;
  plan?: AssistantPlanDraft;
  mission?: Mission;
  busMessages: AgentMessage[];
  calculationDetails?: AssistantResponse['calculationDetails'];
  summaryDistinction?: AssistantResponse['summaryDistinction'];
  statusOverride?: AssistantResponse['status'];
  headlineOverride?: string;
  summaryOverride?: string;
  error?: string;
  startedAt: number;
}): AssistantResponse {
  const {
    requestId,
    input,
    intent,
    context,
    evidenceReport,
    plan,
    mission,
    busMessages,
    calculationDetails,
    summaryDistinction,
    startedAt,
  } = params;

  const facts: TaggedFact[] = [];
  const missingInformation: string[] = [];

  if (evidenceReport?.missingInformation) {
    missingInformation.push(...evidenceReport.missingInformation);
  }

  let status: AssistantResponse['status'] = params.statusOverride ?? 'answered';
  let headline = params.headlineOverride ?? '';
  let summary = params.summaryOverride ?? '';

  // Explicit override (e.g. duplicate request guard, timeout, cancellation) takes precedence
  if (params.statusOverride && params.headlineOverride) {
    status = params.statusOverride;
    headline = params.headlineOverride;
    summary = params.summaryOverride ?? '';
  }
  // Case 1: Clarification needed
  else if (intent.isAmbiguous) {
    status = 'clarification';
    headline = 'Clarification Needed';
    summary = intent.clarificationPrompt ?? 'Please provide more detail about your request.';
    facts.push({
      text: `Detected ambiguity via deterministic rules: ${intent.matchedRules.join(', ')}.`,
      origin: 'deterministic_rule',
      confidence: intent.confidence,
    });
    missingInformation.push('Specific target topic, file, dataset, or desired action.');
  }
  // Case 2: External / unsupported action blocked cleanly
  else if (intent.requiresExternalService) {
    status = 'blocked';
    headline = 'Action Disabled by Local-First Policy';
    summary =
      'External network communication, cloud API calls, email sending, and destructive system actions are disabled in Aetheris. No fallback or retry was attempted.';
    facts.push({
      text: 'Blocked request matching external or destructive action policy.',
      origin: 'deterministic_rule',
      confidence: intent.confidence,
    });
    missingInformation.push('Supported local-only alternative (e.g., draft notes or inspect indexed files).');
  }
  // Case 3: Capability explanation
  else if (intent.type === 'explain_capabilities') {
    status = params.statusOverride ?? 'answered';
    headline = 'Aetheris Offline Capabilities & Limitations';
    summary = 'Summary of verified local capabilities and strict architectural boundaries.';
    for (const line of CAPABILITY_EXPLANATION_LINES) {
      facts.push({
        text: line,
        origin: 'deterministic_rule',
      });
    }
  }
  // Case 4: Executed mission result
  else if (mission && mission.finalReport && status === 'executed') {
    headline = mission.finalReport.headline || `Mission ${mission.status}`;
    summary = mission.finalReport.summary;
    facts.push({
      text: `Mission "${mission.title}" finished with status "${mission.status}" (${mission.dryRun ? 'dry-run simulation' : 'live execution'}).`,
      origin: 'executed_capability',
    });
    for (const sec of mission.finalReport.sections.slice(0, 5)) {
      facts.push({
        text: `${sec.agentName}: ${sec.content.slice(0, 220)}`,
        origin: 'executed_capability',
        sourceName: sec.agentName,
      });
    }
  }
  // Case 5: Evidence-backed response (search, summary, compare, conflict, recall)
  else if (evidenceReport) {
    if (!evidenceReport.sufficientEvidence && !calculationDetails) {
      status = params.statusOverride ?? 'answered';
      headline = 'Insufficient Local Evidence';
      summary = `The local Cross-Modal Knowledge Index does not contain enough verified information to answer "${intent.sanitizedInput.slice(0, 80)}". No facts were fabricated.`;
      facts.push({
        text: 'Local evidence threshold was not met.',
        origin: 'unknown',
      });
    } else {
      headline =
        intent.type === 'investigate_conflicts'
          ? evidenceReport.conflicts.length > 0
            ? `Found ${evidenceReport.conflicts.length} Source Conflict(s)`
            : 'No Conflicts Detected'
          : intent.type === 'summarize_document'
            ? 'Structural Document Summary'
            : intent.type === 'compare_sources'
              ? 'Cross-Source Comparison'
              : `Retrieved ${evidenceReport.citations.length} Verified Source(s)`;
      summary = evidenceReport.structuredAnswer;

      for (const c of evidenceReport.citations.slice(0, 6)) {
        facts.push({
          text: `[${c.citationNumber}] ${c.sourceName} (${c.location}): ${c.excerpt}`,
          origin: 'retrieved_source',
          sourceName: c.sourceName,
          citationNumber: c.citationNumber,
          confidence: c.score,
        });
      }
    }

    if (evidenceReport.conflicts.length > 0) {
      for (const cf of evidenceReport.conflicts.slice(0, 3)) {
        facts.push({
          text: `Conflict on "${cf.attributeKey}": ${cf.records.map((r) => `${r.sourceName}=${r.value}`).join(' vs ')}.`,
          origin: 'deterministic_rule',
        });
      }
    }
  }
  // Case 6: Mission draft awaiting user approval / plan preview
  else if (plan && !params.headlineOverride) {
    status = params.statusOverride ?? (plan.dagValid ? 'awaiting_approval' : 'blocked');
    headline = plan.dagValid
      ? `Plan Ready (${plan.steps.length} step(s))`
      : 'Plan Blocked by Policy or Dependency Error';
    summary = plan.dagValid
      ? `Prepared an editable ${plan.steps.length}-step plan (${plan.dryRunDefault ? 'dry-run default' : 'live mode'}) for "${plan.goalDescription.slice(0, 80)}". Review and approve to execute.`
      : `Plan validation failed: ${plan.dagErrors.join(' ')}`;
    facts.push({
      text: `Selected ${plan.routes.length} registered agent route(s) via deterministic capability matching.`,
      origin: 'deterministic_rule',
    });
  }

  // Add calculation provenance if computed
  if (calculationDetails) {
    facts.unshift({
      text: `Calculation (${calculationDetails.method}): ${calculationDetails.inputs} = ${calculationDetails.result}`,
      origin: 'executed_capability',
    });
    if (!summary) {
      summary = `Computed ${calculationDetails.inputs} = ${calculationDetails.result} using ${calculationDetails.method}.`;
    }
    if (!headline) {
      headline = `Result: ${calculationDetails.result}`;
    }
  }

  // Record user-provided approved preferences if relevant
  if (context.preferences.length > 0) {
    facts.push({
      text: `Applied ${context.preferences.length} user-approved preference(s): ${context.preferences.slice(0, 3).map((p) => `${p.key}=${p.value}`).join(', ')}.`,
      origin: 'user_provided',
    });
  }

  if (missingInformation.length === 0 && status === 'answered' && !evidenceReport?.sufficientEvidence && !calculationDetails && intent.needsEvidence) {
    missingInformation.push('No matching indexed source was found locally.');
  }

  return {
    id: `asst_res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    requestId,
    timestamp: Date.now(),
    input,
    inputSource: intent.source,
    intent,
    status,
    headline: headline || 'Assistant Response',
    summary: summary || 'Completed deterministic local processing.',
    facts,
    evidenceReport,
    citations: evidenceReport?.citations ?? [],
    conflicts: evidenceReport?.conflicts ?? [],
    crossModalLinks: evidenceReport?.crossModalLinks ?? [],
    calculationDetails,
    summaryDistinction,
    missingInformation: Array.from(new Set(missingInformation)),
    limitationsNote: evidenceReport?.limitationsNote
      ? `${evidenceReport.limitationsNote} ${BASE_LIMITATIONS_NOTE}`
      : BASE_LIMITATIONS_NOTE,
    plan,
    missionId: mission?.id,
    missionStatus: mission?.status,
    selectedAgents: plan?.routes ?? [],
    messageBusActivity: busMessages.slice(-20),
    contextSummary: context.sessionSummary,
    error: params.error,
    latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
  };
}
