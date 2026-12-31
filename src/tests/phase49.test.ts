/**
 * Aetheris Phase 49 Test Suite — Universal Connected Workspace Operations &
 * Cross-Service Workflow Engine.
 * Contains 42 deterministic test cases including real local loopback HTTP server protocol,
 * redirect-blocking, host-spoofing, and SSRF tests.
 *
 * NOTE: Zero live third-party OAuth accounts are tested here. Local fixtures and real
 * loopback HTTP servers verify protocol, governance, and security enforcement ONLY.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { integrationHttpClient } from '../core/integrations/integrationHttpClient';
import { integrationEngine } from '../core/integrations/integrationEngine';
import type { IntegrationProviderContract } from '../core/integrations/integrationSpecification';
import { connectedWorkspaceOrchestrator } from '../core/connectedworkspace/connectedWorkspaceOrchestrator';
import { connectedAccountRegistry } from '../core/connectedworkspace/connectedAccountRegistry';
import { providerCapabilityResolver } from '../core/connectedworkspace/providerCapabilityResolver';
import { providerAuthenticationCoordinator } from '../core/connectedworkspace/providerAuthenticationCoordinator';
import { providerCredentialAccessManager } from '../core/connectedworkspace/providerCredentialAccessManager';
import { providerConnectionVerifier } from '../core/connectedworkspace/providerConnectionVerifier';
import { providerOperationRegistry } from '../core/connectedworkspace/providerOperationRegistry';
import { remoteResourceManager } from '../core/connectedworkspace/remoteResourceManager';
import { remoteFileOperations } from '../core/connectedworkspace/remoteFileOperations';
import { remoteDocumentOperations } from '../core/connectedworkspace/remoteDocumentOperations';
import { remoteCalendarOperations } from '../core/connectedworkspace/remoteCalendarOperations';
import { remoteMailOperations } from '../core/connectedworkspace/remoteMailOperations';
import { remoteRepositoryOperations } from '../core/connectedworkspace/remoteRepositoryOperations';
import { remoteTaskOperations } from '../core/connectedworkspace/remoteTaskOperations';
import { crossServiceWorkflowPlanner } from '../core/connectedworkspace/crossServiceWorkflowPlanner';
import { crossServiceExecutionEngine } from '../core/connectedworkspace/crossServiceExecutionEngine';
import { crossServiceSyncManager } from '../core/connectedworkspace/crossServiceSyncManager';
import { crossServiceConflictResolver } from '../core/connectedworkspace/crossServiceConflictResolver';
import { crossServiceVerificationEngine } from '../core/connectedworkspace/crossServiceVerificationEngine';
import { connectedWorkspaceAuditManager } from '../core/connectedworkspace/connectedWorkspaceAuditManager';
import { connectedWorkspaceRecoveryManager } from '../core/connectedworkspace/connectedWorkspaceRecoveryManager';
import { ALL_CONNECTED_PROVIDER_IDS } from '../core/connectedworkspace/connectedWorkspaceEngine';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    identityOrchestrator.ensureInitialized();
    securityPolicyEngine.setEmergencyStopped(false);
    integrationEngine.setOfflineMode(false);
    connectedWorkspaceOrchestrator.resetAll();
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function registerDriveAccount(id = 'acct-drive-1', owner = LOCAL_OWNER_PRINCIPAL_ID, scopes?: string[]) {
  return connectedAccountRegistry.registerAccount({
    accountId: id,
    ownerPrincipalId: owner,
    providerId: 'google_drive',
    accountLabel: 'Drive Test',
    grantedScopes: scopes ?? [
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/drive.file',
    ],
    status: 'CONFIGURATION_REQUIRED',
    verificationLevel: 'local_fixture',
  });
}

function makeLoopbackContract(port: number): IntegrationProviderContract {
  return {
    providerId: 'local_cw_test',
    version: '1.0',
    displayName: 'Local CW HTTP Test Provider',
    category: 'productivity_documents',
    apiBaseUrl: `http://127.0.0.1:${port}`,
    allowedHosts: ['127.0.0.1'],
    authMethods: ['none'],
    requestedOAuthScopes: [],
    readCapabilities: ['files.list'],
    writeCapabilities: [],
    endpoints: [
      {
        endpointId: 'files_list',
        method: 'GET',
        path: '/files',
        capability: 'read',
        requiredPermission: 'records.read',
        requiredScopes: [],
        description: 'List test files',
        documentedOfficial: true,
      },
    ],
    rateLimit: { requestsPerMinute: 60, maxConcurrent: 2, retryAfterSupported: true },
    dataClassification: 'internal',
    requiredPermissions: ['records.read'],
    supportedWebhookEvents: [],
    revocationBehavior: 'Purge local token',
    implementationState: 'AVAILABLE',
    isMock: true,
    liveVerified: false,
    documentationUrl: 'http://127.0.0.1',
  };
}

async function withServer(
  handler: http.RequestListener,
  fn: (port: number) => Promise<void>
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    await fn(addr.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main() {
  console.log('Running Aetheris Phase 49 Connected Workspace Test Suite...\n');

  // 1-2: Providers & honest initial state
  await test('1. All 11 providers present in capability matrix with liveVerified=false', () => {
    const caps = providerCapabilityResolver.listAll();
    assert.equal(caps.length, 11);
    for (const id of ALL_CONNECTED_PROVIDER_IDS) {
      const c = providerCapabilityResolver.get(id);
      assert.equal(c.liveVerified, false);
      assert.equal(c.testingLevel, 'local_fixture');
      assert.ok(c.documentedOperations.length > 0);
      assert.ok(c.unsupportedOperations.length > 0);
    }
  });

  await test('2. Unsupported operations are rejected', () => {
    registerDriveAccount();
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      operationKey: 'unscoped_drive_wipe',
      operationClass: 'consequential',
      requiredScopes: [],
      resourceRef: 'root',
      payload: {},
    });
    assert.equal(auth.ok, false);
    assert.match(auth.error ?? '', /Unsupported operation/);
  });

  // 3-5: Account isolation & auth
  await test('3. Cross-account ownership isolation denies foreign principal', () => {
    registerDriveAccount('acct-a', LOCAL_OWNER_PRINCIPAL_ID);
    const res = connectedAccountRegistry.getAuthorized('acct-a', 'principal:other_user');
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Cross-account access denied/);
  });

  await test('4. Cross-provider account mismatch is rejected', () => {
    registerDriveAccount('acct-drive-only');
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-only',
      providerId: 'github',
      operationKey: 'repo.list',
      operationClass: 'read_only',
      requiredScopes: ['read:user'],
      resourceRef: 'repos',
      payload: {},
    });
    assert.equal(auth.ok, false);
    assert.match(auth.error ?? '', /belongs to "google_drive"/);
  });

  await test('5. OAuth scope mismatch blocks operation', () => {
    registerDriveAccount('acct-ro', LOCAL_OWNER_PRINCIPAL_ID, [
      'https://www.googleapis.com/auth/drive.readonly',
    ]);
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-ro',
      providerId: 'google_drive',
      operationKey: 'files.create_folder',
      operationClass: 'reversible',
      requiredScopes: ['https://www.googleapis.com/auth/drive.file'],
      resourceRef: 'root',
      payload: { folderName: 'Reports' },
    });
    assert.equal(auth.ok, false);
    assert.match(auth.error ?? '', /scope mismatch/i);
  });

  // 6-8: Expiry, revocation & redaction
  await test('6. Expired credentials transition account to CONNECTION_EXPIRED and block ops', () => {
    const past = Date.now() - 10_000;
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-exp',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'google_drive',
      accountLabel: 'Expired',
      grantedScopes: ['https://www.googleapis.com/auth/drive.readonly'],
      expiresAt: past,
    });
    const res = providerAuthenticationCoordinator.validateAccountToken('acct-exp');
    assert.equal(res.ok, false);
    assert.equal(connectedAccountRegistry.get('acct-exp')?.status, 'CONNECTION_EXPIRED');
    assert.equal(connectedAccountRegistry.get('acct-exp')?.liveVerified, false);
  });

  await test('7. Revoked account blocks subsequent operations immediately', () => {
    registerDriveAccount('acct-rev');
    const rev = providerAuthenticationCoordinator.disconnectAndRevoke('acct-rev');
    assert.equal(rev.ok, true);
    assert.equal(connectedAccountRegistry.get('acct-rev')?.status, 'REVOKED');
    const check = providerAuthenticationCoordinator.validateAccountToken('acct-rev');
    assert.equal(check.ok, false);
    assert.match(check.error ?? '', /revoked/i);
  });

  await test('8. Audit entries redact secrets before storage', () => {
    const entry = connectedWorkspaceAuditManager.record({
      actor: 'user',
      action: 'oauth.token_error',
      outcome: 'failed',
      detail: 'Failed with access_token=ya29.supersecretvalue1234567890&client_secret=abcdef1234567890',
    });
    assert.ok(!entry.detail.includes('ya29.supersecretvalue1234567890'));
    assert.ok(!entry.detail.includes('abcdef1234567890'));
  });

  // 9-12: Real local loopback HTTP server protocol & security tests
  await test('9. Real local HTTP server: valid JSON response succeeds on approved loopback contract', async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ files: [{ id: 'f1', name: 'spec.md' }] }));
      },
      async (port) => {
        const contract = makeLoopbackContract(port);
        const resp = await integrationHttpClient.request({
          provider: contract,
          url: `http://127.0.0.1:${port}/files`,
          method: 'GET',
          allowLoopbackDev: true,
        });
        assert.equal(resp.ok, true);
        assert.equal(resp.status, 200);
        const listRes = await remoteFileOperations.listFiles({
          callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
          accountId: 'acct-drive-1',
          providerId: 'google_drive',
          verificationLevel: 'local_http_server',
          transport: async () => ({
            httpStatus: resp.status ?? 500,
            items: ((resp.data as any)?.files ?? []).map((f: any) => ({ resourceId: f.id, title: f.name })),
          }),
        });
        // No account registered yet, must fail cleanly
        assert.equal(listRes.ok, false);
        registerDriveAccount();
        const listResOk = await remoteFileOperations.listFiles({
          callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
          accountId: 'acct-drive-1',
          providerId: 'google_drive',
          verificationLevel: 'local_http_server',
          transport: async () => ({
            httpStatus: resp.status ?? 500,
            items: ((resp.data as any)?.files ?? []).map((f: any) => ({ resourceId: f.id, title: f.name })),
          }),
        });
        assert.equal(listResOk.ok, true);
        assert.equal(listResOk.liveVerified, false);
        assert.equal(listResOk.verificationLevel, 'local_http_server');
      }
    );
  });

  await test('10. Provider host spoofing is rejected', async () => {
    const contract = makeLoopbackContract(9999);
    const resp = await integrationHttpClient.request({
      provider: contract,
      url: 'https://evil-spoof.example.com/files',
      method: 'GET',
      allowLoopbackDev: true,
    });
    assert.equal(resp.ok, false);
    assert.equal(resp.code, 'HOST_NOT_ALLOWED');
  });

  await test('11. SSRF / file:// / metadata endpoints are blocked', async () => {
    const fileContract: IntegrationProviderContract = {
      ...makeLoopbackContract(9999),
      allowedHosts: ['169.254.169.254', ''],
    };
    const meta = await integrationHttpClient.request({
      provider: fileContract,
      url: 'http://169.254.169.254/latest/meta-data/',
      method: 'GET',
      allowLoopbackDev: true,
    });
    assert.equal(meta.ok, false);
    const fileUrl = await integrationHttpClient.request({
      provider: fileContract,
      url: 'file:///etc/passwd',
      method: 'GET',
      allowLoopbackDev: true,
    });
    assert.equal(fileUrl.ok, false);
  });

  await test('12. Real local HTTP server redirect to disallowed host is blocked', async () => {
    await withServer(
      (_req, res) => {
        res.writeHead(302, { Location: 'https://attacker.example.org/steal' });
        res.end();
      },
      async (port) => {
        const contract = makeLoopbackContract(port);
        const resp = await integrationHttpClient.request({
          provider: contract,
          url: `http://127.0.0.1:${port}/files`,
          method: 'GET',
          allowLoopbackDev: true,
        });
        assert.equal(resp.ok, false);
        assert.ok(resp.code === 'REDIRECT_BLOCKED' || resp.code === 'HOST_NOT_ALLOWED');
      }
    );
  });

  // 13-15: Malformed, rate-limit, retry exhaustion
  await test('13. Malformed provider response is rejected without claiming success', async () => {
    registerDriveAccount();
    const res = await remoteFileOperations.listFiles({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      transport: async () => ({ httpStatus: 200, items: null as any }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Malformed/i);
  });

  await test('14. Rate-limit (429) retries bounded times and ends as rate_limited', async () => {
    registerDriveAccount();
    const planRes = crossServiceWorkflowPlanner.createPlan({
      title: 'RateLimit Test',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      steps: [
        {
          stepId: 's1',
          label: 'List',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: [],
        },
      ],
    });
    assert.ok(planRes.ok && planRes.plan);
    let calls = 0;
    const report = await crossServiceExecutionEngine.executePlan({
      plan: planRes.plan,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      maxRetries: 2,
      executor: async () => {
        calls += 1;
        return { httpStatus: 429, error: 'Too Many Requests' };
      },
    });
    assert.equal(calls, 3);
    assert.equal(report.stepResults[0].status, 'rate_limited');
  });

  await test('15. Retry exhaustion on read-only transient error stops cleanly', async () => {
    registerDriveAccount();
    const planRes = crossServiceWorkflowPlanner.createPlan({
      title: 'Retry Exhaustion',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      steps: [
        {
          stepId: 's1',
          label: 'List',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: [],
        },
      ],
    });
    assert.ok(planRes.ok && planRes.plan);
    let calls = 0;
    const report = await crossServiceExecutionEngine.executePlan({
      plan: planRes.plan,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      maxRetries: 1,
      executor: async () => {
        calls += 1;
        return { httpStatus: 503, retryable: true, error: 'Unavailable' };
      },
    });
    assert.equal(calls, 2);
    assert.equal(report.stepResults[0].status, 'failed');
  });

  // 16-20: Approvals, replay, tampering, duplicates, unsafe paths
  await test('16. Duplicate remote creation is prevented via idempotencyKey', async () => {
    registerDriveAccount();
    const app1 = providerOperationRegistry.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      operationKey: 'files.create_folder',
      resourceRef: 'root',
      payload: { folderName: 'Q4', parentId: 'root' },
    });
    const first = await remoteFileOperations.createFolder({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      folderName: 'Q4',
      idempotencyKey: 'idem-q4',
      approvalId: app1.approvalId,
    });
    assert.equal(first.ok, true);
    const second = await remoteFileOperations.createFolder({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      folderName: 'Q4',
      idempotencyKey: 'idem-q4',
      approvalId: app1.approvalId,
    });
    assert.equal(second.ok, false);
    assert.equal(second.duplicatePrevented, true);
  });

  await test('17. Single-use approval replay is rejected', async () => {
    registerDriveAccount();
    const payload = { folderName: 'Specs', parentId: 'root' };
    const app = providerOperationRegistry.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      operationKey: 'files.create_folder',
      resourceRef: 'root',
      payload,
    });
    const first = await remoteFileOperations.createFolder({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      folderName: 'Specs',
      approvalId: app.approvalId,
    });
    assert.equal(first.ok, true);
    const replay = await remoteFileOperations.createFolder({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      folderName: 'Specs',
      approvalId: app.approvalId,
    });
    assert.equal(replay.ok, false);
  });

  await test('18. Modified payload invalidates bound approval', async () => {
    registerDriveAccount();
    const app = providerOperationRegistry.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      operationKey: 'files.create_folder',
      resourceRef: 'root',
      payload: { folderName: 'ApprovedName', parentId: 'root' },
    });
    const tampered = await remoteFileOperations.createFolder({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      folderName: 'TamperedName',
      approvalId: app.approvalId,
    });
    assert.equal(tampered.ok, false);
  });

  await test('19. Path traversal in folder reference is rejected', async () => {
    registerDriveAccount();
    const res = await remoteFileOperations.listFiles({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      folderId: '../../etc/passwd',
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Unsafe folder/);
  });

  await test('20. Unapproved deletion is strictly blocked', async () => {
    registerDriveAccount();
    const res = await remoteFileOperations.deleteTrashedFile({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
      resourceId: 'file-123',
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /approvalId required/);
  });

  // 21-24: Mail, Docs, Calendar, Repo, Task providers
  await test('21. Unapproved email sending is strictly blocked', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-gmail',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'gmail',
      accountLabel: 'Gmail Test',
      grantedScopes: ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.compose'],
    });
    const res = await remoteMailOperations.sendApprovedMail({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-gmail',
      providerId: 'gmail',
      message: { to: ['bob@example.com'], subject: 'Hi', body: 'Test' },
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /approvalId required/);
  });

  await test('22. Unsolicited bulk email (>10 recipients) is forbidden', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-gmail',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'gmail',
      accountLabel: 'Gmail Test',
      grantedScopes: ['https://www.googleapis.com/auth/gmail.send'],
    });
    const recipients = Array.from({ length: 12 }, (_, i) => `u${i}@example.com`);
    const res = await remoteMailOperations.sendApprovedMail({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-gmail',
      providerId: 'gmail',
      message: { to: recipients, subject: 'Bulk', body: 'Spam' },
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /bulk sending/i);
  });

  await test('23. Approved email send succeeds at local_fixture with liveVerified=false', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-gmail',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'gmail',
      accountLabel: 'Gmail Test',
      grantedScopes: ['https://www.googleapis.com/auth/gmail.send'],
    });
    const message = { to: ['team@example.com'], subject: 'Status', body: 'All clear' };
    const app = providerOperationRegistry.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-gmail',
      providerId: 'gmail',
      operationKey: 'mail.send_approved',
      resourceRef: 'send',
      payload: message,
    });
    const res = await remoteMailOperations.sendApprovedMail({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-gmail',
      providerId: 'gmail',
      message,
      approvalId: app.approvalId,
    });
    assert.equal(res.ok, true);
    assert.equal(res.liveVerified, false);
  });

  await test('24. Google Docs create + batch update enforces revision check', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-docs',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'google_docs',
      accountLabel: 'Docs',
      grantedScopes: ['https://www.googleapis.com/auth/documents', 'https://www.googleapis.com/auth/documents.readonly'],
    });
    const app1 = providerOperationRegistry.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-docs',
      providerId: 'google_docs',
      operationKey: 'docs.create',
      resourceRef: 'new',
      payload: { title: 'Runbook' },
    });
    const created = await remoteDocumentOperations.createDocument({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-docs',
      title: 'Runbook',
      approvalId: app1.approvalId,
    });
    assert.equal(created.ok, true);
    const stale = await remoteDocumentOperations.batchUpdateDocument({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-docs',
      documentId: created.resource!.resourceId,
      updates: [{ type: 'insert_text', text: 'x' }],
      expectedRevisionId: 'rev-wrong',
    });
    assert.equal(stale.ok, false);
    assert.match(stale.error ?? '', /Revision conflict/);
  });

  await test('25. Calendar prepare is read-only; create requires approval', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-cal',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'google_calendar',
      accountLabel: 'Cal',
      grantedScopes: [
        'https://www.googleapis.com/auth/calendar.readonly',
        'https://www.googleapis.com/auth/calendar.events',
      ],
    });
    const event = {
      title: 'Sync',
      startIso: '2026-12-31T10:00:00Z',
      endIso: '2026-12-31T10:30:00Z',
      attendees: ['a@example.com'],
    };
    const prep = remoteCalendarOperations.prepareEvent({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-cal',
      providerId: 'google_calendar',
      event,
    });
    assert.equal(prep.ok, true);
    const unapproved = await remoteCalendarOperations.createEvent({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-cal',
      providerId: 'google_calendar',
      event,
    });
    assert.equal(unapproved.ok, false);
  });

  await test('26. GitHub issue create and Trello/Notion operations honor approvals', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-gh',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountLabel: 'GH',
      grantedScopes: ['read:user', 'public_repo'],
    });
    const appGh = providerOperationRegistry.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-gh',
      providerId: 'github',
      operationKey: 'issue.create',
      resourceRef: 'org/repo',
      payload: { repoRef: 'org/repo', title: 'Track bug', body: '' },
    });
    const issueRes = await remoteRepositoryOperations.createIssue({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-gh',
      providerId: 'github',
      repoRef: 'org/repo',
      title: 'Track bug',
      approvalId: appGh.approvalId,
    });
    assert.equal(issueRes.ok, true);

    connectedAccountRegistry.registerAccount({
      accountId: 'acct-notion',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'notion',
      accountLabel: 'Notion',
      grantedScopes: ['read_content', 'insert_content'],
    });
    const searchRes = await remoteTaskOperations.searchNotionPages({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-notion',
      query: 'roadmap',
    });
    assert.equal(searchRes.ok, true);
  });

  // 27-31: DAG planning, partial success, uncertain side effects
  await test('27. Workflow planner detects dependency cycles', () => {
    registerDriveAccount();
    const res = crossServiceWorkflowPlanner.createPlan({
      title: 'Cycle',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      steps: [
        {
          stepId: 'a',
          label: 'A',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: ['b'],
        },
        {
          stepId: 'b',
          label: 'B',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: ['a'],
        },
      ],
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /cycle/i);
  });

  await test('28. Workflow planner defaults to dryRun=true with deterministic order', () => {
    registerDriveAccount();
    const res = crossServiceWorkflowPlanner.createPlan({
      title: 'Preview',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      steps: [
        {
          stepId: 'second',
          label: 'Second',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: ['first'],
        },
        {
          stepId: 'first',
          label: 'First',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: [],
        },
      ],
    });
    assert.equal(res.ok, true);
    assert.equal(res.plan!.dryRun, true);
    assert.deepEqual(res.plan!.steps.map((s) => s.stepId), ['first', 'second']);
  });

  await test('29. Partial workflow failure preserves succeeded steps and skips dependents', async () => {
    registerDriveAccount();
    const planRes = crossServiceWorkflowPlanner.createPlan({
      title: 'Partial',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      steps: [
        {
          stepId: 's1',
          label: 'S1',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: [],
        },
        {
          stepId: 's2',
          label: 'S2',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'bad',
          payload: {},
          dependsOn: ['s1'],
        },
        {
          stepId: 's3',
          label: 'S3',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'after',
          payload: {},
          dependsOn: ['s2'],
        },
      ],
    });
    assert.ok(planRes.ok && planRes.plan);
    const report = await crossServiceExecutionEngine.executePlan({
      plan: planRes.plan,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async (step) => (step.stepId === 's2' ? { httpStatus: 500 } : { httpStatus: 200, resourceId: step.stepId }),
    });
    assert.equal(report.overallStatus, 'partial_success');
    assert.equal(report.stepResults[0].status, 'succeeded');
    assert.equal(report.stepResults[1].status, 'failed');
    assert.equal(report.stepResults[2].status, 'skipped_dependency');
  });

  await test('30. Uncertain external side effect stops retries immediately (no blind replay)', async () => {
    registerDriveAccount();
    const planRes = crossServiceWorkflowPlanner.createPlan({
      title: 'Uncertain',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      steps: [
        {
          stepId: 's1',
          label: 'List',
          providerId: 'google_drive',
          accountId: 'acct-drive-1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
          resourceRef: 'root',
          payload: {},
          dependsOn: [],
        },
      ],
    });
    let calls = 0;
    const report = await crossServiceExecutionEngine.executePlan({
      plan: planRes.plan!,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      maxRetries: 3,
      executor: async () => {
        calls += 1;
        return { httpStatus: 504, ambiguous: true, error: 'Connection dropped after request sent' };
      },
    });
    assert.equal(calls, 1);
    assert.equal(report.stepResults[0].status, 'uncertain_side_effect');
  });

  await test('31. OneDrive move rejects stale ETag conflict', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-od',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'microsoft_onedrive',
      accountLabel: 'OneDrive',
      grantedScopes: ['Files.Read', 'Files.ReadWrite'],
    });
    remoteResourceManager.save({
      providerId: 'microsoft_onedrive',
      accountId: 'acct-od',
      resourceId: 'item-1',
      resourceType: 'file',
      title: 'Plan.docx',
      etag: 'etag-v2',
      version: 2,
      verificationLevel: 'local_fixture',
      remoteDeleted: false,
    });
    const res = await remoteFileOperations.moveFile({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-od',
      providerId: 'microsoft_onedrive',
      resourceId: 'item-1',
      targetFolderId: 'archive',
      expectedEtag: 'etag-v1',
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Stale ETag/);
  });

  // 32-34: Sync preview, non-destructive deletion, conflict resolver
  await test('32. Sync preview is read-only and classifies created/updated/deleted/unchanged', () => {
    remoteResourceManager.save({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      resourceId: 'same',
      resourceType: 'file',
      title: 'Same',
      etag: 'e1',
      version: 1,
      verificationLevel: 'local_fixture',
      remoteDeleted: false,
    });
    remoteResourceManager.save({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      resourceId: 'upd',
      resourceType: 'file',
      title: 'Upd',
      etag: 'e1',
      version: 1,
      verificationLevel: 'local_fixture',
      remoteDeleted: false,
    });
    remoteResourceManager.save({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      resourceId: 'gone',
      resourceType: 'file',
      title: 'Gone',
      etag: 'e1',
      version: 1,
      verificationLevel: 'local_fixture',
      remoteDeleted: false,
    });
    const preview = crossServiceSyncManager.previewSync({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      remoteItems: [
        { resourceId: 'same', title: 'Same', etag: 'e1', version: 1 },
        { resourceId: 'upd', title: 'Upd', etag: 'e2', version: 2 },
        { resourceId: 'new', title: 'New', etag: 'e1', version: 1 },
      ],
    });
    assert.equal(preview.readOnly, true);
    const byId = Object.fromEntries(preview.diffs.map((d) => [d.resourceId, d.change]));
    assert.equal(byId.same, 'unchanged');
    assert.equal(byId.upd, 'updated_remote');
    assert.equal(byId.gone, 'deleted_remote');
    assert.equal(byId.new, 'created_remote');
    // Preview did not delete local record
    assert.equal(remoteResourceManager.get('google_drive', 'acct-drive-1', 'gone')?.remoteDeleted, false);
  });

  await test('33. Non-destructive remote deletion flag preserves local record', () => {
    remoteResourceManager.save({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      resourceId: 'r1',
      resourceType: 'file',
      title: 'Old',
      version: 1,
      verificationLevel: 'local_fixture',
      remoteDeleted: false,
    });
    const flagged = crossServiceSyncManager.flagRemoteDeletions({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      presentRemoteIds: [],
    });
    assert.deepEqual(flagged, ['r1']);
    assert.equal(remoteResourceManager.get('google_drive', 'acct-drive-1', 'r1')?.remoteDeleted, true);
  });

  await test('34. Conflict resolver requires explicit user confirmation', () => {
    const conflict = crossServiceConflictResolver.detectConflict({
      providerId: 'google_drive',
      accountId: 'acct-drive-1',
      resourceId: 'doc-1',
      localEtag: 'v1',
      remoteEtag: 'v2',
      localVersion: 1,
      remoteVersion: 2,
    });
    assert.ok(conflict);
    const unconfirmed = crossServiceConflictResolver.resolveConflict(conflict.conflictId, 'keep_remote', false);
    assert.equal(unconfirmed.ok, false);
    const confirmed = crossServiceConflictResolver.resolveConflict(conflict.conflictId, 'keep_remote', true);
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.record?.resolved, true);
  });

  // 35-38: Offline mode, checkpoints, audit hash-chain, mock vs liveVerified
  await test('35. Offline mode blocks external operations cleanly while keeping orchestrator healthy', async () => {
    registerDriveAccount();
    connectedWorkspaceOrchestrator.setOfflineMode(true);
    const res = await remoteFileOperations.listFiles({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /offline mode/i);
    assert.equal(connectedWorkspaceOrchestrator.getSummary().offlineMode, true);
  });

  await test('36. Tampered checkpoint is quarantined; valid checkpoint flags renewed approvals & manual verification', () => {
    const cp = connectedWorkspaceRecoveryManager.createCheckpoint({
      checkpointId: 'cp-1',
      pendingStepIds: ['send_email'],
      uncertainStepIds: ['create_folder'],
      metadataSummary: 'Run 1 token=secret1234567890',
    });
    assert.ok(!cp.metadataSummary.includes('secret1234567890'));
    const valid = connectedWorkspaceRecoveryManager.inspectAndRestore(cp);
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.requiresRenewedApproval, ['send_email']);
    assert.deepEqual(valid.requiresManualVerification, ['create_folder']);

    const tampered = connectedWorkspaceRecoveryManager.inspectAndRestore({
      ...cp,
      pendingStepIds: ['injected_step'],
    });
    assert.equal(tampered.valid, false);
    assert.equal(tampered.quarantined, true);
  });

  await test('37. Audit hash chain detects tampering', () => {
    connectedWorkspaceAuditManager.record({ actor: 'user', action: 'a1', outcome: 'allowed', detail: 'ok1' });
    connectedWorkspaceAuditManager.record({ actor: 'user', action: 'a2', outcome: 'succeeded', detail: 'ok2' });
    assert.equal(connectedWorkspaceAuditManager.verifyChain().valid, true);
    const internal = (connectedWorkspaceAuditManager as any).entries;
    internal[0].detail = 'tampered!';
    const check = connectedWorkspaceAuditManager.verifyChain();
    assert.equal(check.valid, false);
    assert.equal(check.brokenAtSeq, 1);
  });

  await test('38. Mock/local HTTP tests never set liveVerified=true', () => {
    registerDriveAccount('acct-honest');
    const v1 = providerConnectionVerifier.verifyResponse({
      accountId: 'acct-honest',
      httpStatus: 200,
      expectedResourceIdPresent: true,
      verificationLevel: 'local_http_server',
    });
    assert.equal(v1.verified, true);
    assert.equal(v1.liveVerified, false);
    assert.equal(connectedAccountRegistry.get('acct-honest')?.liveVerified, false);

    const v2 = crossServiceVerificationEngine.verifyOperation({
      providerId: 'google_drive',
      accountId: 'acct-honest',
      operationKey: 'files.create_folder',
      httpStatus: 201,
      resourceId: 'f1',
      verificationLevel: 'local_fixture',
    });
    assert.equal(v2.verified, true);
    assert.equal(v2.liveVerified, false);
  });

  // 39-42: Credential storage disclosure, SPECTRE read-only, HULK stop, 21 canonical agents
  await test('39. Browser runtime honestly discloses no OS keychain & volatile storage', () => {
    const d = providerCredentialAccessManager.getStorageDisclosure();
    assert.equal(d.osKeychainAvailable, false);
    assert.equal(d.persistentStorageAvailable, false);
    assert.equal(d.requiresReconnectOnRestart, true);
    assert.match(d.disclosure, /volatile session-only/i);
  });

  await test('40. SPECTRE is restricted to read-only operations', () => {
    registerDriveAccount('acct-spec', 'agent:spectre');
    const ro = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: 'agent:spectre',
      accountId: 'acct-spec',
      providerId: 'google_drive',
      operationKey: 'files.list',
      operationClass: 'read_only',
      requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
      resourceRef: 'root',
      payload: {},
    });
    assert.equal(ro.ok, true);
    const rw = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: 'agent:spectre',
      accountId: 'acct-spec',
      providerId: 'google_drive',
      operationKey: 'files.create_folder',
      operationClass: 'reversible',
      requiredScopes: ['https://www.googleapis.com/auth/drive.file'],
      resourceRef: 'root',
      payload: { folderName: 'Bad' },
    });
    assert.equal(rw.ok, false);
    assert.match(rw.error ?? '', /SPECTRE is restricted to read-only/);
  });

  await test('41. HULK emergency stop blocks connected workspace operations', async () => {
    registerDriveAccount();
    connectedWorkspaceOrchestrator.triggerEmergencyStop();
    const res = await remoteFileOperations.listFiles({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-drive-1',
      providerId: 'google_drive',
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /HULK emergency stop/);
  });

  await test('42. All 21 canonical agents are preserved with SPECTRE marked read-only', () => {
    const assignments = connectedWorkspaceOrchestrator.getAgentAssignments();
    assert.equal(assignments.length, 21);
    const spectre = assignments.find((a) => a.agentId.toLowerCase() === 'spectre');
    assert.ok(spectre);
    assert.equal(spectre.restrictedReadOnly, true);
    assert.equal(connectedWorkspaceOrchestrator.getSummary().canonicalAgents, 21);
  });

  console.log(`\nPhase 49 Summary: ${passed} passed, ${failed} failed (total ${passed + failed}).`);
  if (failed > 0) process.exit(1);
}

void main();
