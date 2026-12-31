import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  FileCheck,
  History,
  Lock,
  Mail,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { communicationOrchestrator } from '../core/communication/communicationOrchestrator';
import { communicationProviderRegistry } from '../core/communication/communicationProviderRegistry';
import { contactManager } from '../core/communication/contactManager';
import { BUILTIN_TEMPLATES } from '../core/communication/messageComposer';
import { emailWorkflowEngine } from '../core/communication/emailWorkflowEngine';
import { communicationApprovalEngine } from '../core/communication/communicationApprovalEngine';
import { deliveryVerificationEngine } from '../core/communication/deliveryVerificationEngine';
import { communicationAuditEngine } from '../core/communication/communicationAuditEngine';
import { communicationHistoryManager } from '../core/communication/conversationManager';
import { notificationEngine } from '../core/communication/notificationEngine';
import { attachmentManager } from '../core/communication/attachmentManager';
import type {
  CommunicationAttachmentInput,
  ProviderConnectionState,
  ValidatedAttachment,
} from '../core/communication/communicationEngine';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { browserSecurity } from '../core/browser/browserSecurity';

type CommSubTab =
  | 'composer'
  | 'providers'
  | 'contacts'
  | 'drafts'
  | 'notifications'
  | 'history'
  | 'audit';

function providerStateBadge(state: ProviderConnectionState): string {
  if (state === 'CONNECTED') return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  if (state === 'AUTH_REQUIRED' || state === 'APPROVAL_REQUIRED') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  if (state === 'DISCONNECTED') return 'border-slate-500/40 bg-slate-500/12 text-slate-300';
  return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
}

export function CommunicationCentreView() {
  const [subTab, setSubTab] = useState<CommSubTab>('composer');
  const [providerId, setProviderId] = useState('local_mailto_handoff');
  const [recipientsRaw, setRecipientsRaw] = useState('operator@example.com');
  const [templateId, setTemplateId] = useState('status_update');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('Deterministic Phase 37 communication verification summary ready for operator review.');
  const [varsProject, setVarsProject] = useState('Aetheris Core');
  const [varsName, setVarsName] = useState('Operator');
  const [pendingAttachments, setPendingAttachments] = useState<CommunicationAttachmentInput[]>([]);
  const [validatedAttachments, setValidatedAttachments] = useState<ValidatedAttachment[]>([]);
  const [webhookInput, setWebhookInput] = useState('http://127.0.0.1:4100/comm');

  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [notifTitle, setNotifTitle] = useState('Scheduled Review Reminder');
  const [notifBody, setNotifBody] = useState('Verify approved outbound drafts before window closes.');

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [lastHandoffUri, setLastHandoffUri] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsubs = [
      communicationOrchestrator.subscribe(refresh),
      communicationProviderRegistry.subscribe(refresh),
      contactManager.subscribe(refresh),
      communicationAuditEngine.subscribe(refresh),
      notificationEngine.subscribe(refresh),
    ];
    refresh();
    return () => unsubs.forEach((u) => u());
  }, [refresh]);

  const providers = communicationProviderRegistry.list();
  const contactsRes = contactManager.listForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
  const contacts = contactsRes.ok ? contactsRes.contacts : [];
  const drafts = emailWorkflowEngine.listDrafts(LOCAL_OWNER_PRINCIPAL_ID);
  const approvals = communicationApprovalEngine.listPending();
  const deliveries = deliveryVerificationEngine.listAll();
  const audits = communicationAuditEngine.list(80);
  const notifications = notificationEngine.list(LOCAL_OWNER_PRINCIPAL_ID);
  const history = communicationHistoryManager.listForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
  const emergencyStopped = communicationOrchestrator.isEmergencyStopped();

  const handlePrepareDraft = () => {
    setLastHandoffUri(null);
    const recipients = recipientsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const res = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      responsibleAgentId: 'friday',
      providerId,
      recipients,
      templateId: subject || body ? undefined : templateId,
      variables: {
        recipientName: varsName,
        project: varsProject,
        date: new Date().toISOString().slice(0, 10),
        summary: body || 'No summary provided.',
        senderName: 'Aetheris Operator',
      },
      subject: subject || undefined,
      body: body || undefined,
      attachments: pendingAttachments,
    });

    if (!res.ok) {
      setStatusMsg(`Draft blocked: ${res.error}`);
      return;
    }
    setStatusMsg(
      `Draft ${res.draft.draftId} created (${res.recipientCheck.approvedContactMatches.length} approved contact match). Request per-message approval before sending.`
    );
    setSubTab('drafts');
    refresh();
  };

  const handleAttachmentSelect = async (file: File | undefined) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const item: CommunicationAttachmentInput = {
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      contentBytes: bytes,
    };
    const next = [...pendingAttachments, item];
    const check = attachmentManager.validateBatch(next);
    setValidatedAttachments(check.validated);
    if (!check.ok) {
      setStatusMsg(`Attachment blocked: ${check.errors.join(' ')}`);
      return;
    }
    setPendingAttachments(next);
    setStatusMsg(`Attached & validated "${file.name}" (${file.size} bytes).`);
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-[#03050a] p-3 sm:p-4 text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#060910] p-3">
        <div>
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-sm font-bold tracking-[0.18em] text-slate-100">
              UNIVERSAL COMMUNICATION &amp; DIGITAL INTERACTION CENTRE
            </h2>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-400">
            Draft-first workflows · Exact recipient verification · Single-use per-message approvals · Zero LLMs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`border px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.14em] ${
              emergencyStopped
                ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {emergencyStopped ? 'HULK EMERGENCY STOP ACTIVE' : 'SAFE DRAFT MODE ACTIVE'}
          </span>

          <button
            type="button"
            onClick={() => {
              if (emergencyStopped) {
                identityOrchestrator.clearEmergencyStop();
                browserSecurity.setEmergencyStop(false, 'owner');
              } else {
                communicationOrchestrator.triggerEmergencyStop('Owner activated HULK stop in Communication Centre');
              }
              refresh();
            }}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
              emergencyStopped
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{emergencyStopped ? 'CLEAR HULK STOP' : 'HULK EMERGENCY STOP'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 border border-cyan-500/35 bg-cyan-950/35 px-3 py-2 font-mono-tabular text-xs text-cyan-200">
          <span>{statusMsg}</span>
          {lastHandoffUri && (
            <a href={lastHandoffUri} className="border border-emerald-400/50 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-200">
              OPEN LOCAL MAIL HANDOFF
            </a>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-white/10 pb-2">
        {(
          [
            { id: 'composer', label: 'COMPOSER & ATTACHMENTS', icon: MessageSquare },
            { id: 'providers', label: `PROVIDERS (${providers.length})`, icon: Lock },
            { id: 'contacts', label: `CONTACTS (${contacts.length})`, icon: Users },
            { id: 'drafts', label: `DRAFTS & APPROVALS (${drafts.length})`, icon: FileCheck },
            { id: 'notifications', label: `NOTIFICATIONS (${notifications.length})`, icon: Bell },
            { id: 'history', label: `HISTORY & DELIVERY (${history.length})`, icon: History },
            { id: 'audit', label: `SECURITY AUDIT (${audits.length})`, icon: ShieldAlert },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] transition-colors ${
                active
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                  : 'border-white/10 bg-[#060910] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'composer' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 font-mono-tabular">
          <div className="lg:col-span-2 space-y-3 border border-white/10 bg-[#060910] p-3">
            <h3 className="text-xs font-semibold text-slate-100">
              DETERMINISTIC EMAIL &amp; MESSAGE COMPOSER (DRAFT-FIRST)
            </h3>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-[10px] text-slate-400">
                Communication Provider
                <select
                  value={providerId}
                  onChange={(e) => setProviderId(e.target.value)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {providers.map((p) => (
                    <option key={p.providerId} value={p.providerId}>
                      {p.displayName} [{p.state}]
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-[10px] text-slate-400">
                Deterministic Template
                <select
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
                >
                  {BUILTIN_TEMPLATES.map((t) => (
                    <option key={t.templateId} value={t.templateId}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="block text-[10px] text-slate-400">
                Recipient(s) (Comma-separated)
                <input
                  value={recipientsRaw}
                  onChange={(e) => setRecipientsRaw(e.target.value)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Recipient Name (Template Var)
                <input
                  value={varsName}
                  onChange={(e) => setVarsName(e.target.value)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
                />
              </label>
              <label className="block text-[10px] text-slate-400">
                Project Reference
                <input
                  value={varsProject}
                  onChange={(e) => setVarsProject(e.target.value)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
                />
              </label>
            </div>

            <label className="block text-[10px] text-slate-400">
              Subject (leave blank to render template subject)
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Optional custom subject"
                className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
              />
            </label>

            <label className="block text-[10px] text-slate-400">
              Message Body / Summary
              <textarea
                rows={6}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="mt-1 w-full border border-white/15 bg-[#03050a] p-2.5 text-xs text-slate-100"
              />
            </label>

            <button
              type="button"
              onClick={handlePrepareDraft}
              className="inline-flex items-center gap-1.5 border border-cyan-400/60 bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>PREPARE DRAFT &amp; VERIFY RECIPIENTS</span>
            </button>
          </div>

          <div className="space-y-3 border border-white/10 bg-[#060910] p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Paperclip className="h-3.5 w-3.5 text-cyan-400" />
                <h3 className="text-xs font-semibold text-slate-100">ATTACHMENT INSPECTOR</h3>
              </div>
              <label className="cursor-pointer border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-slate-200 hover:border-cyan-400/40">
                ADD FILE
                <input type="file" className="hidden" onChange={(e) => void handleAttachmentSelect(e.target.files?.[0])} />
              </label>
            </div>
            <p className="text-[10px] text-slate-400">
              Max 5 attachments · 5 MB cap · Blocks executables (.exe/.ps1/.sh/.js) &amp; traversal paths.
            </p>
            {validatedAttachments.length === 0 ? (
              <p className="text-xs text-slate-500">No attachments staged.</p>
            ) : (
              <div className="space-y-1.5 text-[11px]">
                {validatedAttachments.map((a) => (
                  <div key={a.attachmentId} className="border border-white/10 bg-[#03050a] p-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100">{a.fileName}</span>
                      <span className={a.safe ? 'text-emerald-300' : 'text-rose-300'}>
                        {a.safe ? 'VERIFIED' : 'BLOCKED'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {a.sizeBytes} bytes · {a.mimeType} · #{a.checksum.slice(0, 10)}
                    </div>
                    {a.rejectionReason && <div className="text-[10px] text-rose-300">{a.rejectionReason}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'providers' && (
        <div className="space-y-3 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-300">Loopback Webhook Bridge:</span>
            <input
              value={webhookInput}
              onChange={(e) => setWebhookInput(e.target.value)}
              className="border border-white/15 bg-[#03050a] px-2 py-1 text-xs text-slate-100 w-64"
            />
            <button
              type="button"
              onClick={() => {
                const r = communicationProviderRegistry.configureWebhookBridge(webhookInput);
                setStatusMsg(r.ok ? 'Loopback webhook bridge CONNECTED.' : r.error ?? 'Error');
                refresh();
              }}
              className="border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[10px] text-emerald-200"
            >
              CONNECT LOOPBACK
            </button>
            <button
              type="button"
              onClick={() => {
                communicationProviderRegistry.configureWebhookBridge(null);
                setStatusMsg('Loopback webhook bridge DISCONNECTED.');
                refresh();
              }}
              className="border border-white/15 px-2.5 py-1 text-[10px] text-slate-300"
            >
              DISCONNECT
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {providers.map((p) => (
              <div key={p.providerId} className="border border-white/10 bg-[#060910] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">{p.displayName}</span>
                  <span className={`border px-2 py-0.5 text-[10px] ${providerStateBadge(p.state)}`}>{p.state}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  Channel: {p.channel} · Draft={String(p.capabilities.supportsDraft)} · Send={String(p.capabilities.supportsSend)} · Receipts={String(p.capabilities.supportsDeliveryReceipts)}
                </div>
                {(p.unsupportedReason || p.manualHandoffNote) && (
                  <p className="text-[11px] text-amber-300/90">{p.unsupportedReason ?? p.manualHandoffNote}</p>
                )}
                {p.providerId === 'browser_webmail_session' && (
                  <button
                    type="button"
                    onClick={() => {
                      communicationProviderRegistry.setWebmailAuthenticated(p.state !== 'CONNECTED');
                      refresh();
                    }}
                    className="border border-cyan-400/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200"
                  >
                    {p.state === 'CONNECTED' ? 'SIGN OUT WEBMAIL SESSION' : 'AUTHENTICATE USER WEBMAIL SESSION'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'contacts' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-3 space-y-2">
            <h3 className="text-xs font-semibold text-slate-100">ADD USER-APPROVED CONTACT</h3>
            <input
              value={newContactName}
              onChange={(e) => setNewContactName(e.target.value)}
              placeholder="Display name"
              className="w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            />
            <input
              value={newContactEmail}
              onChange={(e) => setNewContactEmail(e.target.value)}
              placeholder="verified@example.com"
              className="w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => {
                const res = contactManager.addContact({
                  callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                  displayName: newContactName,
                  email: newContactEmail,
                  channel: 'email',
                  userApproved: true,
                });
                setStatusMsg(res.ok ? `Contact "${res.contact.displayName}" saved.` : res.error);
                if (res.ok) {
                  setNewContactName('');
                  setNewContactEmail('');
                }
                refresh();
              }}
              className="inline-flex items-center gap-1 border border-emerald-400/50 bg-emerald-500/15 px-3 py-1 text-[10px] text-emerald-200"
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>APPROVE &amp; ADD CONTACT</span>
            </button>
          </div>

          <div className="border border-white/10 bg-[#060910] p-3 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-100">ISOLATED PRINCIPAL CONTACTS</h3>
            {contacts.length === 0 ? (
              <p className="text-xs text-slate-500">No contacts added yet.</p>
            ) : (
              contacts.map((c) => (
                <div key={c.contactId} className="flex items-center justify-between border border-white/8 bg-[#03050a] p-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-100">{c.displayName}</div>
                    <div className="text-[10px] text-slate-400">{c.email ?? c.handle}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (c.email) setRecipientsRaw(c.email);
                      setSubTab('composer');
                    }}
                    className="border border-cyan-400/40 px-2 py-0.5 text-[10px] text-cyan-200"
                  >
                    SELECT
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'drafts' && (
        <div className="space-y-3 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-2.5 text-[11px] text-slate-300">
            Active Pending Per-Message Approvals: <span className="text-cyan-300 font-bold">{approvals.length}</span>
          </div>
          {drafts.length === 0 ? (
            <div className="border border-white/10 bg-[#060910] p-4 text-xs text-slate-500">
              No drafts created yet. Use Composer to prepare a draft first.
            </div>
          ) : (
            drafts.map((d) => (
              <div key={d.draftId} className="border border-white/10 bg-[#060910] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{d.subject}</div>
                    <div className="text-[10px] text-slate-400">
                      To: {d.recipients.join(', ')} · Provider: {d.providerId} · Agent: {d.responsibleAgentId} ·{' '}
                      {d.recipientVerified ? 'Verified Contact' : 'Unverified External Recipient'}
                    </div>
                  </div>
                  <span className="border border-cyan-400/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200">
                    {d.status}
                  </span>
                </div>

                <pre className="border border-white/8 bg-[#03050a] p-2 text-[11px] text-slate-300 whitespace-pre-wrap">
                  {d.previewText}
                </pre>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const app = communicationOrchestrator.requestApprovalForDraft({
                        draftId: d.draftId,
                        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                      });
                      setStatusMsg(
                        app.ok
                          ? `Issued single-use approval ${app.approval.approvalId} for draft ${d.draftId}.`
                          : app.error
                      );
                      refresh();
                    }}
                    className="border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[10px] text-amber-200"
                  >
                    1. ISSUE PER-MESSAGE APPROVAL
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const res = await communicationOrchestrator.sendApprovedDraft({
                        draftId: d.draftId,
                        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                        approvalId: d.approvalId,
                      });
                      if (res.manualHandoffUri) setLastHandoffUri(res.manualHandoffUri);
                      setStatusMsg(
                        res.ok
                          ? `Dispatch outcome: ${res.deliveryStatus}${res.deliveryRecord?.providerMessageId ? ` (ID ${res.deliveryRecord.providerMessageId})` : ''}`
                          : `Dispatch blocked/failed (${res.deliveryStatus}): ${res.error}`
                      );
                      refresh();
                    }}
                    className="inline-flex items-center gap-1 border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[10px] text-emerald-200"
                  >
                    <Send className="h-3 w-3" />
                    <span>2. SEND WITH APPROVAL TOKEN</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'notifications' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-3 space-y-2">
            <h3 className="text-xs font-semibold text-slate-100">CREATE LOCAL NOTIFICATION / REMINDER</h3>
            <input
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              className="w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 text-xs text-slate-100"
            />
            <textarea
              rows={3}
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              className="w-full border border-white/15 bg-[#03050a] p-2 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => {
                const res = notificationEngine.createNotification({
                  principalId: LOCAL_OWNER_PRINCIPAL_ID,
                  title: notifTitle,
                  body: notifBody,
                });
                setStatusMsg(res.ok ? `Dispatched notification ${res.item.notificationId}.` : res.error);
                refresh();
              }}
              className="border border-cyan-400/50 bg-cyan-500/15 px-3 py-1 text-[10px] text-cyan-200"
            >
              DISPATCH NOTIFICATION
            </button>
          </div>

          <div className="border border-white/10 bg-[#060910] p-3 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-100">NOTIFICATION QUEUE</h3>
            {notifications.map((n) => (
              <div key={n.notificationId} className="flex items-center justify-between border border-white/8 bg-[#03050a] p-2 text-xs">
                <div>
                  <div className="font-semibold text-slate-100">{n.title}</div>
                  <div className="text-[10px] text-slate-400">{n.body}</div>
                </div>
                {!n.acknowledged && (
                  <button
                    type="button"
                    onClick={() => notificationEngine.acknowledge(n.notificationId)}
                    className="border border-emerald-400/40 px-2 py-0.5 text-[10px] text-emerald-200"
                  >
                    ACK
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-3 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-100">DELIVERY VERIFICATION LOG</h3>
            {deliveries.map((d) => (
              <div key={d.draftId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{d.draftId}</span>
                  <span className={d.verifiedByProvider ? 'text-emerald-300' : 'text-amber-300'}>
                    {d.status} ({d.verifiedByProvider ? 'PROVIDER CONFIRMED' : 'UNCONFIRMED / MANUAL'})
                  </span>
                </div>
                <div className="text-[10px] text-slate-400">{d.detail}</div>
              </div>
            ))}
          </div>

          <div className="border border-white/10 bg-[#060910] p-3 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-100">COMMUNICATION HISTORY</h3>
            {history.map((h) => (
              <div key={h.entryId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{h.subject}</span>
                  <span className="text-cyan-300">{h.deliveryStatus}</span>
                </div>
                <div className="text-[10px] text-slate-400">
                  {h.participants.join(', ')} · {h.providerId}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular space-y-1.5">
          <h3 className="text-xs font-semibold text-slate-100">REDACTED COMMUNICATION SECURITY &amp; AUDIT EVENTS</h3>
          {audits.map((a) => (
            <div key={a.auditId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#03050a] p-2 text-[11px]">
              <div className="flex items-center gap-2">
                {a.outcome === 'allowed' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-rose-400" />
                )}
                <span>
                  [{a.agentId.toUpperCase()}] {a.action} ({a.providerId})
                </span>
              </div>
              <span className="text-slate-400">{a.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
