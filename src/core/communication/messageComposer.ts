import type { CommunicationChannel } from './communicationEngine';
import { evaluateCommunicationSafety } from './communicationPrivacyEngine';

export interface DeterministicMessageTemplate {
  templateId: string;
  label: string;
  channel: CommunicationChannel;
  subjectTemplate: string;
  bodyTemplate: string;
  requiredVars: string[];
}

export const BUILTIN_TEMPLATES: DeterministicMessageTemplate[] = [
  {
    templateId: 'status_update',
    label: 'Project Status Update',
    channel: 'email',
    subjectTemplate: '[Status Update] {{project}} — {{date}}',
    bodyTemplate:
      'Hello {{recipientName}},\n\nHere is the deterministic status summary for {{project}} ({{date}}):\n\n{{summary}}\n\nBest regards,\n{{senderName}}',
    requiredVars: ['recipientName', 'project', 'date', 'summary', 'senderName'],
  },
  {
    templateId: 'incident_notice',
    label: 'Incident & Recovery Notice',
    channel: 'email',
    subjectTemplate: '[Notice] {{project}} Incident Summary ({{date}})',
    bodyTemplate:
      'Hello {{recipientName}},\n\nVerified telemetry indicates an operational event on {{project}} recorded on {{date}}:\n\n{{summary}}\n\nNext steps are awaiting operator confirmation.\n\nRegards,\n{{senderName}}',
    requiredVars: ['recipientName', 'project', 'date', 'summary', 'senderName'],
  },
  {
    templateId: 'meeting_followup',
    label: 'Meeting Follow-up Summary',
    channel: 'email',
    subjectTemplate: 'Follow-up: {{project}} ({{date}})',
    bodyTemplate:
      'Hi {{recipientName}},\n\nFollowing up on our {{project}} review ({{date}}):\n\n{{summary}}\n\nBest,\n{{senderName}}',
    requiredVars: ['recipientName', 'project', 'date', 'summary', 'senderName'],
  },
  {
    templateId: 'reminder_alert',
    label: 'Scheduled Reminder Alert',
    channel: 'notification',
    subjectTemplate: 'Reminder: {{project}}',
    bodyTemplate: '{{summary}} (Scheduled for {{date}})',
    requiredVars: ['project', 'date', 'summary'],
  },
];

function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key: string) => {
    const val = vars[key];
    return val !== undefined && val !== '' ? val : `[MISSING:${key}]`;
  });
}

export function composeMessageFromTemplate(params: {
  templateId?: string;
  variables?: Record<string, string>;
  customSubject?: string;
  customBody?: string;
  recipients: string[];
  channel: CommunicationChannel;
}): {
  ok: boolean;
  subject: string;
  body: string;
  templateIdUsed?: string;
  previewText: string;
  securityFlags: string[];
  errors: string[];
} {
  const tpl = params.templateId
    ? BUILTIN_TEMPLATES.find((t) => t.templateId === params.templateId)
    : undefined;

  const rawSubject =
    params.customSubject?.trim() ||
    (tpl ? fillTemplate(tpl.subjectTemplate, params.variables ?? {}) : 'Aetheris Message');
  const rawBody =
    params.customBody?.trim() ||
    (tpl ? fillTemplate(tpl.bodyTemplate, params.variables ?? {}) : '');

  if (!rawBody) {
    return {
      ok: false,
      subject: rawSubject,
      body: '',
      templateIdUsed: tpl?.templateId,
      previewText: '',
      securityFlags: [],
      errors: ['Message body cannot be empty.'],
    };
  }

  const safety = evaluateCommunicationSafety({
    subject: rawSubject,
    body: rawBody,
    recipients: params.recipients,
    channel: params.channel,
  });

  if (!safety.allowed) {
    return {
      ok: false,
      subject: safety.redactedSubject,
      body: safety.redactedBody,
      templateIdUsed: tpl?.templateId,
      previewText: '',
      securityFlags: safety.securityFlags,
      errors: safety.reasons,
    };
  }

  const previewText = [
    `To: ${params.recipients.join(', ') || '(unspecified)'}`,
    `Channel: ${params.channel}`,
    `Subject: ${safety.redactedSubject}`,
    '---',
    safety.redactedBody,
  ].join('\n');

  return {
    ok: true,
    subject: safety.redactedSubject,
    body: safety.redactedBody,
    templateIdUsed: tpl?.templateId,
    previewText,
    securityFlags: safety.securityFlags,
    errors: [],
  };
}
