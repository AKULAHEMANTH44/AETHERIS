import { parseResearchRequest } from '../research/researchIntentParser';
import { buildResearchPlan } from '../research/researchPlanner';
import type { ResearchPlan, ResearchSpecification } from '../research/researchSpecification';
import { webSecurityEngine } from './browserSecurityEngine';

export interface WebResearchPlanResult {
  blocked: boolean;
  blockReason?: string;
  spec: ResearchSpecification | null;
  plan: ResearchPlan | null;
  targetUrls: string[];
  limitations: string[];
}

const URL_EXTRACT_RE = /https?:\/\/[^\s"'<>]+/gi;

/**
 * Deterministic Web Research Planner (Phase 38).
 * Integrates Phase 35 researchIntentParser + researchPlanner, extracts explicit
 * candidate URLs, validates every target against SSRF policy, and refuses bypass requests.
 */
export function createWebResearchPlan(
  rawRequest: string,
  explicitUrls: string[] = []
): WebResearchPlanResult {
  const safety = webSecurityEngine.checkRequestSafety(rawRequest);
  if (safety.blocked) {
    return {
      blocked: true,
      blockReason: safety.reason,
      spec: null,
      plan: null,
      targetUrls: [],
      limitations: [safety.reason ?? 'Request blocked by browser security policy.'],
    };
  }

  const parsedUrls = rawRequest.match(URL_EXTRACT_RE) ?? [];
  const allCandidateUrls = Array.from(new Set([...explicitUrls, ...parsedUrls]));
  const safeUrls: string[] = [];
  const limitations: string[] = [];

  for (const u of allCandidateUrls) {
    const check = webSecurityEngine.validateTargetUrl(u);
    if (check.ok && check.normalizedUrl) {
      safeUrls.push(check.normalizedUrl.href);
    } else {
      limitations.push(`Rejected URL "${u}": ${check.error}`);
    }
  }

  const spec = parseResearchRequest(rawRequest);
  const plan = buildResearchPlan(spec);

  return {
    blocked: false,
    spec,
    plan,
    targetUrls: safeUrls,
    limitations,
  };
}
