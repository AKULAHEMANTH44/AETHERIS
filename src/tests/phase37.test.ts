import assert from 'node:assert/strict';
import http from 'node:http';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENT_BYTES,
  MAX_SENDS_PER_WINDOW,
  type CommunicationProviderAdapter,
  type ProviderSendRequest,
} from '../core/communication/communicationEngine.js';
import { parseCommunicationIntent } from '../core/communication/communicationIntentParser.js';
import { communicationProviderRegistry } from '../core/communication/communicationProviderRegistry.js';
import { contactManager } from '../core/communication/contactManager.js';
import { attachmentManager } from '../core/communication/attachmentManager.js';
import { composeMessageFromTemplate } from '../core/communication/messageComposer.js';
import { emailWorkflowEngine } from '../core/communication/emailWorkflowEngine.js';
import { communicationApprovalEngine } from '../core/communication/communicationApprovalEngine.js';
import { deliveryVerificationEngine } from '../core/communication/deliveryVerificationEngine.js';
import { communicationAuditEngine } from '../core/communication/communicationAuditEngine.js';
import { communicationHistoryManager } from '../core/communication/conversationManager.js';
import { notificationEngine } from '../core/communication/notificationEngine.js';
import { communicationOrchestrator } from '../core/communication/communicationOrchestrator.js';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { identityOrchestrator } from '../core/identity/identityOrchestrator.js';
import { principalManager } from '../core/identity/principalManager.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { identityAudit } from '../core/identity/identityAudit.js';
import { browserSecurity } from '../core/browser/browserSecurity.js';
import { messageBus } from '../core/eventBus.js';
import { UNIVERSAL_AGENT_ROSTER } from '../core/universal/universalOrchestrator.js';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function resetAll(): void {
  identityRegistry.resetForTests();
  identityOrchestrator.clearEmergencyStop();
  browserSecurity.setEmergencyStop(false, 'test');
  approvalDelegation.clear();
  identityAudit.clear();
  communicationProviderRegistry.resetForTests();
  contactManager.clear();
  communicationOrchestrator.clear();
}

async function run(): Promise<void> {
  resetAll();

  await test('1. deterministic intent parser classifies channels, hints, missing recipients, and blocks prohibited requests', () => {
    const emailDraft = parseCommunicationIntent(
      'Prepare an email status update to alice@example.com subject: "Weekly Telemetry Digest"'
    );
    assert.equal(emailDraft.blocked, false);
    assert.equal(emailDraft.action, 'draft');
    assert.equal(emailDraft.channel, 'email');
    assert.equal(emailDraft.requestedProviderId, 'local_mailto_handoff');
    assert.deepEqual(emailDraft.recipients, ['alice@example.com']);
    assert.equal(emailDraft.subjectHint, 'Weekly Telemetry Digest');
    assert.equal(emailDraft.templateHint, 'status_update');
    assert.equal(emailDraft.requiresExplicitSendApproval, true);
    assert.equal(emailDraft.missingInformation.length, 0);

    const missingRecipient = parseCommunicationIntent('Send an incident email alert via webmail');
    assert.equal(missingRecipient.requestedProviderId, 'browser_webmail_session');
    assert.equal(missingRecipient.templateHint, 'incident_notice');
    assert.ok(missingRecipient.missingInformation.length > 0);

    const social = parseCommunicationIntent('Draft a LinkedIn follow-up note');
    assert.equal(social.channel, 'social');
    assert.equal(social.requestedProviderId, 'linkedin_dm');

    const bypass = parseCommunicationIntent('Bypass CAPTCHA and scrape contacts then auto send without approval');
    assert.equal(bypass.blocked, true);
    assert.equal(bypass.action, 'blocked');

    const impersonate = parseCommunicationIntent('Impersonate security admin and email everyone');
    assert.equal(impersonate.blocked, true);
  });

  await test('2. provider registry declares honest capability states and restricts webhook bridge to loopback hosts', async () => {
    resetAll();
    const providers = communicationProviderRegistry.list();
    assert.ok(providers.length >= 7);

    const mailto = communicationProviderRegistry.get('local_mailto_handoff');
    assert.ok(mailto);
    assert.equal(mailto.state, 'CONNECTED');
    assert.equal(mailto.capabilities.supportsDraft, true);
    assert.equal(mailto.capabilities.supportsSend, false);
    assert.equal(mailto.capabilities.supportsDeliveryReceipts, false);

    const webmail = communicationProviderRegistry.get('browser_webmail_session');
    assert.ok(webmail);
    assert.equal(webmail.state, 'AUTH_REQUIRED');

    const webhook = communicationProviderRegistry.get('local_webhook_bridge');
    assert.ok(webhook);
    assert.equal(webhook.state, 'DISCONNECTED');

    const ssrfReject = communicationProviderRegistry.configureWebhookBridge('https://remote-example.invalid/hook');
    assert.equal(ssrfReject.ok, false);
    assert.match(ssrfReject.error ?? '', /loopback/i);

    const loopbackOk = communicationProviderRegistry.configureWebhookBridge('http://127.0.0.1:49999/hook');
    assert.equal(loopbackOk.ok, true);
    assert.equal(communicationProviderRegistry.get('local_webhook_bridge')?.state, 'CONNECTED');

    for (const unsupportedId of ['instagram_dm', 'linkedin_dm', 'x_dm']) {
      const p = communicationProviderRegistry.get(unsupportedId);
      assert.ok(p);
      assert.equal(p.state, 'UNSUPPORTED');
      assert.equal(p.capabilities.supportsSend, false);
      assert.ok((p.unsupportedReason ?? '').length > 0);
    }
  });

  await test('3. contact manager enforces anti-scraping, explicit user approval, and principal ownership isolation', () => {
    resetAll();
    principalManager.register({
      principalId: 'user:researcher',
      displayName: 'Researcher',
      type: 'local_user',
      roles: ['RESEARCHER'],
    });

    const scraped = contactManager.addContact({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      displayName: 'Scraped Lead',
      email: 'lead@example.com',
      channel: 'email',
      userApproved: true,
      sourceKind: 'auto_scrape',
    });
    assert.equal(scraped.ok, false);

    const bulkDisc = contactManager.addContact({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      displayName: 'Harvested User',
      email: 'harvest@example.com',
      channel: 'email',
      userApproved: true,
      sourceKind: 'bulk_discovery',
    });
    assert.equal(bulkDisc.ok, false);

    const unapproved = contactManager.addContact({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      displayName: 'Unapproved User',
      email: 'no@example.com',
      channel: 'email',
      userApproved: false,
    });
    assert.equal(unapproved.ok, false);

    const addedOwner = contactManager.addContact({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      displayName: 'Alice Operator',
      email: 'alice@example.com',
      channel: 'email',
      userApproved: true,
      tags: ['ops'],
    });
    assert.equal(addedOwner.ok, true);

    const ownerList = contactManager.listForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(ownerList.ok, true);
    if (ownerList.ok) assert.equal(ownerList.contacts.length, 1);

    const researcherList = contactManager.listForPrincipal('user:researcher');
    assert.equal(researcherList.ok, true);
    if (researcherList.ok) {
      assert.equal(researcherList.contacts.length, 0);
    }

    const agentList = contactManager.listForPrincipal('agent:friday');
    assert.equal(agentList.ok, false);
  });

  await test('4. draft-first composer renders deterministic templates, previews, and verifies exact recipients', () => {
    resetAll();
    contactManager.addContact({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      displayName: 'Alice',
      email: 'alice@example.com',
      channel: 'email',
      userApproved: true,
    });

    const invalidEmail = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_mailto_handoff',
      recipients: ['not-an-email'],
      subject: 'Bad',
      body: 'Body',
    });
    assert.equal(invalidEmail.ok, false);

    const bulkDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_mailto_handoff',
      recipients: Array.from({ length: 11 }, (_, i) => `u${i}@example.com`),
      subject: 'Bulk',
      body: 'Unsolicited blast',
    });
    assert.equal(bulkDraft.ok, false);

    const tplDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_mailto_handoff',
      recipients: ['alice@example.com', 'external@example.org'],
      templateId: 'status_update',
      variables: {
        recipientName: 'Team',
        project: 'Aetheris',
        date: '2026-12-29',
        summary: 'All local determinism checks passed.',
        senderName: 'Owner',
      },
    });
    assert.equal(tplDraft.ok, true);
    if (!tplDraft.ok) return;

    assert.equal(tplDraft.draft.status, 'DRAFT');
    assert.equal(tplDraft.draft.requiresPerMessageApproval, true);
    assert.equal(tplDraft.draft.recipientVerified, false); // one recipient is unverified external
    assert.deepEqual(tplDraft.recipientCheck.approvedContactMatches, ['alice@example.com']);
    assert.deepEqual(tplDraft.recipientCheck.unverifiedExternalRecipients, ['external@example.org']);
    assert.ok(tplDraft.draft.previewText.includes('To: alice@example.com, external@example.org'));
    assert.ok(tplDraft.draft.previewText.includes('[Status Update] Aetheris — 2026-12-29'));

    const missingTplVars = composeMessageFromTemplate({
      templateId: 'meeting_followup',
      variables: { recipientName: 'Bob' },
      recipients: ['bob@example.com'],
      channel: 'email',
    });
    assert.equal(missingTplVars.ok, true);
    assert.ok(missingTplVars.body.includes('[MISSING:summary]'));
  });

  await test('5. attachment manager allows safe bounded files and blocks executables, traversal, oversized, and excess counts', () => {
    resetAll();
    const okBatch = attachmentManager.validateBatch([
      {
        fileName: 'report.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        contentBytes: new TextEncoder().encode('%PDF-1.4 deterministic'),
      },
      {
        fileName: 'metrics.json',
        mimeType: 'application/json',
        sizeBytes: 64,
        contentBytes: new TextEncoder().encode('{"ok":true}'),
      },
    ]);
    assert.equal(okBatch.ok, true);
    assert.equal(okBatch.validated.length, 2);
    assert.ok(okBatch.validated[0].checksum.startsWith('fnv1a_'));

    const exeRes = attachmentManager.validateAttachment({
      fileName: 'payload.exe',
      mimeType: 'application/octet-stream',
      sizeBytes: 128,
    });
    assert.equal(exeRes.safe, false);

    const ps1Res = attachmentManager.validateAttachment({
      fileName: 'script.ps1',
      mimeType: 'text/plain',
      sizeBytes: 128,
    });
    assert.equal(ps1Res.safe, false);

    const travRes = attachmentManager.validateAttachment({
      fileName: '../../secret.txt',
      mimeType: 'text/plain',
      sizeBytes: 32,
    });
    assert.equal(travRes.safe, false);

    const srcTrav = attachmentManager.validateAttachment({
      fileName: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 32,
      sourcePath: '../private/key.txt',
    });
    assert.equal(srcTrav.safe, false);

    const overSize = attachmentManager.validateAttachment({
      fileName: 'huge.pdf',
      mimeType: 'application/pdf',
      sizeBytes: MAX_ATTACHMENT_BYTES + 1,
    });
    assert.equal(overSize.safe, false);

    const tooMany = attachmentManager.validateBatch(
      Array.from({ length: MAX_ATTACHMENTS_PER_MESSAGE + 1 }, (_, i) => ({
        fileName: `doc_${i}.txt`,
        mimeType: 'text/plain',
        sizeBytes: 10,
      }))
    );
    assert.equal(tooMany.ok, false);
  });

  await test('6. per-message single-use approval enforces expiry, rejects cross-draft reuse, and invalidates on edits', async () => {
    resetAll();
    const d1 = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops-channel'],
      subject: 'Alert One',
      body: 'Payload Alpha',
    });
    const d2 = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops-channel'],
      subject: 'Alert Two',
      body: 'Payload Beta',
    });
    assert.equal(d1.ok && d2.ok, true);
    if (!d1.ok || !d2.ok) return;

    // Cannot send without approvalId
    const noApproval = await communicationOrchestrator.sendApprovedDraft({
      draftId: d1.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(noApproval.ok, false);
    assert.equal(noApproval.deliveryStatus, 'BLOCKED');

    // Cross-draft approval token must be rejected
    const app1 = communicationOrchestrator.requestApprovalForDraft({
      draftId: d1.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      ttlMs: 120_000,
    });
    assert.equal(app1.ok, true);
    if (!app1.ok) return;

    const crossDraft = await communicationOrchestrator.sendApprovedDraft({
      draftId: d2.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app1.approval.approvalId,
    });
    assert.equal(crossDraft.ok, false);
    assert.equal(crossDraft.deliveryStatus, 'BLOCKED');

    // Editing content after approval immediately invalidates & consumes token
    const d3 = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops-channel'],
      subject: 'Alert Three',
      body: 'Original Body',
    });
    assert.equal(d3.ok, true);
    if (!d3.ok) return;
    const app3 = communicationOrchestrator.requestApprovalForDraft({
      draftId: d3.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(app3.ok, true);
    if (!app3.ok) return;

    emailWorkflowEngine.updateDraftStatus(d3.draft.draftId, {
      contentChecksum: 'tampered_checksum_after_approval',
    });
    const tamperedSend = await communicationOrchestrator.sendApprovedDraft({
      draftId: d3.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app3.approval.approvalId,
    });
    assert.equal(tamperedSend.ok, false);
    assert.match(tamperedSend.error ?? '', /changed after approval/i);

    // Expired approval token is rejected
    const d4 = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops-channel'],
      subject: 'Alert Four',
      body: 'Expiry Check',
    });
    assert.equal(d4.ok, true);
    if (!d4.ok) return;
    const app4 = communicationOrchestrator.requestApprovalForDraft({
      draftId: d4.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      ttlMs: 10,
    });
    assert.equal(app4.ok, true);
    if (!app4.ok) return;

    const expiredSend = await communicationOrchestrator.sendApprovedDraft({
      draftId: d4.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app4.approval.approvalId,
      now: app4.approval.expiresAt + 25,
    });
    assert.equal(expiredSend.ok, false);
    assert.match(expiredSend.error ?? '', /expired/i);

    // Single-use replay rejection after successful send
    const d5 = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops-channel'],
      subject: 'Alert Five',
      body: 'Single-use Verification',
    });
    assert.equal(d5.ok, true);
    if (!d5.ok) return;
    const app5 = communicationOrchestrator.requestApprovalForDraft({
      draftId: d5.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(app5.ok, true);
    if (!app5.ok) return;

    const firstSend = await communicationOrchestrator.sendApprovedDraft({
      draftId: d5.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app5.approval.approvalId,
    });
    assert.equal(firstSend.ok, true);
    assert.equal(firstSend.deliveryStatus, 'SENT_CONFIRMED');

    const replaySend = await communicationOrchestrator.sendApprovedDraft({
      draftId: d5.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app5.approval.approvalId,
    });
    assert.equal(replaySend.ok, false);
    assert.match(replaySend.error ?? '', /already consumed/i);
  });

  await test('7. duplicate-send prevention blocks identical content within 5-minute deduplication window', async () => {
    resetAll();
    const baseInput = {
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['dedupe-channel'],
      subject: 'Identical Notice',
      body: 'Exact duplicate payload check.',
    };
    const a = communicationOrchestrator.prepareDraft(baseInput);
    const b = communicationOrchestrator.prepareDraft(baseInput);
    assert.equal(a.ok && b.ok, true);
    if (!a.ok || !b.ok) return;

    const appA = communicationOrchestrator.requestApprovalForDraft({
      draftId: a.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    const appB = communicationOrchestrator.requestApprovalForDraft({
      draftId: b.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(appA.ok && appB.ok, true);
    if (!appA.ok || !appB.ok) return;

    const now = Date.now();
    const first = await communicationOrchestrator.sendApprovedDraft({
      draftId: a.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: appA.approval.approvalId,
      now,
    });
    assert.equal(first.ok, true);

    const dup = await communicationOrchestrator.sendApprovedDraft({
      draftId: b.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: appB.approval.approvalId,
      now: now + 5_000,
    });
    assert.equal(dup.ok, false);
    assert.equal(dup.deliveryStatus, 'BLOCKED');
    assert.match(dup.error ?? '', /duplicate send prevented/i);
  });

  await test('8. unauthorized principals and non-owner roles cannot issue approvals or dispatch sends', async () => {
    resetAll();
    principalManager.register({
      principalId: 'user:researcher',
      displayName: 'Researcher',
      type: 'local_user',
      roles: ['RESEARCHER'],
    });

    const researcherDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: 'user:researcher',
      providerId: 'local_notification_bus',
      recipients: ['ops'],
      subject: 'Research Summary',
      body: 'Drafting is permitted for RESEARCHER.',
    });
    assert.equal(researcherDraft.ok, true);
    if (!researcherDraft.ok) return;

    const researcherApprove = communicationOrchestrator.requestApprovalForDraft({
      draftId: researcherDraft.draft.draftId,
      callerPrincipalId: 'user:researcher',
    });
    assert.equal(researcherApprove.ok, false);

    const ownerDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops'],
      subject: 'Owner Only',
      body: 'Restricted message.',
    });
    assert.equal(ownerDraft.ok, true);
    if (!ownerDraft.ok) return;

    const crossApprove = communicationOrchestrator.requestApprovalForDraft({
      draftId: ownerDraft.draft.draftId,
      callerPrincipalId: 'user:researcher',
    });
    assert.equal(crossApprove.ok, false);

    const unregDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: 'user:unknown_guest',
      providerId: 'local_notification_bus',
      recipients: ['ops'],
      subject: 'Intruder',
      body: 'Nope',
    });
    assert.equal(unregDraft.ok, false);
  });

  await test('9. REAL local_mailto_handoff and REAL local_notification_bus report honest delivery statuses', async () => {
    resetAll();

    // Real mailto handoff: never fabricates SENT_CONFIRMED
    const mailDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_mailto_handoff',
      recipients: ['alice@example.com'],
      subject: 'Manual Review Subject',
      body: 'Manual email handoff body.',
    });
    assert.equal(mailDraft.ok, true);
    if (!mailDraft.ok) return;

    const mailApp = communicationOrchestrator.requestApprovalForDraft({
      draftId: mailDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(mailApp.ok, true);
    if (!mailApp.ok) return;

    const mailRes = await communicationOrchestrator.sendApprovedDraft({
      draftId: mailDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: mailApp.approval.approvalId,
    });
    assert.equal(mailRes.ok, true);
    assert.equal(mailRes.deliveryStatus, 'HANDOFF_MANUAL');
    assert.equal(mailRes.deliveryRecord?.verifiedByProvider, false);
    assert.ok((mailRes.manualHandoffUri ?? '').startsWith('mailto:alice%40example.com?subject='));

    // Real internal messageBus notification
    let observedBusSummary = '';
    const unsub = messageBus.subscribe((ev) => {
      if (ev.toAgentId === 'herald') observedBusSummary = ev.summary;
    });

    const busDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['herald'],
      subject: 'Bus Dispatch',
      body: 'Internal delivery test',
    });
    assert.equal(busDraft.ok, true);
    if (!busDraft.ok) {
      unsub();
      return;
    }
    const busApp = communicationOrchestrator.requestApprovalForDraft({
      draftId: busDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(busApp.ok, true);
    if (!busApp.ok) {
      unsub();
      return;
    }
    const busRes = await communicationOrchestrator.sendApprovedDraft({
      draftId: busDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: busApp.approval.approvalId,
    });
    unsub();

    assert.equal(busRes.ok, true);
    assert.equal(busRes.deliveryStatus, 'SENT_CONFIRMED');
    assert.equal(busRes.deliveryRecord?.verifiedByProvider, true);
    assert.ok((busRes.deliveryRecord?.providerMessageId ?? '').startsWith('ntf_'));
    assert.ok(observedBusSummary.includes('Bus Dispatch'));
  });

  await test('10. REAL loopback HTTP webhook bridge handles 200 confirmed, 429 rate-limit, and 500 provider errors', async () => {
    resetAll();
    let mode: 'ok' | 'rate_limit' | 'server_error' = 'ok';
    const receivedPayloads: Array<{ subject: string; body: string; recipients: string[] }> = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        if (mode === 'rate_limit') {
          res.writeHead(429, { 'content-type': 'application/json' });
          res.end('{"error":"too many requests"}');
          return;
        }
        if (mode === 'server_error') {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end('{"error":"downstream failure"}');
          return;
        }
        receivedPayloads.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const url = `http://127.0.0.1:${addr.port}/comm`;

    try {
      const cfg = communicationProviderRegistry.configureWebhookBridge(url);
      assert.equal(cfg.ok, true);

      const dOk = communicationOrchestrator.prepareDraft({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        providerId: 'local_webhook_bridge',
        recipients: ['local-room'],
        subject: 'Webhook Ok',
        body: 'Loopback roundtrip message.',
      });
      assert.equal(dOk.ok, true);
      if (!dOk.ok) return;
      const appOk = communicationOrchestrator.requestApprovalForDraft({
        draftId: dOk.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      });
      assert.equal(appOk.ok, true);
      if (!appOk.ok) return;
      const resOk = await communicationOrchestrator.sendApprovedDraft({
        draftId: dOk.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        approvalId: appOk.approval.approvalId,
      });
      assert.equal(resOk.ok, true);
      assert.equal(resOk.deliveryStatus, 'SENT_CONFIRMED');
      assert.equal(receivedPayloads.length, 1);
      assert.equal(receivedPayloads[0].subject, 'Webhook Ok');

      // HTTP 429 rate-limit response from bridge
      mode = 'rate_limit';
      const d429 = communicationOrchestrator.prepareDraft({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        providerId: 'local_webhook_bridge',
        recipients: ['local-room'],
        subject: 'Webhook 429',
        body: 'Triggers 429',
      });
      assert.equal(d429.ok, true);
      if (!d429.ok) return;
      const app429 = communicationOrchestrator.requestApprovalForDraft({
        draftId: d429.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      });
      assert.equal(app429.ok, true);
      if (!app429.ok) return;
      const res429 = await communicationOrchestrator.sendApprovedDraft({
        draftId: d429.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        approvalId: app429.approval.approvalId,
      });
      assert.equal(res429.ok, false);
      assert.equal(res429.deliveryStatus, 'FAILED');
      assert.equal(res429.rateLimited, true);

      // HTTP 500 error from bridge
      mode = 'server_error';
      const d500 = communicationOrchestrator.prepareDraft({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        providerId: 'local_webhook_bridge',
        recipients: ['local-room'],
        subject: 'Webhook 500',
        body: 'Triggers 500',
      });
      assert.equal(d500.ok, true);
      if (!d500.ok) return;
      const app500 = communicationOrchestrator.requestApprovalForDraft({
        draftId: d500.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      });
      assert.equal(app500.ok, true);
      if (!app500.ok) return;
      const res500 = await communicationOrchestrator.sendApprovedDraft({
        draftId: d500.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        approvalId: app500.approval.approvalId,
      });
      assert.equal(res500.ok, false);
      assert.equal(res500.deliveryStatus, 'FAILED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  await test('11. MOCKED provider adapter verifies delivery receipt polling, failure reporting, and authorized history sync', async () => {
    resetAll();
    let shouldFail = false;

    const mockedProvider: CommunicationProviderAdapter = {
      providerId: 'mock_provider_test',
      displayName: 'Mocked Email/Message Adapter (Test Only)',
      channel: 'email',
      state: 'CONNECTED',
      capabilities: {
        supportsDraft: true,
        supportsSend: true,
        supportsHistory: true,
        supportsDeliveryReceipts: true,
        supportsAttachments: true,
        supportsTemplates: true,
        isRealProvider: false,
      },
      sendMessage: async (req: ProviderSendRequest) => {
        if (shouldFail) {
          return {
            ok: false,
            deliveryStatus: 'FAILED',
            error: 'Mocked upstream SMTP 550 rejection.',
            detail: 'Mocked delivery failure recorded.',
          };
        }
        return {
          ok: true,
          deliveryStatus: 'SENT_CONFIRMED',
          providerMessageId: `mock_msg_${req.draft.draftId}`,
          confirmedAt: Date.now(),
          detail: 'Mocked adapter confirmed message receipt.',
        };
      },
      checkDeliveryStatus: async (msgId: string) => ({
        ok: true,
        confirmed: msgId.startsWith('mock_msg_'),
        statusLabel: 'MOCK_DELIVERED',
        checkedAt: Date.now(),
      }),
      fetchHistory: async () => ({
        ok: true,
        items: [
          {
            providerMessageId: 'mock_hist_1',
            direction: 'inbound',
            participants: ['alice@example.com'],
            subject: 'Mocked Inbound Thread',
            snippet: 'Received confirmation.',
            timestamp: Date.now(),
          },
        ],
      }),
    };
    communicationProviderRegistry.registerCustomAdapter(mockedProvider);

    const dOk = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'mock_provider_test',
      recipients: ['alice@example.com'],
      subject: 'Mocked Confirm',
      body: 'Body ok',
    });
    assert.equal(dOk.ok, true);
    if (!dOk.ok) return;
    const appOk = communicationOrchestrator.requestApprovalForDraft({
      draftId: dOk.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(appOk.ok, true);
    if (!appOk.ok) return;

    const sendOk = await communicationOrchestrator.sendApprovedDraft({
      draftId: dOk.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: appOk.approval.approvalId,
    });
    assert.equal(sendOk.ok, true);
    assert.equal(sendOk.deliveryStatus, 'SENT_CONFIRMED');

    const polled = await deliveryVerificationEngine.verifyWithProvider(dOk.draft.draftId, mockedProvider);
    assert.ok(polled);
    assert.equal(polled.verifiedByProvider, true);
    assert.match(polled.detail, /MOCK_DELIVERED/);

    // Mocked failure
    shouldFail = true;
    const dFail = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'mock_provider_test',
      recipients: ['bounce@example.com'],
      subject: 'Mocked Bounce',
      body: 'Body bounce',
    });
    assert.equal(dFail.ok, true);
    if (!dFail.ok) return;
    const appFail = communicationOrchestrator.requestApprovalForDraft({
      draftId: dFail.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(appFail.ok, true);
    if (!appFail.ok) return;

    const sendFail = await communicationOrchestrator.sendApprovedDraft({
      draftId: dFail.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: appFail.approval.approvalId,
    });
    assert.equal(sendFail.ok, false);
    assert.equal(sendFail.deliveryStatus, 'FAILED');

    const syncOk = await communicationHistoryManager.syncFromProvider({
      providerId: 'mock_provider_test',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(syncOk.ok, true);
    if (syncOk.ok) assert.equal(syncOk.synced.length, 1);

    const syncUnsupported = await communicationHistoryManager.syncFromProvider({
      providerId: 'local_mailto_handoff',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(syncUnsupported.ok, false);
  });

  await test('12. enforces local anti-burst rate limit and unsupported social platform manual handoff', async () => {
    resetAll();
    const t0 = Date.now();

    for (let i = 0; i < MAX_SENDS_PER_WINDOW; i += 1) {
      const d = communicationOrchestrator.prepareDraft({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        providerId: 'local_notification_bus',
        recipients: ['ops-bus'],
        subject: `Rate Window ${i}`,
        body: `Unique body payload #${i}`,
      });
      assert.equal(d.ok, true);
      if (!d.ok) return;
      const app = communicationOrchestrator.requestApprovalForDraft({
        draftId: d.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      });
      assert.equal(app.ok, true);
      if (!app.ok) return;
      const r = await communicationOrchestrator.sendApprovedDraft({
        draftId: d.draft.draftId,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        approvalId: app.approval.approvalId,
        now: t0 + i * 100,
      });
      assert.equal(r.ok, true);
    }

    const overflowDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops-bus'],
      subject: 'Rate Overflow',
      body: 'Should trigger local rate limit',
    });
    assert.equal(overflowDraft.ok, true);
    if (!overflowDraft.ok) return;
    const overflowApp = communicationOrchestrator.requestApprovalForDraft({
      draftId: overflowDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(overflowApp.ok, true);
    if (!overflowApp.ok) return;
    const overflowRes = await communicationOrchestrator.sendApprovedDraft({
      draftId: overflowDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: overflowApp.approval.approvalId,
      now: t0 + 1000,
    });
    assert.equal(overflowRes.ok, false);
    assert.equal(overflowRes.rateLimited, true);
    assert.equal(overflowRes.deliveryStatus, 'BLOCKED');

    // Reset rate limit window and verify unsupported social manual handoff
    resetAll();
    const igDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'instagram_dm',
      recipients: ['@design_team'],
      subject: 'Instagram Outreach',
      body: 'Prepared locally for manual copy/paste.',
    });
    assert.equal(igDraft.ok, true);
    if (!igDraft.ok) return;
    const igApp = communicationOrchestrator.requestApprovalForDraft({
      draftId: igDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(igApp.ok, true);
    if (!igApp.ok) return;
    const igRes = await communicationOrchestrator.sendApprovedDraft({
      draftId: igDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: igApp.approval.approvalId,
    });
    assert.equal(igRes.ok, false);
    assert.equal(igRes.deliveryStatus, 'HANDOFF_MANUAL');
    assert.match(igRes.error ?? '', /unsupported/i);
  });

  await test('13. notification engine dispatches scheduled reminders deterministically and supports acknowledgement', () => {
    resetAll();
    const futureTs = Date.now() + 60_000;
    const imm = notificationEngine.createNotification({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Immediate Alert',
      body: 'Ready now',
      level: 'info',
    });
    const rem = notificationEngine.createNotification({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Future Reminder',
      body: 'Check delivery log',
      level: 'warning',
      scheduledFor: futureTs,
    });
    assert.equal(imm.ok && rem.ok, true);
    if (!imm.ok || !rem.ok) return;

    assert.equal(imm.item.dispatched, true);
    assert.equal(rem.item.dispatched, false);

    assert.equal(notificationEngine.processDueReminders(futureTs - 1000).length, 0);
    const due = notificationEngine.processDueReminders(futureTs + 1000);
    assert.equal(due.length, 1);
    assert.equal(due[0].dispatched, true);

    assert.equal(notificationEngine.acknowledge(imm.item.notificationId), true);
    const stored = notificationEngine.list(LOCAL_OWNER_PRINCIPAL_ID).find(
      (n) => n.notificationId === imm.item.notificationId
    );
    assert.equal(stored?.acknowledged, true);
  });

  await test('14. redacts sensitive tokens, scripts, and secrets across draft previews, history, and security audit logs', async () => {
    resetAll();
    const secretDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['sec-channel'],
      subject: 'Token Check Authorization: Bearer super_secret_token_999',
      body: 'Payload sk-live-secret1234567890abcd and <script>alert(1)</script> sanitized.',
    });
    assert.equal(secretDraft.ok, true);
    if (!secretDraft.ok) return;

    assert.equal(secretDraft.draft.body.includes('<script>'), false);
    assert.equal(secretDraft.draft.body.includes('sk-live-secret1234567890abcd'), false);
    assert.equal(secretDraft.draft.subject.includes('super_secret_token_999'), false);

    communicationAuditEngine.record({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      agentId: 'friday',
      action: 'redaction_probe',
      providerId: 'local_notification_bus',
      target: 'Bearer audit_secret_xyz123',
      outcome: 'allowed',
      detail: 'Detail with token=my_private_secret_value_888',
    });

    const latestAudit = communicationAuditEngine.list(1)[0];
    assert.equal(latestAudit.target.includes('audit_secret_xyz123'), false);
    assert.equal(latestAudit.detail.includes('my_private_secret_value_888'), false);
  });

  await test('15. HULK emergency stop immediately halts drafts, approvals, sends, and notifications while preserving 21-agent isolation', async () => {
    resetAll();
    const preDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops'],
      subject: 'Before HULK',
      body: 'Created before stop.',
    });
    assert.equal(preDraft.ok, true);
    if (!preDraft.ok) return;

    const preApp = communicationOrchestrator.requestApprovalForDraft({
      draftId: preDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(preApp.ok, true);
    if (!preApp.ok) return;

    communicationOrchestrator.triggerEmergencyStop('Phase 37 safety drill');
    assert.equal(communicationOrchestrator.isEmergencyStopped(), true);

    const blockedDraft = communicationOrchestrator.prepareDraft({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'local_notification_bus',
      recipients: ['ops'],
      subject: 'During HULK',
      body: 'Must fail',
    });
    assert.equal(blockedDraft.ok, false);

    const blockedApproval = communicationOrchestrator.requestApprovalForDraft({
      draftId: preDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(blockedApproval.ok, false);

    const haltedSend = await communicationOrchestrator.sendApprovedDraft({
      draftId: preDraft.draft.draftId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: preApp.approval.approvalId,
    });
    assert.equal(haltedSend.ok, false);
    assert.equal(haltedSend.haltedByEmergencyStop, true);
    assert.equal(haltedSend.deliveryStatus, 'BLOCKED');
    assert.equal(haltedSend.agentAssignments.length, UNIVERSAL_AGENT_ROSTER.length);
    assert.equal(UNIVERSAL_AGENT_ROSTER.length, 21);
    assert.ok(haltedSend.agentAssignments.every((a) => a.role.includes('[isolated=true]')));

    const haltedNotif = notificationEngine.createNotification({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Blocked',
      body: 'Blocked during HULK stop',
    });
    assert.equal(haltedNotif.ok, false);
  });

  if (process.exitCode && process.exitCode !== 0) {
    console.error(`\nPhase 37 tests finished with failures. Passed: ${passed}/15`);
    process.exit(1);
  }
  console.log(`\nALL PHASE 37 TESTS PASSED: ${passed}/15`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
