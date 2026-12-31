import assert from 'node:assert/strict';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { principalManager } from '../core/identity/principalManager.js';
import { roleManager } from '../core/identity/roleManager.js';
import { permissionRegistry } from '../core/identity/permissionRegistry.js';
import { accessPolicyEngine } from '../core/identity/accessPolicyEngine.js';
import { localSessionManager } from '../core/identity/sessionManager.js';
import { authorizePrincipalAction, isAgentIsolated } from '../core/identity/capabilityAccessController.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { identityAudit } from '../core/identity/identityAudit.js';
import { identityOrchestrator } from '../core/identity/identityOrchestrator.js';
import { securityEventEngine } from '../core/security/securityEventEngine.js';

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

identityRegistry.resetForTests();
accessPolicyEngine.clear();
localSessionManager.clear();
approvalDelegation.clear();
identityAudit.clear();
securityEventEngine.clear();

// 1. Identity registration, uniqueness & all 21 agents
test('bootstraps owner and all 21 unique Aetheris agents with separate website auth notice', () => {
  const agents = identityRegistry.getAgentPrincipals();
  assert.equal(agents.length, 21);
  assert.throws(() =>
    principalManager.register({
      principalId: 'agent:jarvis',
      displayName: 'Dup',
      type: 'aetheris_agent',
      roles: ['AGENT'],
    })
  );
  const browserP = principalManager.register({
    principalId: 'browser:sess_1',
    displayName: 'Browser Session 1',
    type: 'browser_session',
    roles: ['RESTRICTED'],
  });
  assert.match(browserP.websiteAuthSeparateNotice ?? '', /never by Aetheris/i);
});

// 2. Role creation, inheritance & circular inheritance rejection
test('supports role inheritance and rejects circular inheritance and unapproved admin perms', () => {
  roleManager.createOrUpdateRole({
    roleId: 'CUSTOM_READ',
    name: 'Custom Read',
    description: 'Extends viewer',
    permissions: ['browser.extract'],
    inherits: ['VIEWER'],
    isAdministrative: false,
    isSystem: false,
  });
  const perms = roleManager.resolvePermissions(['CUSTOM_READ']);
  assert.ok(perms.has('filesystem.read'));
  assert.ok(perms.has('browser.extract'));

  assert.throws(() =>
    roleManager.createOrUpdateRole({
      roleId: 'CYCLE_A',
      name: 'Cycle A',
      description: 'Points to self',
      permissions: [],
      inherits: ['CYCLE_A'],
      isAdministrative: false,
      isSystem: false,
    })
  );

  assert.throws(() =>
    roleManager.createOrUpdateRole({
      roleId: 'BAD_EXEC',
      name: 'Bad',
      description: 'Mixes admin perm in non-admin role',
      permissions: ['security.admin'],
      inherits: [],
      isAdministrative: false,
      isSystem: false,
    })
  );
});

// 3. Default-deny enforcement & resource-level isolation
test('enforces default-deny and resource-level permission isolation', () => {
  const denied = accessPolicyEngine.evaluate({
    principalId: 'agent:veronica',
    action: 'filesystem.delete',
    resource: 'workspace:/secret',
  });
  assert.equal(denied.decision, 'DENY');

  permissionRegistry.grant({
    principalId: 'agent:veronica',
    resource: 'workspace:/proj-a',
    action: 'filesystem.read',
    scope: 'workspace:/proj-a',
    effect: 'allow',
    requiresApproval: false,
    grantedBy: LOCAL_OWNER_PRINCIPAL_ID,
  });

  const allowedA = accessPolicyEngine.evaluate({
    principalId: 'agent:veronica',
    action: 'filesystem.read',
    resource: 'workspace:/proj-a/src/app.ts',
  });
  assert.equal(allowedA.decision, 'ALLOW');

  const deniedB = accessPolicyEngine.evaluate({
    principalId: 'agent:veronica',
    action: 'filesystem.read',
    resource: 'workspace:/proj-b/src/app.ts',
  });
  assert.equal(deniedB.decision, 'DENY');
});

// 4. Permission conflict detection
test('detects conflicting allow/deny grants and returns POLICY_CONFLICT', () => {
  permissionRegistry.grant({
    principalId: 'agent:steve',
    resource: 'workspace:/conf',
    action: 'build.execute',
    scope: 'workspace:/conf',
    effect: 'allow',
    grantedBy: LOCAL_OWNER_PRINCIPAL_ID,
  });
  permissionRegistry.grant({
    principalId: 'agent:steve',
    resource: 'workspace:/conf',
    action: 'build.execute',
    scope: 'workspace:/conf',
    effect: 'deny',
    grantedBy: LOCAL_OWNER_PRINCIPAL_ID,
  });
  const res = accessPolicyEngine.evaluate({
    principalId: 'agent:steve',
    action: 'build.execute',
    resource: 'workspace:/conf',
    approvalConfirmed: true,
  });
  assert.equal(res.decision, 'POLICY_CONFLICT');
  assert.ok(permissionRegistry.detectConflicts('agent:steve').length >= 1);
});

// 5. CSPRNG session expiry, rotation, revocation, replay protection & policy staleness
test('manages CSPRNG sessions with expiration, rotation, replay protection, and policy invalidation', () => {
  const s = localSessionManager.createSession({ principalId: LOCAL_OWNER_PRINCIPAL_ID, ttlMs: 5000, idleTimeoutMs: 2000 });
  assert.equal(localSessionManager.validateSession(s.sessionId, { nonce: 'n1' }).valid, true);
  assert.equal(localSessionManager.validateSession(s.sessionId, { nonce: 'n1' }).status, 'REPLAY_DETECTED');
  assert.equal(localSessionManager.validateSession(s.sessionId, { now: s.expiresAt + 100 }).status, 'EXPIRED');

  const s2 = localSessionManager.createSession({ principalId: LOCAL_OWNER_PRINCIPAL_ID });
  const rotated = localSessionManager.rotateSession(s2.sessionId);
  assert.notEqual(rotated.sessionId, s2.sessionId);
  assert.equal(localSessionManager.validateSession(s2.sessionId).status, 'REVOKED');

  // Policy bump invalidates stale session
  permissionRegistry.bumpPolicyVersion();
  assert.equal(localSessionManager.validateSession(rotated.sessionId).status, 'POLICY_STALE');
});

// 6. Agent privilege isolation & anti-impersonation
test('prevents agent privilege escalation and principal impersonation', () => {
  assert.equal(isAgentIsolated('jarvis'), true);
  assert.throws(() => principalManager.assignRole('agent:jarvis', 'OWNER', 'agent:jarvis'));
  assert.throws(() => principalManager.assignRole('agent:ultron', 'ADMIN', 'agent:ultron'));

  const imp = authorizePrincipalAction({
    callerPrincipalId: 'agent:friday',
    claimedPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    action: 'security.admin',
    resource: 'system:all',
  });
  assert.equal(imp.decision, 'DENY');
  assert.equal(imp.matchingPolicy, 'anti_impersonation');
});

// 7. Non-escalating delegation
test('blocks unauthorized agent delegation and allows bounded delegation from owner', () => {
  const blocked = approvalDelegation.delegate({
    fromPrincipalId: 'agent:friday',
    toPrincipalId: 'agent:thor',
    action: 'runtime.start',
    resource: 'service:api',
  });
  assert.equal(blocked.allowed, false);

  const ok = approvalDelegation.delegate({
    fromPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    toPrincipalId: 'agent:thor',
    action: 'filesystem.read',
    resource: 'workspace:/metrics',
  });
  assert.equal(ok.allowed, true);
});

// 8. Single-use approval bound to principal, action, resource & policy version
test('enforces single-use approvals invalidated by action change or policy version bump', () => {
  const a1 = approvalDelegation.issueApproval({
    principalId: LOCAL_OWNER_PRINCIPAL_ID,
    action: 'runtime.start',
    resource: 'service:web',
  });
  assert.equal(
    approvalDelegation.consumeApproval({
      approvalId: a1.approvalId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'runtime.start',
      resource: 'service:web',
    }).valid,
    true
  );
  // Single-use replay fails
  assert.equal(
    approvalDelegation.consumeApproval({
      approvalId: a1.approvalId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'runtime.start',
      resource: 'service:web',
    }).valid,
    false
  );

  // Action mismatch invalidates
  const a2 = approvalDelegation.issueApproval({
    principalId: LOCAL_OWNER_PRINCIPAL_ID,
    action: 'runtime.stop',
    resource: 'service:web',
  });
  assert.equal(
    approvalDelegation.consumeApproval({
      approvalId: a2.approvalId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'runtime.restart',
      resource: 'service:web',
    }).valid,
    false
  );

  // Policy version bump invalidates
  const a3 = approvalDelegation.issueApproval({
    principalId: LOCAL_OWNER_PRINCIPAL_ID,
    action: 'build.execute',
    resource: 'workspace:/app',
  });
  permissionRegistry.bumpPolicyVersion();
  assert.equal(
    approvalDelegation.consumeApproval({
      approvalId: a3.approvalId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'build.execute',
      resource: 'workspace:/app',
    }).valid,
    false
  );
});

// 9. Permission revocation propagation & expired grant status
test('reports EXPIRED and REVOKED accurately after grant expiration or revocation', () => {
  permissionRegistry.grant({
    principalId: 'agent:oracle',
    resource: 'workspace:/old',
    action: 'knowledge.read',
    scope: 'workspace:/old',
    expiresAt: Date.now() - 1000,
    grantedBy: LOCAL_OWNER_PRINCIPAL_ID,
  });
  // Note: oracle has knowledge.read via AGENT role, so test an action not in AGENT role
  permissionRegistry.grant({
    principalId: 'agent:oracle',
    resource: 'workspace:/exp',
    action: 'project.create',
    scope: 'workspace:/exp',
    expiresAt: Date.now() - 1000,
    grantedBy: LOCAL_OWNER_PRINCIPAL_ID,
  });
  assert.equal(
    accessPolicyEngine.evaluate({ principalId: 'agent:oracle', action: 'project.create', resource: 'workspace:/exp' }).decision,
    'EXPIRED'
  );

  const g = permissionRegistry.grant({
    principalId: 'agent:banner',
    resource: 'workspace:/rev',
    action: 'project.modify',
    scope: 'workspace:/rev',
    grantedBy: LOCAL_OWNER_PRINCIPAL_ID,
  });
  permissionRegistry.revoke(g.grantId);
  assert.equal(
    accessPolicyEngine.evaluate({ principalId: 'agent:banner', action: 'project.modify', resource: 'workspace:/rev' }).decision,
    'REVOKED'
  );
});

// 10. HULK emergency revocation stops execution & revokes active sessions
test('propagates HULK emergency shutdown across sessions and access decisions', () => {
  const s = localSessionManager.createSession({ principalId: LOCAL_OWNER_PRINCIPAL_ID });
  const res = identityOrchestrator.triggerEmergencyRevocation('Phase 33 test shutdown');
  assert.ok(res.revokedSessions >= 1);
  assert.equal(localSessionManager.validateSession(s.sessionId).status, 'REVOKED');
  assert.equal(
    accessPolicyEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'filesystem.read',
      resource: 'workspace:/any',
    }).decision,
    'REVOKED'
  );
  identityOrchestrator.clearEmergencyStop();
  assert.ok(identityAudit.list().length > 0);
  assert.ok(securityEventEngine.search().length > 0);
});

console.log(`\nPhase 33 verification summary: ${passed} passed, ${process.exitCode ? 'FAILED' : '0 failed'}`);
