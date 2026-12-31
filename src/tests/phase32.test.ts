import assert from 'node:assert/strict';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine.js';
import { securityEventEngine } from '../core/security/securityEventEngine.js';
import { runSecurityAudit } from '../core/security/securityAuditEngine.js';
import {
  classifyInputTrust,
  validateExternalUrl,
  validateSafeFilename,
  validateSafePath,
  validateSimpleSchema,
  validateStringInput,
  tagUntrustedContent,
} from '../core/security/inputTrustEngine.js';
import {
  auditEnvironmentExposure,
  classifySensitiveField,
  clearSensitiveBuffer,
  inspectForSecrets,
  redactAllSecrets,
} from '../core/security/secretProtection.js';
import { networkSecurityMonitor } from '../core/security/networkSecurityMonitor.js';
import { filesystemSecurityMonitor } from '../core/security/filesystemSecurityMonitor.js';
import { processSecurityMonitor } from '../core/security/processSecurityMonitor.js';
import {
  evaluateBrowserNavigation,
  evaluateExternalCommunication,
  evaluateFormInput,
  isolateUntrustedWebpage,
} from '../core/security/interactionSecurity.js';
import { securityResponseEngine } from '../core/security/securityResponseEngine.js';
import { assessSecurityPosture } from '../core/security/securityPostureEngine.js';
import { SECURITY_DEFENSE_AGENTS } from '../core/security/securityTypes.js';
import { environmentManager } from '../core/runtime/environmentManager.js';
import { browserSecurity } from '../core/browser/browserSecurity.js';

let passed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

securityPolicyEngine.resetToDefaults();
securityEventEngine.clear();
securityResponseEngine.clear();
networkSecurityMonitor.reset();
processSecurityMonitor.clear();

// 1. Policy registration & versioning & conflict detection
test('registers versioned policies and detects conflicting rules', () => {
  const created = securityPolicyEngine.registerPolicy({
    id: 'pol_custom_test',
    category: 'data_access',
    operation: 'data.custom_op',
    effect: 'allow',
    riskLevel: 'low',
    description: 'Temporary custom test rule',
    enabled: true,
    requiresEmergencyClear: true,
  }, 'test');
  assert.equal(created.version, 1);

  const updated = securityPolicyEngine.registerPolicy({
    id: 'pol_custom_test',
    category: 'data_access',
    operation: 'data.custom_op',
    effect: 'require_approval',
    riskLevel: 'medium',
    description: 'Tightened custom test rule',
    enabled: true,
    requiresEmergencyClear: true,
  }, 'test');
  assert.equal(updated.version, 2);

  securityPolicyEngine.registerPolicy({
    id: 'pol_custom_deny',
    category: 'data_access',
    operation: 'data.custom_op',
    effect: 'deny',
    riskLevel: 'high',
    description: 'Conflicting deny rule',
    enabled: true,
    requiresEmergencyClear: true,
  }, 'test');
  const conflicts = securityPolicyEngine.detectConflicts();
  assert.ok(conflicts.some((c) => c.operation === 'data.custom_op'));
  // Most restrictive rule (deny) must win
  const decision = securityPolicyEngine.evaluate({ category: 'data_access', operation: 'data.custom_op', approvalGranted: true });
  assert.equal(decision.allowed, false);
  assert.equal(decision.effect, 'deny');
});

// 2. Default-deny behavior for unregistered consequential operations
test('enforces default-deny for unregistered consequential operations', () => {
  const res = securityPolicyEngine.evaluate({
    category: 'process_execution',
    operation: 'process.unregistered_shell',
  });
  assert.equal(res.allowed, false);
  assert.equal(res.defaultDenied, true);
});

// 3. Permission enforcement with approval gate
test('enforces require_approval until explicit approval is granted', () => {
  const blocked = securityPolicyEngine.evaluate({
    category: 'build_and_testing',
    operation: 'quality.test.run',
    approvalGranted: false,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.effect, 'require_approval');

  const allowed = securityPolicyEngine.evaluate({
    category: 'build_and_testing',
    operation: 'quality.test.run',
    approvalGranted: true,
  });
  assert.equal(allowed.allowed, true);
});

// 4. Input validation & Unicode bidi check & schema validation
test('rejects invalid inputs, bidi controls, bad filenames, and invalid schemas', () => {
  assert.equal(validateStringInput('ok\u202Eevil').valid, false);
  assert.equal(validateStringInput('a'.repeat(50), 10).valid, false);
  assert.equal(validateSafeFilename('bad/name.txt').valid, false);
  assert.equal(validateSafeFilename('tool.exe').suspiciousFlags.includes('executable_extension'), true);
  assert.equal(validateSimpleSchema({ name: 'ok', count: 3 }, { name: 'string', count: 'number' }).valid, true);
  assert.equal(validateSimpleSchema({ name: 123 }, { name: 'string' }).valid, false);
  assert.equal(classifyInputTrust('external_website_html'), 'untrusted_external');
  const tagged = tagUntrustedContent('browser_page', '<script>alert(1)</script>');
  assert.equal(tagged.executable, false);
  assert.ok(tagged.suspiciousFlags.includes('script_tag'));
});

// 5. URL validation
test('validates external URLs and blocks dangerous schemes or embedded credentials', () => {
  assert.equal(validateExternalUrl('https://example.com/docs').valid, true);
  assert.equal(validateExternalUrl('javascript:alert(1)').valid, false);
  assert.equal(validateExternalUrl('https://user:pass@example.com/').valid, false);
});

// 6. Path traversal & symlink escape protection
test('detects path traversal, unauthorized roots, and symlink escapes', () => {
  assert.equal(validateSafePath('../secret.txt').valid, false);
  assert.equal(validateSafePath('%2e%2e/secret.txt').valid, false);

  const traversal = filesystemSecurityMonitor.evaluateAccess({
    actor: 'test',
    operation: 'read',
    requestedPath: '../outside.txt',
    authorizedRoots: ['/workspace/app'],
  });
  assert.equal(traversal.allowed, false);

  const sym = filesystemSecurityMonitor.evaluateAccess({
    actor: 'test',
    operation: 'write',
    requestedPath: '/workspace/app/link.txt',
    authorizedRoots: ['/workspace/app'],
    isSymlinkEscape: true,
  });
  assert.equal(sym.allowed, false);
  assert.equal(sym.risk, 'critical');

  const delUnapproved = filesystemSecurityMonitor.evaluateAccess({
    actor: 'test',
    operation: 'delete',
    requestedPath: '/workspace/app/temp.txt',
    authorizedRoots: ['/workspace/app'],
    approved: false,
  });
  assert.equal(delUnapproved.allowed, false);
});

// 7. Secret redaction, buffer clearing & environment protection
test('redacts secrets, audits env profiles safely, and zeros temporary buffers', () => {
  const sample = 'Authorization: Bearer tok_synthetic_1234567890 password=my_fake_pass_99';
  const red = redactAllSecrets(sample);
  assert.ok(!red.text.includes('tok_synthetic_1234567890'));
  assert.ok(!red.text.includes('my_fake_pass_99'));

  const insp = inspectForSecrets(sample, 'unit_test');
  assert.equal(insp.hasPotentialSecrets, true);
  assert.match(insp.honestNotice, /cannot guarantee/i);
  assert.equal(classifySensitiveField('user_password', 'password').sensitive, true);

  const up = environmentManager.upsertProfile({
    serviceId: 'p32_test_svc',
    name: 'default',
    approved: true,
    variables: [
      { key: 'API_KEY', value: 'synth_key_abc_999', isSecret: true, required: true },
      { key: 'PORT', value: '4000', isSecret: false, required: true },
    ],
  });
  assert.equal(up.ok, true);
  const envAudit = auditEnvironmentExposure('p32_test_svc');
  assert.equal(envAudit.profileFound, true);
  assert.ok(envAudit.maskedKeys.includes('API_KEY'));
  assert.ok(!JSON.stringify(envAudit).includes('synth_key_abc_999'));

  const buf = new Uint8Array([1, 2, 3, 4]);
  clearSensitiveBuffer(buf);
  assert.deepEqual(Array.from(buf), [0, 0, 0, 0]);
});

// 8. Event deduplication, severity classification & export redaction
test('deduplicates repeated events, tags confirmedAttack=false, and redacts exports', () => {
  securityEventEngine.clear();
  const e1 = securityEventEngine.record({
    component: 'test_comp',
    category: 'test_cat',
    severity: 'HIGH',
    description: 'Duplicate test warning Bearer secret_token_xyz_12345',
    evidence: 'password=hidden_val_42',
    relatedOperation: 'op.test',
    policyResult: 'deny',
  });
  const e2 = securityEventEngine.record({
    component: 'test_comp',
    category: 'test_cat',
    severity: 'HIGH',
    description: 'Duplicate test warning Bearer secret_token_xyz_12345',
    evidence: 'password=hidden_val_42',
    relatedOperation: 'op.test',
    policyResult: 'deny',
  });
  assert.equal(e1.eventId, e2.eventId);
  assert.equal(e2.occurrences, 2);
  assert.equal(e2.confirmedAttack, false);

  const exported = securityEventEngine.exportRedactedJson();
  assert.ok(!exported.includes('secret_token_xyz_12345'));
  assert.ok(!exported.includes('hidden_val_42'));
});

// 9. Network binding validation
test('flags unauthorized non-loopback bindings and binding changes', () => {
  networkSecurityMonitor.reset();
  const rep1 = networkSecurityMonitor.inspectEndpoints([
    { serviceId: 'svc1', name: 'Local API', host: '127.0.0.1', port: 4100, reachable: true },
    { serviceId: 'svc2', name: 'Exposed API', host: '0.0.0.0', port: 4200, externallyExposedAuthorized: false },
  ]);
  assert.ok(rep1.findings.some((f) => f.serviceId === 'svc2' && f.severity === 'CRITICAL'));
  const rep2 = networkSecurityMonitor.inspectEndpoints([
    { serviceId: 'svc1', name: 'Local API', host: '127.0.0.1', port: 4999, reachable: true },
  ]);
  assert.ok(rep2.findings.some((f) => f.issue.includes('changed binding')));
});

// 10. Process identity validation
test('flags process executable, arg, cwd, and restart-count deviations', () => {
  processSecurityMonitor.registerProfile({
    serviceId: 'api',
    executablePath: '/usr/local/bin/node',
    approvedArgs: ['server.js'],
    workingDirectory: '/workspace/api',
    maxRestarts: 2,
  });
  const ok = processSecurityMonitor.inspectProcess({
    serviceId: 'api',
    pid: 1001,
    executablePath: '/usr/local/bin/node',
    args: ['server.js'],
    workingDirectory: '/workspace/api',
    restartCount: 1,
    status: 'running',
  });
  assert.equal(ok.matchesProfile, true);

  const bad = processSecurityMonitor.inspectProcess({
    serviceId: 'api',
    pid: 1002,
    executablePath: '/bin/sh',
    args: ['-c', 'whoami'],
    workingDirectory: '/tmp',
    restartCount: 5,
    status: 'running',
  });
  assert.equal(bad.matchesProfile, false);
  assert.equal(bad.severity, 'CRITICAL');
});

// 11. Browser permission checks, sensitive inputs, external communication & approval expiration
test('enforces browser permissions, anti-bypass, sensitive fields, and approval expiration', () => {
  assert.equal(evaluateBrowserNavigation('https://example.com/bypass captcha').allowed, false);
  assert.equal(evaluateFormInput('password', 'password').allowed, false);
  assert.equal(evaluateExternalCommunication({ channel: 'email', recipient: 'a@b.com', approved: false }).requiresApproval, true);
  const isolated = isolateUntrustedWebpage('https://example.com', 'hello <script>x</script>');
  assert.equal(isolated.trust, 'untrusted_external');
  assert.equal(isolated.executable, false);

  // Verify Phase 29 approval expiration
  const expired = browserSecurity.issueApproval('browser.download', -100);
  assert.equal(browserSecurity.consumeApproval(expired.id, 'browser.download'), false);
});

// 12. Security audit, posture reporting, defensive responses & HULK emergency stop propagation
test('audits architecture, gates consequential responses, reports honest posture, and propagates HULK emergency stop', () => {
  assert.equal(SECURITY_DEFENSE_AGENTS.length, 11);

  const audit = runSecurityAudit({
    bridgeBoundHost: '127.0.0.1',
    bridgeAuthRequired: true,
    enabledBridgeCapabilities: ['fs.read', 'quality.discover'],
    approvalGatesVerified: true,
    pathConfinementVerified: true,
    secretRedactionVerified: true,
    auditLogCount: 5,
  });
  assert.ok(audit.auditedComponents.length >= 10);
  assert.match(audit.honestNotice, /does not claim complete/i);

  const posture = assessSecurityPosture({
    auditContext: {
      bridgeBoundHost: '127.0.0.1',
      bridgeAuthRequired: true,
      enabledBridgeCapabilities: ['fs.read'],
      approvalGatesVerified: true,
      pathConfinementVerified: true,
      secretRedactionVerified: true,
      auditLogCount: 5,
    },
  });
  assert.equal(posture.categories.length, 10);
  assert.match(posture.honestNotice, /never claims/i);

  const pending = securityResponseEngine.executeResponse({
    actionType: 'isolate_session',
    targetId: 'sess_1',
    reason: 'Suspicious pattern',
    approved: false,
  });
  assert.equal(pending.status, 'pending_approval');

  const auto = securityResponseEngine.executeResponse({
    actionType: 'block_operation',
    reason: 'Default-deny policy hit',
  });
  assert.equal(auto.status, 'executed');
  assert.equal(auto.automatic, true);

  securityResponseEngine.executeResponse({
    actionType: 'hulk_emergency_stop',
    reason: 'Test emergency stop propagation',
  });
  assert.equal(securityPolicyEngine.isEmergencyStopped(), true);
  assert.equal(
    securityPolicyEngine.evaluate({ category: 'filesystem_access', operation: 'fs.read' }).allowed,
    false
  );
  securityResponseEngine.clearEmergencyStop();
  assert.equal(securityPolicyEngine.isEmergencyStopped(), false);
});

console.log(`\nPhase 32 verification summary: ${passed} passed, ${process.exitCode ? 'FAILED' : '0 failed'}`);
