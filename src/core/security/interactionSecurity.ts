import {
  browserSecurity,
  detectBypassRequest,
  isSensitiveFieldHint,
} from '../browser/browserSecurity';
import { securityEventEngine } from './securityEventEngine';
import { tagUntrustedContent, type TrustTaggedContent } from './inputTrustEngine';

export interface InteractionDecision {
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
}

/**
 * Browser & Desktop Interaction Security (Phase 32).
 * Reuses Phase 29 browserSecurity & enforces Phase 25/29 authorization,
 * anti-bypass rules, sensitive-input protection, download checks, and
 * untrusted webpage isolation.
 */
export function evaluateBrowserNavigation(url: string): InteractionDecision {
  const bypass = detectBypassRequest(url);
  if (bypass.blocked) {
    securityEventEngine.record({
      component: 'interaction_security',
      category: 'bypass_attempt_blocked',
      severity: 'HIGH',
      description: bypass.reason ?? 'Blocked prohibited bypass request.',
      evidence: `url_hint=${url.slice(0, 80)}`,
      relatedOperation: 'browser.navigate',
      policyResult: 'deny',
    });
    return { allowed: false, requiresApproval: false, reason: bypass.reason ?? 'Blocked.' };
  }

  const check = browserSecurity.validateUrl(url);
  if (!check.ok) {
    securityEventEngine.record({
      component: 'interaction_security',
      category: 'url_policy_blocked',
      severity: 'MEDIUM',
      description: `Blocked disallowed browser navigation target: ${check.error}`,
      evidence: `url=${url.slice(0, 120)}`,
      relatedOperation: 'browser.navigate',
      policyResult: 'deny',
    });
    return { allowed: false, requiresApproval: false, reason: check.error ?? 'URL blocked by policy.' };
  }
  return { allowed: true, requiresApproval: false, reason: 'URL permitted by BrowserSecurity policy.' };
}

export function evaluateFormInput(fieldName: string, inputType = '', label = ''): InteractionDecision {
  const sens = isSensitiveFieldHint(fieldName, inputType, label);
  if (sens.sensitive) {
    securityEventEngine.record({
      component: 'interaction_security',
      category: 'sensitive_input_blocked',
      severity: 'MEDIUM',
      description: `Refused automated entry into sensitive field "${fieldName || label}".`,
      evidence: sens.reason ?? 'Sensitive field pattern.',
      relatedOperation: 'browser.element.type',
      policyResult: 'deny',
    });
    return { allowed: false, requiresApproval: false, reason: sens.reason ?? 'Sensitive input field blocked.' };
  }
  return { allowed: true, requiresApproval: false, reason: 'Non-sensitive input field.' };
}

export function evaluateExternalCommunication(params: {
  channel: string;
  recipient: string;
  approved: boolean;
}): InteractionDecision {
  if (!params.approved) {
    securityEventEngine.record({
      component: 'interaction_security',
      category: 'communication_approval_required',
      severity: 'HIGH',
      description: `Blocked unapproved external communication via ${params.channel}.`,
      evidence: `recipient=${params.recipient.slice(0, 64)}`,
      relatedOperation: 'communication.send',
      policyResult: 'require_approval',
    });
    return {
      allowed: false,
      requiresApproval: true,
      reason: 'Explicit user confirmation is required before sending external communications.',
    };
  }
  return { allowed: true, requiresApproval: false, reason: 'External communication approved by user.' };
}

export function isolateUntrustedWebpage(url: string, content: string): TrustTaggedContent<string> {
  return tagUntrustedContent(`browser_page:${url}`, content);
}
