import { validateMissionDag } from '../planner.js';
import type { PlanStep } from '../types.js';
import type { WebWorkflowPlan, WebWorkflowStep, WebWorkflowStepKind } from './browserTypes.js';
import { browserSecurity, detectBypassRequest } from './browserSecurity.js';

const URL_RE = /https?:\/\/[^\s"'<>]+/i;

function isConsequentialKind(kind: WebWorkflowStepKind): boolean {
  return kind === 'submit_form' || kind === 'download_file' || kind === 'fill_form';
}

/**
 * Deterministic Web Workflow Engine — parses user requests, builds structured
 * multi-step DAG workflows (reusing Phase 16 `validateMissionDag`), validates
 * permissions, enforces approval gates, and sets maxRetries=0 on consequential
 * actions such as form submission.
 */
export class WebWorkflowEngine {
  private plans = new Map<string, WebWorkflowPlan>();

  parseRequestToPlan(rawRequest: string): WebWorkflowPlan {
    const text = String(rawRequest ?? '').trim();
    const lower = text.toLowerCase();
    const bypass = detectBypassRequest(text);
    const urlMatch = URL_RE.exec(text);
    const targetSite = urlMatch ? urlMatch[0] : null;
    const steps: WebWorkflowStep[] = [];
    const errors: string[] = [];

    if (bypass.blocked) {
      errors.push(bypass.reason ?? 'Request blocked by browser security policy.');
    }

    if (targetSite) {
      const check = browserSecurity.validateUrl(targetSite);
      if (!check.ok) {
        errors.push(check.error);
      }
    }

    const addStep = (
      id: string,
      title: string,
      kind: WebWorkflowStepKind,
      dependsOn: string[],
      caps: string[],
      extra: Partial<WebWorkflowStep> = {}
    ) => {
      const consequential = isConsequentialKind(kind);
      steps.push({
        id,
        title,
        kind,
        dependsOn,
        requiredCapabilities: caps,
        consequential,
        requiresApproval: consequential || kind === 'submit_form',
        maxRetries: consequential ? 0 : 1, // NEVER auto-retry consequential actions
        timeoutMs: 12_000,
        status: bypass.blocked ? 'blocked' : 'preview',
        ...extra,
      });
    };

    if (/\b(compare|comparison)\b/.test(lower)) {
      addStep('step_research', 'Gather candidate websites', 'research', [], ['browser.navigate', 'browser.page.extract'], { query: text });
      addStep('step_compare', 'Compare extracted website evidence', 'compare_sites', ['step_research'], ['browser.page.extract']);
    } else if (/\b(research|search|investigate|find info)\b/.test(lower)) {
      addStep('step_research', 'Execute deterministic web research query', 'research', [], ['browser.navigate', 'browser.page.extract'], { query: text, targetUrl: targetSite ?? undefined });
      addStep('step_extract', 'Extract structured evidence & excerpts', 'extract', ['step_research'], ['browser.page.extract']);
    } else if (/\b(download|save file)\b/.test(lower)) {
      addStep('step_nav', 'Open source website', 'navigate', [], ['browser.navigate'], { targetUrl: targetSite ?? undefined });
      addStep('step_dl', 'Preview & request download approval', 'download_file', ['step_nav'], ['browser.navigate'], { targetUrl: targetSite ?? undefined });
    } else if (/\b(form|fill|submit)\b/.test(lower)) {
      addStep('step_nav', 'Navigate to target page', 'navigate', [], ['browser.navigate'], { targetUrl: targetSite ?? undefined });
      addStep('step_inspect_form', 'Inspect form structure and sensitive fields', 'inspect_form', ['step_nav'], ['browser.page.inspect']);
      addStep('step_fill', 'Preview and fill user-approved fields', 'fill_form', ['step_inspect_form'], ['browser.element.type']);
      if (/\bsubmit\b/.test(lower)) {
        addStep('step_submit', 'Request separate final submit confirmation', 'submit_form', ['step_fill'], ['browser.element.click']);
      }
    } else if (/\b(screenshot|capture)\b/.test(lower)) {
      addStep('step_nav', 'Navigate to target page', 'navigate', [], ['browser.navigate'], { targetUrl: targetSite ?? undefined });
      addStep('step_shot', 'Capture page screenshot (if browser supports)', 'screenshot', ['step_nav'], ['browser.screenshot']);
    } else {
      addStep('step_nav', 'Navigate to target website', 'navigate', [], ['browser.navigate'], { targetUrl: targetSite ?? undefined });
      addStep('step_inspect', 'Inspect page structure & headings', 'inspect_page', ['step_nav'], ['browser.page.inspect']);
      addStep('step_extract', 'Extract bounded visible text', 'extract', ['step_inspect'], ['browser.page.extract']);
    }

    return this.buildValidatedPlan(text, targetSite, steps, errors);
  }

  buildValidatedPlan(
    rawRequest: string,
    targetSite: string | null,
    steps: WebWorkflowStep[],
    extraErrors: string[] = []
  ): WebWorkflowPlan {
    // Reuse Phase 16 Mission Engine DAG validator directly
    const planSteps: PlanStep[] = steps.map((s, idx) => ({
      id: s.id,
      order: idx + 1,
      title: s.title,
      description: `Browser workflow step (${s.kind})`,
      agentId: s.kind === 'research' || s.kind === 'compare_sites' ? 'oracle' : s.kind === 'inspect_page' || s.kind === 'inspect_form' ? 'veronica' : 'zeus',
      capability: 'workflow_execute',
      dependsOn: [...s.dependsOn],
      status: 'pending',
    }));

    const dag = validateMissionDag(planSteps);
    const errors = [...extraErrors, ...dag.errors];
    const valid = dag.valid && errors.length === 0;
    const requiresApproval = steps.some((s) => s.requiresApproval);

    const plan: WebWorkflowPlan = {
      workflowId: `bwf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      rawRequest,
      targetSite,
      steps,
      startupOrder: dag.topologicalOrder,
      layers: dag.layers,
      valid,
      errors,
      cyclePath: dag.cyclePath,
      requiresApproval,
      previewSummary: steps.map((s, i) => `${i + 1}. [${s.kind}] ${s.title}${s.requiresApproval ? ' (approval required)' : ''}`),
      createdAt: Date.now(),
    };

    this.plans.set(plan.workflowId, plan);
    return plan;
  }

  cancelWorkflow(workflowId: string): boolean {
    const plan = this.plans.get(workflowId);
    if (!plan) return false;
    for (const s of plan.steps) {
      if (s.status === 'pending' || s.status === 'preview' || s.status === 'awaiting_approval' || s.status === 'running') {
        s.status = 'cancelled';
      }
    }
    return true;
  }

  getPlans(): WebWorkflowPlan[] {
    return Array.from(this.plans.values()).sort((a, b) => b.createdAt - a.createdAt);
  }
}

export const webWorkflowEngine = new WebWorkflowEngine();
