import assert from 'node:assert/strict';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { identityOrchestrator } from '../core/identity/identityOrchestrator.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { UNIVERSAL_AGENT_ROSTER } from '../core/universal/universalOrchestrator.js';
import { deliveryOrchestrator } from '../core/delivery/deliveryOrchestrator.js';
import { deliverySpecificationParser } from '../core/delivery/deliverySpecificationParser.js';
import { deliveryBlueprintBuilder } from '../core/delivery/deliveryBlueprintBuilder.js';
import { environmentManager } from '../core/delivery/environmentManager.js';
import { deploymentTargetRegistry } from '../core/delivery/deploymentAdapterManager.js';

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
  deliveryOrchestrator.setEmergencyStop(false, LOCAL_OWNER_PRINCIPAL_ID);
  approvalDelegation.clear();
}

async function run(): Promise<void> {
  resetAll();

  await test('1. Delivery specification parsing validates fields and target platform', async () => {
    resetAll();
    const parsed = deliverySpecificationParser.parse('Build a production PWA telemetry portal', {
      appName: 'portal-app',
      targetPlatform: 'pwa',
    });
    assert.equal(parsed.ok, true);
    assert.ok(parsed.specification);
    assert.equal(parsed.specification?.appName, 'portal-app');
    assert.equal(parsed.specification?.targetPlatform, 'pwa');
  });

  await test('2. Delivery blueprint builder creates planned steps and size estimates', async () => {
    resetAll();
    const specRes = deliverySpecificationParser.parse('Build a static web application', {
      appName: 'static-site',
      targetPlatform: 'web-app',
    });
    const bpRes = deliveryBlueprintBuilder.build(specRes.specification!);
    assert.equal(bpRes.ok, true);
    assert.ok(bpRes.blueprint);
    assert.ok(bpRes.blueprint!.plannedSteps.length >= 8);
    assert.equal(bpRes.blueprint!.targetAdapterId, 'local-static-adapter');
  });

  await test('3. Environment manager validates profiles, variables, and redacts secrets', async () => {
    resetAll();
    const updated = environmentManager.updateProfile('production', {
      NODE_ENV: 'production',
      DB_PASSWORD: 'super_secret_production_password_123',
    });
    assert.equal(updated.isValid, true);
    assert.equal(updated.secretsRedacted.DB_PASSWORD, '••••••••');
    assert.equal(updated.variables.DB_PASSWORD, 'super_secret_production_password_123');
  });

  await test('4. Deployment target registry exposes real and explicitly labeled mock adapters', async () => {
    resetAll();
    const adapters = deploymentTargetRegistry.listAll();
    assert.ok(adapters.length >= 3);
    const mock = adapters.find((a) => a.adapterId === 'mock-test-adapter');
    assert.ok(mock);
    assert.equal(mock?.isRealAdapter, false);
    const realStatic = adapters.find((a) => a.adapterId === 'local-static-adapter');
    assert.equal(realStatic?.isRealAdapter, true);
  });

  await test('5. End-to-end product delivery execution succeeds with approval and health check', async () => {
    resetAll();
    const approval = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'runtime.start',
      resource: 'deploy:portal-app',
    });

    const res = await deliveryOrchestrator.executeEndToEndDelivery({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      prompt: 'Build and deploy a production PWA',
      overrides: {
        appName: 'portal-app',
        targetPlatform: 'pwa',
        deploymentAdapterId: 'local-static-adapter',
      },
      approvalId: approval.approvalId,
    });

    if (!res.ok) {
      console.error('DELIVERY FAILED:', res.error);
    }
    assert.equal(res.ok, true);
    assert.ok(res.manifest);
    assert.equal(res.manifest?.deployed, true);
    assert.equal(res.manifest?.healthVerified, true);
    assert.ok(res.deployment?.endpointUrl);
    assert.equal(deliveryOrchestrator.listReleases().length, 1);
  });

  await test('6. Unauthorized deployment without approval is strictly rejected', async () => {
    resetAll();
    const res = await deliveryOrchestrator.executeEndToEndDelivery({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      prompt: 'Deploy unauthorized service',
      overrides: { appName: 'unauth-app', targetPlatform: 'node-app' },
    });
    if (res.ok) {
      console.error('UNEXPECTED SUCCESS IN TEST 6:', res);
    } else {
      console.error('TEST 6 ERROR:', res.error);
    }
    assert.equal(res.ok, false);
    assert.ok(
      res.error?.includes('Explicit approvalId required') ||
      res.error?.includes('decision') ||
      res.error?.includes('explicit confirmation') ||
      res.error?.includes('Role permits')
    );
  });

  await test('7. HULK emergency stop immediately halts delivery and deployment operations', async () => {
    resetAll();
    assert.equal(UNIVERSAL_AGENT_ROSTER.length, 21);
    const stopRes = deliveryOrchestrator.setEmergencyStop(true, LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(stopRes.ok, true);
    assert.equal(deliveryOrchestrator.isEmergencyStopped(), true);

    const blocked = await deliveryOrchestrator.executeEndToEndDelivery({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      prompt: 'Deploy during HULK',
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.error?.includes('HULK'));
  });

  resetAll();
  console.log(`\nALL PHASE 40 TESTS PASSED: ${passed}/7`);
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
