import type { FormFillPreview, InspectedForm } from './browserTypes.js';
import { browserSecurity } from './browserSecurity.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * User-Approved Form Automation — inspects fields, validates values, masks
 * sensitive controls, never stores passwords/cookies, blocks auto-submit on
 * consequential forms, and requires explicit confirmation for both filling
 * and final submission.
 */
export class FormAutomationEngine {
  private previews = new Map<string, FormFillPreview>();

  buildFillPreview(
    url: string,
    form: InspectedForm,
    values: Record<string, string>
  ): FormFillPreview {
    const missingRequired: string[] = [];
    const blockedSensitive: string[] = [];
    let valid = true;

    const mappings = form.fields.map((field) => {
      const provided = values[field.name] ?? values[field.fieldId] ?? '';
      let validationError: string | undefined;

      if (field.isSensitive) {
        if (provided) blockedSensitive.push(field.name);
        return {
          fieldId: field.fieldId,
          name: field.name,
          label: field.label,
          inputType: field.inputType,
          valuePreview: provided ? '[BLOCKED — sensitive field]' : '',
          isSensitive: true,
          required: field.required,
          validationError: provided ? field.sensitiveReason ?? 'Sensitive field cannot be stored or auto-filled.' : undefined,
        };
      }

      if (field.required && !provided.trim()) {
        missingRequired.push(field.name);
        validationError = `Required field "${field.label}" is missing.`;
        valid = false;
      } else if (provided.trim()) {
        if (field.inputType === 'email' && !EMAIL_RE.test(provided.trim())) {
          validationError = `Invalid email format for "${field.label}".`;
          valid = false;
        } else if (field.inputType === 'number' && Number.isNaN(Number(provided))) {
          validationError = `Numeric value required for "${field.label}".`;
          valid = false;
        } else if (field.tag === 'select' && field.options.length > 0 && !field.options.includes(provided)) {
          validationError = `Value "${provided}" is not a valid option for "${field.label}".`;
          valid = false;
        }
      }

      return {
        fieldId: field.fieldId,
        name: field.name,
        label: field.label,
        inputType: field.inputType,
        valuePreview: provided.slice(0, 120),
        isSensitive: false,
        required: field.required,
        validationError,
      };
    });

    if (blockedSensitive.length > 0) valid = false;

    const preview: FormFillPreview = {
      previewId: `fprev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      formId: form.formId,
      url,
      mappings,
      missingRequired,
      blockedSensitive,
      valid,
      consequential: form.consequential,
      consequentialReason: form.consequentialReason,
      requiresFillApproval: true,
      requiresSubmitConfirmation: true,
      createdAt: Date.now(),
    };

    this.previews.set(preview.previewId, preview);
    return preview;
  }

  requestSubmitConfirmation(previewId: string): {
    ok: boolean;
    requiresExplicitConfirmation: boolean;
    confirmationScope?: string;
    approvalId?: string;
    reason: string;
  } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) {
      return { ok: false, requiresExplicitConfirmation: true, reason: emergency.error };
    }
    const prev = this.previews.get(previewId);
    if (!prev) return { ok: false, requiresExplicitConfirmation: true, reason: 'Form preview not found.' };
    if (!prev.valid) {
      return {
        ok: false,
        requiresExplicitConfirmation: true,
        reason: prev.blockedSensitive.length > 0
          ? `Submission blocked: sensitive field(s) detected (${prev.blockedSensitive.join(', ')}). Enter directly in browser.`
          : `Form validation failed. Missing required field(s): ${prev.missingRequired.join(', ')}.`,
      };
    }

    const scope = `form.submit:${prev.formId}`;
    const approval = browserSecurity.issueApproval(scope);
    browserSecurity.recordAudit(
      'steve',
      'form.submit_confirmation_requested',
      prev.url,
      'preview',
      prev.consequential
        ? `Consequential form "${prev.formId}" requires explicit manual confirmation (${prev.consequentialReason}).`
        : `Form "${prev.formId}" awaiting explicit user confirmation before submit.`
    );
    return {
      ok: true,
      requiresExplicitConfirmation: true,
      confirmationScope: scope,
      approvalId: approval.id,
      reason: prev.consequential
        ? 'Consequential form (payment, account, or registration). Automatic submission is prohibited; explicit final confirmation required.'
        : 'Explicit final user confirmation required before submitting this form.',
    };
  }

  verifySubmitConfirmation(previewId: string, approvalId?: string, autoSubmitAttempt = false): { ok: boolean; error?: string } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, error: emergency.error };
    const prev = this.previews.get(previewId);
    if (!prev) return { ok: false, error: 'Form preview not found.' };
    if (autoSubmitAttempt) {
      return { ok: false, error: 'Automatic form submission is strictly prohibited by security policy.' };
    }
    const scope = `form.submit:${prev.formId}`;
    if (!browserSecurity.consumeApproval(approvalId, scope)) {
      return { ok: false, error: 'Valid, unused explicit submission confirmation is required.' };
    }
    return { ok: true };
  }

  getPreviews(): FormFillPreview[] {
    return Array.from(this.previews.values()).sort((a, b) => b.createdAt - a.createdAt);
  }
}

export const formAutomationEngine = new FormAutomationEngine();
