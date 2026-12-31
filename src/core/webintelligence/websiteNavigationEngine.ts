import { formAutomationEngine } from '../browser/formAutomation';
import { browserDownloadManager } from '../browser/browserDownloadManager';
import type { BrowserDownloadRecord, FormFillPreview, InspectedForm } from '../browser/browserTypes';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import { DEFAULT_WEB_APPROVAL_TTL_MS } from './webIntelligenceEngine';
import { webSecurityEngine } from './browserSecurityEngine';
import { webBrowserSessionManager } from './browserSessionManager';

export interface BoundWebOperationApproval {
  approvalId: string;
  operationKind: 'form_submit' | 'download' | 'deploy_site' | 'knowledge_retention';
  resourceRef: string;
  principalId: string;
  expiresAt: number;
  consumed: boolean;
}

/**
 * Controlled Website Navigation, Form & Download Operations Engine (Phase 38).
 * Enforces non-sensitive form previewing, explicit authorization for sensitive/consequential
 * forms and downloads, single-use bound approvals with TTL, and zero auto-execution.
 */
export class WebsiteNavigationEngine {
  private approvals = new Map<string, BoundWebOperationApproval>();

  prepareNonSensitiveFormPreview(params: {
    callerPrincipalId: string;
    sessionId: string;
    url: string;
    form: InspectedForm;
    values: Record<string, string>;
  }): { ok: true; preview: FormFillPreview } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    if (!webBrowserSessionManager.canAccessSession(params.sessionId, params.callerPrincipalId)) {
      return { ok: false, error: 'Session access denied by principal ownership isolation.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.form.prepare',
      resource: `webform:${params.url}:${params.form.formId}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const urlCheck = webSecurityEngine.validateTargetUrl(params.url);
    if (!urlCheck.ok) {
      return { ok: false, error: urlCheck.error ?? 'Blocked target URL.' };
    }

    const preview = formAutomationEngine.buildFillPreview(urlCheck.normalizedUrl!.href, params.form, params.values);
    if (preview.blockedSensitive.length > 0) {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'sensitive_form_field_blocked',
        target: `${params.url}#${params.form.formId}`,
        outcome: 'blocked',
        reason: `Refused to fill/store sensitive fields: ${preview.blockedSensitive.join(', ')}.`,
        flags: ['sensitive_field_blocked'],
      });
    }

    return { ok: true, preview };
  }

  requestSubmitApproval(params: {
    callerPrincipalId: string;
    previewId: string;
    ttlMs?: number;
  }): { ok: true; approval: BoundWebOperationApproval } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.form.submit',
      resource: `webform:submit:${params.previewId}`,
      approvalConfirmed: true,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const baseCheck = formAutomationEngine.requestSubmitConfirmation(params.previewId);
    if (!baseCheck.ok || !baseCheck.approvalId) {
      return { ok: false, error: baseCheck.reason };
    }

    const del = approvalDelegation.issueApproval({
      principalId: params.callerPrincipalId,
      action: 'browser.form.submit',
      resource: `webform:submit:${params.previewId}`,
      ttlMs: params.ttlMs ?? DEFAULT_WEB_APPROVAL_TTL_MS,
    });

    const bound: BoundWebOperationApproval = {
      approvalId: `${del.approvalId}::${baseCheck.approvalId}`,
      operationKind: 'form_submit',
      resourceRef: params.previewId,
      principalId: params.callerPrincipalId,
      expiresAt: del.expiresAt,
      consumed: false,
    };
    this.approvals.set(bound.approvalId, bound);
    return { ok: true, approval: { ...bound } };
  }

  executeApprovedFormSubmit(params: {
    callerPrincipalId: string;
    previewId: string;
    approvalId?: string;
    now?: number;
  }): { ok: boolean; error?: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.form.submit',
      resource: `webform:submit:${params.previewId}`,
      approvalConfirmed: Boolean(params.approvalId),
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, error: perm.reason };
    }

    if (!params.approvalId) {
      return { ok: false, error: 'Explicit single-use submission approval token required.' };
    }
    const bound = this.approvals.get(params.approvalId);
    if (!bound || bound.consumed) {
      return { ok: false, error: 'Approval token missing or already consumed (single-use).' };
    }
    const now = params.now ?? Date.now();
    if (now >= bound.expiresAt) {
      bound.consumed = true;
      return { ok: false, error: 'Form submission approval token expired.' };
    }
    if (bound.principalId !== params.callerPrincipalId || bound.resourceRef !== params.previewId) {
      return { ok: false, error: 'Form submission approval scope/principal mismatch.' };
    }

    const [delId, baprId] = params.approvalId.split('::');
    const delCheck = approvalDelegation.consumeApproval({
      approvalId: delId,
      principalId: params.callerPrincipalId,
      action: 'browser.form.submit',
      resource: `webform:submit:${params.previewId}`,
      now,
    });
    if (!delCheck.valid) {
      bound.consumed = true;
      return { ok: false, error: delCheck.reason };
    }

    const formCheck = formAutomationEngine.verifySubmitConfirmation(params.previewId, baprId, false);
    bound.consumed = true;
    if (!formCheck.ok) {
      return { ok: false, error: formCheck.error };
    }

    webSecurityEngine.recordEvent({
      principalId: params.callerPrincipalId,
      agentId: 'steve',
      action: 'form_submit_approved',
      target: params.previewId,
      outcome: 'allowed',
      reason: 'Form submission verified with single-use approval token.',
      flags: [],
    });
    return { ok: true };
  }

  prepareDownload(params: {
    callerPrincipalId: string;
    url: string;
    filename: string;
    destinationDir: string;
    authorizedDirs: string[];
    mimeType?: string;
    expectedSizeBytes?: number;
  }): { ok: true; download: BrowserDownloadRecord; approvalId: string } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.extract',
      resource: `download:${params.url}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }
    const ssrfCheck = webSecurityEngine.validateTargetUrl(params.url);
    if (!ssrfCheck.ok) {
      return { ok: false, error: ssrfCheck.error ?? 'Download URL blocked by SSRF policy.' };
    }

    const res = browserDownloadManager.detectAndPreview({
      url: ssrfCheck.normalizedUrl!.href,
      filename: params.filename,
      destinationDir: params.destinationDir,
      authorizedDirs: params.authorizedDirs,
      mimeType: params.mimeType,
      expectedSizeBytes: params.expectedSizeBytes,
    });
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    return { ok: true, download: res.download, approvalId: res.approvalId! };
  }

  approveDownload(params: {
    callerPrincipalId: string;
    downloadId: string;
    approvalId?: string;
  }): { ok: boolean; error?: string } {
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'filesystem.create',
      resource: `download:${params.downloadId}`,
      approvalConfirmed: Boolean(params.approvalId),
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, error: perm.reason };
    }
    return browserDownloadManager.approve(params.downloadId, params.approvalId);
  }

  clear(): void {
    this.approvals.clear();
    browserDownloadManager.clear();
  }
}

export const websiteNavigationEngine = new WebsiteNavigationEngine();
