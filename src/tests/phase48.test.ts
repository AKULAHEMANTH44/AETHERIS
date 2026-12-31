/**
 * Aetheris Phase 48 Test Suite — Universal External Service Integration, Secure OAuth
 * & API Connector Engine.
 * Covers 37 test cases including real local HTTP protocol/redirect/size/timeout/rate-limit tests,
 * OAuth PKCE S256, replay protection, credential redaction, payloadHash mismatch, webhook HMAC,
 * non-destructive sync, offline mode, mock-vs-real honesty, HULK stop, and 21-agent preservation.
 *
 * NOTE: Zero live third-party provider accounts are tested here; real local HTTP test servers
 * verify protocol and security enforcement.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { integrationOrchestrator } from '../core/integrations/integrationOrchestrator';
import { integrationEngine } from '../core/integrations/integrationEngine';
import { parseIntegrationIntent } from '../core/integrations/integrationIntentParser';
import { integrationRegistry } from '../core/integrations/integrationRegistry';
import { integrationHttpClient } from '../core/integrations/integrationHttpClient';
import { integrationAuthenticationManager } from '../core/integrations/integrationAuthenticationManager';
import { oauthAuthorizationManager } from '../core/integrations/oauthAuthorizationManager';
import { credentialVaultAdapter } from '../core/integrations/credentialVaultAdapter';
import { integrationPermissionManager } from '../core/integrations/integrationPermissionManager';
import { integrationScopeManager } from '../core/integrations/integrationScopeManager';
import { integrationRequestValidator } from '../core/integrations/integrationRequestValidator';
import { integrationRateLimitManager } from '../core/integrations/integrationRateLimitManager';
import { integrationWebhookManager } from '../core/integrations/integrationWebhookManager';
import { integrationEventProcessor } from '../core/integrations/integrationEventProcessor';
import { integrationDataMapper } from '../core/integrations/integrationDataMapper';
import { integrationErrorRecovery } from '../core/integrations/integrationErrorRecovery';
import { integrationAuditManager } from '../core/integrations/integrationAuditManager';
import { integrationRevocationManager } from '../core/integrations/integrationRevocationManager';
import type { IntegrationProviderContract } from '../core/integrations/integrationSpecification';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    identityOrchestrator.ensureInitialized();
    integrationOrchestrator.resetAll();
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function makeLoopbackProvider(port: number, isMock = true): IntegrationProviderContract {
  return {
    providerId: 'local_test_api',
    version: '1.0',
    displayName: 'Local Test HTTP Provider',
    category: 'development',
    apiBaseUrl: `http://127.0.0.1:${port}`,
    allowedHosts: ['127.0.0.1'],
    authMethods: ['api_key'],
    requestedOAuthScopes: ['read'],
    readCapabilities: ['items.list'],
    writeCapabilities: ['items.create'],
    endpoints: [
      { endpointId: 'list_items', method: 'GET', path: '/items', capability: 'read', requiredPermission: 'records.read', requiredScopes: [], description: 'List items', documentedOfficial: true },
      { endpointId: 'create_item', method: 'POST', path: '/items', capability: 'create', requiredPermission: 'records.create', requiredScopes: [], description: 'Create item', documentedOfficial: true },
    ],
    rateLimit: { requestsPerMinute: 60, maxConcurrent: 2, retryAfterSupported: true },
    dataClassification: 'internal',
    requiredPermissions: ['records.read', 'records.create'],
    supportedWebhookEvents: [],
    revocationBehavior: 'Purge local token',
    implementationState: 'AVAILABLE',
    isMock,
    liveVerified: false,
    documentationUrl: 'http://127.0.0.1',
  };
}

async function run() {
  console.log('Running Aetheris Phase 48 Integration Engine Tests...');

  // 1. Provider registration & built-in validation
  await test('1. Built-in providers register cleanly with honest CONFIGURATION_REQUIRED states', () => {
    const list = integrationRegistry.list();
    assert.ok(list.length >= 12);
    const gh = integrationRegistry.get('github')!;
    assert.equal(gh.implementationState, 'CONFIGURATION_REQUIRED');
    assert.equal(gh.liveVerified, false);
  });

  // 2. Duplicate provider rejection
  await test('2. Duplicate provider ID is rejected', () => {
    const gh = integrationRegistry.get('github')!;
    assert.equal(integrationRegistry.register(gh).ok, false);
  });

  // 3. Unsupported endpoint rejection
  await test('3. Undocumented/unsupported endpoint preview is rejected', () => {
    const res = integrationOrchestrator.buildExecutionPreview({
      providerId: 'github',
      accountId: LOCAL_OWNER_PRINCIPAL_ID,
      endpointId: 'nonexistent_delete_everything',
    });
    assert.equal(res.ok, false);
  });

  // 4. OAuth state validation
  await test('4. OAuth flow rejects unknown state and state replay', async () => {
    const started = await oauthAuthorizationManager.startAuthorizationFlow({
      providerId: 'google_drive',
      redirectUri: 'http://127.0.0.1:43127/oauth/callback',
      requestedScopes: ['https://www.googleapis.com/auth/drive.readonly'],
    });
    assert.equal(started.ok, true);
    const badState = await oauthAuthorizationManager.completeCallback({
      state: 'wrong_state',
      nonce: started.flow!.nonce,
      redirectUri: started.flow!.redirectUri,
      codeVerifier: started.flow!.codeVerifier,
    });
    assert.equal(badState.ok, false);
    const ok = await oauthAuthorizationManager.completeCallback({
      state: started.flow!.state,
      nonce: started.flow!.nonce,
      redirectUri: started.flow!.redirectUri,
      codeVerifier: started.flow!.codeVerifier,
    });
    assert.equal(ok.ok, true);
    const replay = await oauthAuthorizationManager.completeCallback({
      state: started.flow!.state,
      nonce: started.flow!.nonce,
      redirectUri: started.flow!.redirectUri,
      codeVerifier: started.flow!.codeVerifier,
    });
    assert.equal(replay.ok, false);
  });

  // 5. PKCE verification
  await test('5. PKCE S256 rejects mismatched code_verifier', async () => {
    const started = await oauthAuthorizationManager.startAuthorizationFlow({
      providerId: 'github',
      redirectUri: 'http://127.0.0.1:43127/oauth/callback',
      requestedScopes: ['read:user'],
    });
    const badVerifier = await oauthAuthorizationManager.completeCallback({
      state: started.flow!.state,
      nonce: started.flow!.nonce,
      redirectUri: started.flow!.redirectUri,
      codeVerifier: 'wrong_verifier_string_123456',
    });
    assert.equal(badVerifier.ok, false);
  });

  // 6. Redirect URI exact mismatch
  await test('6. OAuth rejects redirect URI mismatch', async () => {
    const started = await oauthAuthorizationManager.startAuthorizationFlow({
      providerId: 'google_calendar',
      redirectUri: 'http://127.0.0.1:43127/oauth/callback',
      requestedScopes: ['https://www.googleapis.com/auth/calendar.readonly'],
    });
    const mismatch = await oauthAuthorizationManager.completeCallback({
      state: started.flow!.state,
      nonce: started.flow!.nonce,
      redirectUri: 'http://127.0.0.1:43127/oauth/other',
      codeVerifier: started.flow!.codeVerifier,
    });
    assert.equal(mismatch.ok, false);
  });

  // 7. Nonce replay
  await test('7. OAuth rejects invalid nonce', async () => {
    const started = await oauthAuthorizationManager.startAuthorizationFlow({
      providerId: 'gmail',
      redirectUri: 'http://127.0.0.1:43127/oauth/callback',
      requestedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    });
    const badNonce = await oauthAuthorizationManager.completeCallback({
      state: started.flow!.state,
      nonce: 'tampered_nonce',
      redirectUri: started.flow!.redirectUri,
      codeVerifier: started.flow!.codeVerifier,
    });
    assert.equal(badNonce.ok, false);
  });

  // 8. Token expiration & rotation
  await test('8. Expired access tokens are rejected and rotation refreshes TTL', () => {
    const now = Date.now();
    const stored = integrationAuthenticationManager.storeCredentials({
      providerId: 'github',
      accountId: 'acct_1',
      authMethod: 'oauth2_pkce',
      accessToken: 'ghp_1234567890abcdef1234',
      scopes: ['read:user'],
      expiresInMs: 5_000,
      userConsentConfirmed: true,
      now,
    });
    assert.equal(stored.ok, true);
    assert.equal(integrationAuthenticationManager.getValidAccessToken('github', 'acct_1', now + 1000).ok, true);
    assert.equal(integrationAuthenticationManager.getValidAccessToken('github', 'acct_1', now + 6000).ok, false);
    assert.equal(
      integrationAuthenticationManager.rotateToken({
        providerId: 'github',
        accountId: 'acct_1',
        newAccessToken: 'ghp_rotatedtoken999999',
        expiresInMs: 10_000,
        now: now + 6000,
      }).ok,
      true
    );
    assert.equal(integrationAuthenticationManager.getValidAccessToken('github', 'acct_1', now + 8000).ok, true);
  });

  // 9. Token revocation
  await test('9. Revoked token is purged from vault and rejected immediately', () => {
    integrationAuthenticationManager.storeCredentials({
      providerId: 'gitlab',
      accountId: 'acct_2',
      authMethod: 'api_key',
      accessToken: 'glpat-abcdef123456789',
      scopes: ['read_api'],
      userConsentConfirmed: true,
    });
    integrationAuthenticationManager.revoke('gitlab', 'acct_2');
    assert.equal(integrationAuthenticationManager.getValidAccessToken('gitlab', 'acct_2').ok, false);
    assert.equal(credentialVaultAdapter.hasSecret('gitlab:acct_2'), false);
  });

  // 10. Credential redaction in audit log
  await test('10. Secrets and provider tokens are redacted in audit records', () => {
    integrationAuditManager.record({
      actor: 'user',
      providerId: 'github',
      action: 'test',
      outcome: 'allowed',
      detail: 'token=ghp_supersecret1234567890 and api_key=MYKEY12345',
    });
    const entry = integrationAuditManager.list(1)[0];
    assert.equal(entry.detail.includes('ghp_supersecret'), false);
    assert.equal(entry.detail.includes('MYKEY12345'), false);
    assert.equal(integrationAuditManager.verifyChain().valid, true);
  });

  // 11. Missing permissions & SPECTRE read-only enforcement
  await test('11. Missing approval and SPECTRE write attempts are rejected', () => {
    const noApproval = integrationPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'acct_1',
      operation: 'records.create',
      resource: 'github_create_issue',
      payloadHash: 'hash1',
    });
    assert.equal(noApproval.ok, false);
    const spectreWrite = integrationPermissionManager.authorize({
      callerPrincipalId: 'agent:spectre',
      providerId: 'github',
      accountId: 'acct_1',
      operation: 'records.create',
      resource: 'github_create_issue',
    });
    assert.equal(spectreWrite.ok, false);
  });

  // 12. Scope escalation rejection
  await test('12. Wildcard and undeclared OAuth scopes are rejected', () => {
    const gh = integrationRegistry.get('github')!;
    assert.equal(integrationScopeManager.validateRequestedScopes(gh, ['*']).ok, false);
    assert.equal(integrationScopeManager.validateRequestedScopes(gh, ['delete_repo_admin']).ok, false);
    assert.equal(integrationScopeManager.validateRequestedScopes(gh, ['read:user']).ok, true);
  });

  // 13. Expired and replayed approvals
  await test('13. Expired and replayed single-use approvals are blocked', () => {
    const now = Date.now();
    const app = integrationPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'acct_1',
      operation: 'records.create',
      resource: 'github_create_issue',
      payloadHash: 'h1',
      ttlMs: 1_000,
    });
    const exp = integrationPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'acct_1',
      operation: 'records.create',
      resource: 'github_create_issue',
      payloadHash: 'h1',
      approvalId: app.approvalId,
      now: now + 5_000,
    });
    assert.equal(exp.ok, false);

    const app2 = integrationPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'acct_1',
      operation: 'records.create',
      resource: 'github_create_issue',
      payloadHash: 'h2',
    });
    assert.equal(
      integrationPermissionManager.authorize({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        providerId: 'github',
        accountId: 'acct_1',
        operation: 'records.create',
        resource: 'github_create_issue',
        payloadHash: 'h2',
        approvalId: app2.approvalId,
      }).ok,
      true
    );
    assert.equal(
      integrationPermissionManager.authorize({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        providerId: 'github',
        accountId: 'acct_1',
        operation: 'records.create',
        resource: 'github_create_issue',
        payloadHash: 'h2',
        approvalId: app2.approvalId,
      }).ok,
      false
    );
  });

  // 14. Payload-hash mismatch
  await test('14. Payload modification after preview triggers payloadHash mismatch rejection', async () => {
    const prev = integrationOrchestrator.buildExecutionPreview({
      providerId: 'github',
      accountId: LOCAL_OWNER_PRINCIPAL_ID,
      endpointId: 'github_create_issue',
      payload: { title: 'Original' },
      pathParams: { owner: 'o', repo: 'r' },
    });
    assert.equal(prev.ok, true);
    const app = integrationPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'records.create',
      resource: 'github_create_issue',
      payloadHash: prev.preview!.payloadHash,
    });
    const tampered = await integrationOrchestrator.executeWithGovernance({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: prev.preview!,
      payload: { title: 'TAMPERED' },
      approvalId: app.approvalId,
    });
    assert.equal(tampered.ok, false);
    assert.ok((tampered.error ?? '').includes('Payload-hash mismatch'));
  });

  // 15. SSRF & private IP rejection
  await test('15. HTTP client blocks private/metadata SSRF hosts and unapproved hosts', async () => {
    const gh = integrationRegistry.get('github')!;
    const evilHost = await integrationHttpClient.validateUrl(gh, 'https://evil.example/api');
    assert.equal(evilHost.ok, false);
    assert.equal(evilHost.code, 'HOST_NOT_ALLOWED');
    const ssrf = await integrationHttpClient.validateUrl(
      { ...gh, allowedHosts: ['169.254.169.254'] },
      'https://169.254.169.254/latest/meta-data/'
    );
    assert.equal(ssrf.ok, false);
    assert.equal(ssrf.code, 'SSRF_BLOCKED');
  });

  // 16. Invalid TLS (plain HTTP) rejection
  await test('16. Non-HTTPS URL rejected for external provider', async () => {
    const gh = integrationRegistry.get('github')!;
    const res = await integrationHttpClient.validateUrl(gh, 'http://api.github.com/user');
    assert.equal(res.ok, false);
    assert.equal(res.code, 'INVALID_TLS');
  });

  // 17. Redirect revalidation against real local HTTP server
  await test('17. Real loopback HTTP server redirect to disallowed host is blocked', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(302, { Location: 'https://evil.example/steal' });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const prov = makeLoopbackProvider(port, true);
      const resp = await integrationHttpClient.request({
        provider: prov,
        url: `http://127.0.0.1:${port}/items`,
        method: 'GET',
        allowLoopbackDev: true,
      });
      assert.equal(resp.ok, false);
      assert.equal(resp.code, 'REDIRECT_BLOCKED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 18. Request size limit
  await test('18. Oversized request payload is rejected', async () => {
    const gh = integrationRegistry.get('github')!;
    const resp = await integrationHttpClient.request({
      provider: gh,
      url: 'https://api.github.com/user/repos',
      method: 'POST',
      body: { huge: 'x'.repeat(1_100_000) },
    });
    assert.equal(resp.ok, false);
    assert.equal(resp.code, 'SIZE_LIMIT');
  });

  // 19. Real loopback timeout handling
  await test('19. Real loopback HTTP server slow response triggers TIMEOUT', async () => {
    const server = http.createServer((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      }, 300);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const prov = makeLoopbackProvider(port, true);
      const resp = await integrationHttpClient.request({
        provider: prov,
        url: `http://127.0.0.1:${port}/items`,
        method: 'GET',
        allowLoopbackDev: true,
        timeoutMs: 60,
      });
      assert.equal(resp.ok, false);
      assert.equal(resp.code, 'TIMEOUT');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 20. Rate limit & concurrency limits
  await test('20. Rate limit manager blocks excessive requests and concurrency', () => {
    const spec = { requestsPerMinute: 2, maxConcurrent: 1, retryAfterSupported: true };
    assert.equal(integrationRateLimitManager.tryAcquire('p1', spec).allowed, true);
    assert.equal(integrationRateLimitManager.tryAcquire('p1', spec).allowed, false);
    integrationRateLimitManager.release('p1');
    assert.equal(integrationRateLimitManager.tryAcquire('p1', spec).allowed, true);
    integrationRateLimitManager.release('p1');
    assert.equal(integrationRateLimitManager.tryAcquire('p1', spec).allowed, false);
  });

  // 21. Retry limits & transient vs non-transient errors
  await test('21. Error recovery retries transient errors within ceiling and rejects permanent errors', () => {
    const r1 = integrationErrorRecovery.planRetry({ attempt: 0, statusCode: 429 });
    assert.equal(r1.shouldRetry, true);
    const capped = integrationErrorRecovery.planRetry({ attempt: 2, statusCode: 503 });
    assert.equal(capped.shouldRetry, false);
    const permanent = integrationErrorRecovery.planRetry({ attempt: 0, statusCode: 403 });
    assert.equal(permanent.shouldRetry, false);
  });

  // 22. Pagination cursor validation
  await test('22. Pagination validator rejects oversized or injected cursors', () => {
    assert.equal(integrationRequestValidator.validatePaginationCursor('cursor_page_2').ok, true);
    assert.equal(integrationRequestValidator.validatePaginationCursor('a'.repeat(600)).ok, false);
    assert.equal(integrationRequestValidator.validatePaginationCursor('bad\ncursor').ok, false);
  });

  // 23. Schema validation
  await test('23. Request validator enforces required schema fields and rejects path traversal', () => {
    assert.equal(integrationRequestValidator.validate({ payload: { a: 1 }, requiredKeys: ['a', 'b'] }).ok, false);
    assert.equal(integrationRequestValidator.validate({ payload: { p: '../../etc/passwd' } }).ok, false);
    assert.equal(integrationRequestValidator.validate({ payload: { a: 1, b: 2 }, requiredKeys: ['a', 'b'] }).ok, true);
  });

  // 24. Event deduplication & dead-letter queue
  await test('24. Event processor deduplicates events and routes schema failures to DLQ', () => {
    const e1 = integrationEventProcessor.process({ providerId: 'github', eventType: 'push', externalId: 'ext_1', payload: { repo: 'a' }, requiredKeys: ['repo'] });
    const e2 = integrationEventProcessor.process({ providerId: 'github', eventType: 'push', externalId: 'ext_1', payload: { repo: 'a' }, requiredKeys: ['repo'] });
    const bad = integrationEventProcessor.process({ providerId: 'github', eventType: 'push', externalId: 'ext_2', payload: {}, requiredKeys: ['repo'] });
    assert.equal(e1.status, 'PROCESSED');
    assert.equal(e2.status, 'DUPLICATE');
    assert.equal(bad.status, 'DEAD_LETTER');
  });

  // 25. Sync conflict detection & NO silent overwrite
  await test('25. Sync mapper detects conflicts and never silently overwrites local records', () => {
    const r1 = integrationDataMapper.mapRecord({ providerId: 'github', accountId: 'a1', externalId: '10', title: 'Local Title', fields: { state: 'open' } });
    const first = integrationDataMapper.applySync({ providerId: 'github', accountId: 'a1', incoming: [r1], cursor: 'c1' });
    assert.equal(first.added, 1);
    const modified = integrationDataMapper.mapRecord({ providerId: 'github', accountId: 'a1', externalId: '10', title: 'Remote Changed', fields: { state: 'closed' } });
    const preview = integrationDataMapper.previewSync({ providerId: 'github', accountId: 'a1', incoming: [modified] });
    assert.equal(preview.silentOverwritesBlocked, 1);
    const second = integrationDataMapper.applySync({ providerId: 'github', accountId: 'a1', incoming: [modified] });
    assert.equal(second.conflicts.length, 1);
    assert.equal(integrationDataMapper.listRecords('github')[0].title, 'Local Title');
  });

  // 26. Non-destructive remote deletion detection
  await test('26. Complete snapshot flags remote deletions without deleting local records', () => {
    const r1 = integrationDataMapper.mapRecord({ providerId: 'notion', accountId: 'a1', externalId: 'p1', title: 'Note', fields: {} });
    integrationDataMapper.applySync({ providerId: 'notion', accountId: 'a1', incoming: [r1] });
    const res = integrationDataMapper.applySync({ providerId: 'notion', accountId: 'a1', incoming: [], completeSnapshot: true });
    assert.equal(res.flaggedDeletions.length, 1);
    assert.equal(integrationDataMapper.listRecords('notion')[0].syncStatus, 'REMOTE_DELETED');
  });

  // 27. Webhook HMAC verification
  await test('27. Webhook verifies valid HMAC-SHA256 signature and rejects tampered payload', async () => {
    const now = Date.now();
    const payloadHash = (await import('../core/integrations/integrationEngine')).deterministicDigest(
      JSON.stringify({ providerId: 'github', accountId: 'a1', eventTypes: ['push'] })
    );
    const app = integrationPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'a1',
      operation: 'webhooks.register',
      resource: 'push',
      payloadHash,
    });
    const reg = integrationWebhookManager.registerSubscription({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'a1',
      eventTypes: ['push'],
      signingSecret: 'whsec_test_secret_123',
      approvalId: app.approvalId,
      now,
    });
    assert.equal(reg.ok, true);
    const rawBody = JSON.stringify({ event: 'push' });
    const sig = await integrationWebhookManager.computeSignature('whsec_test_secret_123', rawBody, now);
    const valid = await integrationWebhookManager.verifyDelivery({
      subscriptionId: reg.subscription!.subscriptionId,
      deliveryId: 'dlv_1',
      rawBody,
      timestamp: now,
      signature: sig,
      now,
    });
    assert.equal(valid.ok, true);
    const bad = await integrationWebhookManager.verifyDelivery({
      subscriptionId: reg.subscription!.subscriptionId,
      deliveryId: 'dlv_2',
      rawBody: JSON.stringify({ event: 'tampered' }),
      timestamp: now,
      signature: sig,
      now,
    });
    assert.equal(bad.ok, false);
  });

  // 28. Webhook replay protection
  await test('28. Duplicate webhook deliveryId is rejected as replay', async () => {
    const now = Date.now();
    const payloadHash = (await import('../core/integrations/integrationEngine')).deterministicDigest(
      JSON.stringify({ providerId: 'github', accountId: 'a1', eventTypes: ['issues'] })
    );
    const app = integrationPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'a1',
      operation: 'webhooks.register',
      resource: 'issues',
      payloadHash,
    });
    const reg = integrationWebhookManager.registerSubscription({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'a1',
      eventTypes: ['issues'],
      signingSecret: 'whsec_replay',
      approvalId: app.approvalId,
      now,
    });
    const body = '{}';
    const sig = await integrationWebhookManager.computeSignature('whsec_replay', body, now);
    assert.equal((await integrationWebhookManager.verifyDelivery({ subscriptionId: reg.subscription!.subscriptionId, deliveryId: 'dup_1', rawBody: body, timestamp: now, signature: sig, now })).ok, true);
    assert.equal((await integrationWebhookManager.verifyDelivery({ subscriptionId: reg.subscription!.subscriptionId, deliveryId: 'dup_1', rawBody: body, timestamp: now, signature: sig, now })).ok, false);
  });

  // 29. Unauthorized webhook registration
  await test('29. Webhook registration without approval is rejected', () => {
    const reg = integrationWebhookManager.registerSubscription({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'github',
      accountId: 'a1',
      eventTypes: ['push'],
      signingSecret: 's',
    });
    assert.equal(reg.ok, false);
  });

  // 30. Provider disconnect & credential cleanup
  await test('30. Provider disconnect purges credentials and updates state to DISCONNECTED', () => {
    integrationAuthenticationManager.storeCredentials({
      providerId: 'trello',
      accountId: 'a1',
      authMethod: 'api_key',
      accessToken: 'trello_secret_tok',
      scopes: ['read'],
      userConsentConfirmed: true,
    });
    const res = integrationRevocationManager.disconnectProvider('trello', 'a1');
    assert.equal(res.ok, true);
    assert.equal(credentialVaultAdapter.hasSecret('trello:a1'), false);
    assert.equal(integrationRegistry.get('trello')?.implementationState, 'DISCONNECTED');
  });

  // 31. HULK emergency stop
  await test('31. HULK emergency stop purges credentials and blocks new operations', () => {
    integrationAuthenticationManager.storeCredentials({
      providerId: 'notion',
      accountId: 'a1',
      authMethod: 'api_key',
      accessToken: 'ntn_1234567890abcdef',
      scopes: ['read_content'],
      userConsentConfirmed: true,
    });
    const stopped = integrationRevocationManager.emergencyStopAndRevokeAll();
    assert.equal(stopped.credentialsPurged, 1);
    assert.equal(integrationAuthenticationManager.getValidAccessToken('notion', 'a1').ok, false);
  });

  // 32. Offline mode behavior
  await test('32. Offline mode blocks external HTTP requests while core engine stays active', async () => {
    integrationEngine.setOfflineMode(true);
    const gh = integrationRegistry.get('github')!;
    const resp = await integrationHttpClient.request({ provider: gh, url: 'https://api.github.com/user', method: 'GET' });
    assert.equal(resp.ok, false);
    assert.equal(resp.code, 'OFFLINE_MODE');
    assert.ok(integrationOrchestrator.getAgentAssignments().length === 21);
  });

  // 33. Mock-vs-real adapter honesty
  await test('33. Registry refuses to mark adapter CONNECTED when liveVerified=false', () => {
    assert.equal(integrationRegistry.updateState('github', 'CONNECTED', false), false);
    assert.notEqual(integrationRegistry.get('github')?.implementationState, 'CONNECTED');
  });

  // 34. Real local HTTP GET test through governed orchestrator
  await test('34. Real loopback HTTP JSON response succeeds via governed orchestrator', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ items: [{ id: 1, name: 'doc' }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const prov = makeLoopbackProvider(port, true);
      integrationRegistry.register(prov);
      integrationAuthenticationManager.storeCredentials({
        providerId: prov.providerId,
        accountId: LOCAL_OWNER_PRINCIPAL_ID,
        authMethod: 'api_key',
        accessToken: 'local_test_tok',
        scopes: [],
        userConsentConfirmed: true,
      });
      const prev = integrationOrchestrator.buildExecutionPreview({
        providerId: prov.providerId,
        accountId: LOCAL_OWNER_PRINCIPAL_ID,
        endpointId: 'list_items',
      });
      const exec = await integrationOrchestrator.executeWithGovernance({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        preview: prev.preview!,
        allowLoopbackDev: true,
      });
      assert.equal(exec.ok, true);
      assert.equal(exec.statusCode, 200);
      assert.equal(exec.isMock, true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 35. Deterministic intent parser
  await test('35. Intent parser deterministically extracts provider and permission op without LLMs', () => {
    const i1 = parseIntegrationIntent('create issue on GitHub repo');
    assert.equal(i1.providerId, 'github');
    assert.equal(i1.operation, 'records.create');
    assert.equal(i1.consequential, true);
    const i2 = parseIntegrationIntent('list files from Google Drive');
    assert.equal(i2.providerId, 'google_drive');
    assert.equal(i2.operation, 'records.read');
    assert.equal(i2.consequential, false);
  });

  // 36. Credential vault honest OS keychain disclosure
  await test('36. Credential vault discloses osKeychainAvailable=false and reuses Phase 22/23', () => {
    const st = credentialVaultAdapter.getStorageStatus();
    assert.equal(st.osKeychainAvailable, false);
    assert.equal(st.phase22VaultReused, true);
    assert.equal(st.phase23KeyRotationReused, true);
  });

  // 37. All 21 canonical agents preserved
  await test('37. All 21 canonical agents are preserved with SPECTRE marked read-only', () => {
    const agents = integrationOrchestrator.getAgentAssignments();
    assert.equal(agents.length, 21);
    assert.equal(agents.find((a) => a.agentId === 'spectre')?.restrictedReadOnly, true);
    assert.ok(agents.find((a) => a.agentId === 'jarvis'));
    assert.ok(agents.find((a) => a.agentId === 'hulk'));
  });

  console.log(`\nPhase 48 Results: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) process.exit(1);
}

run();
