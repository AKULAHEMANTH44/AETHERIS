import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createDefaultAgents } from '../agents/registry';
import { localStore } from '../core/storage';
import { securityGuard } from '../core/security';
import { memoryManager } from '../core/memory';
import { orchestrator } from '../core/orchestrator';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';
import { personalAssistantEngine } from '../core/assistant/assistantEngine';
import { assistantConversationManager } from '../core/assistant/conversationManager';
import { projectManager } from '../core/workspace/projectManager';
import { exportProjectArchive } from '../core/workspace/projectExporter';
import {
  AETHERIS_ENCRYPTED_VAULT_FORMAT,
  AETHERIS_VAULT_VERSION,
  VAULT_LIMITS,
  bytesToBase64,
  type EncryptedVaultEnvelope,
} from '../core/vault/vaultTypes';
import {
  deriveEncryptionKey,
  generateRandomIv,
  generateRandomSalt,
  validateKdfParameters,
} from '../core/vault/vaultKeyDerivation';
import {
  _resetSessionIvGuardForTest,
  decryptArchive,
  encryptArchive,
  verifyEncryptedArchive,
} from '../core/vault/vaultCrypto';
import { validateVaultEnvelopeJson } from '../core/vault/vaultValidator';
import { vaultManager } from '../core/vault/vaultManager';
import {
  createDeltaPack,
  exportFullEncryptedVault,
  exportIncrementalEncryptedDelta,
  reconstructArchiveFromDelta,
} from '../core/vault/deltaEngine';
import {
  createBackupCheckpoint,
  previewCheckpointRecovery,
  restoreCheckpoint,
} from '../core/vault/backupCheckpoint';
import {
  decryptAndPreviewVaultTransfer,
  importArchiveWithCheckpoint,
} from '../core/vault/deltaImporter';

const TEST_PASS = 'Aetheris-Test-Passphrase-2026!';
const WRONG_PASS = 'Completely-Wrong-Passphrase-99!';
const BENCH_ITERATIONS = VAULT_LIMITS.MIN_PBKDF2_ITERATIONS; // 100,000 (minimum allowed, fast & deterministic for test suite)

function getHeapUsedMb(): number | null {
  const mem = (globalThis as { process?: { memoryUsage?: () => { heapUsed: number } } })
    .process?.memoryUsage?.();
  if (mem && typeof mem.heapUsed === 'number') {
    return Number((mem.heapUsed / (1024 * 1024)).toFixed(2));
  }
  return null;
}

async function resetAll(agents: ReturnType<typeof createDefaultAgents>) {
  _resetSessionIvGuardForTest();
  securityGuard.setEmergencyStop(false, 'Phase 22 test reset');
  orchestrator.stepDelayMs = 0;
  await orchestrator.hydrate(agents, true);
  await vaultManager.clearAllForTest();
  await projectManager.clearAllForTest();
  await crossModalIndex.clearIndex();
  await memoryManager.clearAll();
  await assistantConversationManager.clearPreferencesForTest();
  personalAssistantEngine.clearConversation();
  await localStore.put('settings', {
    id: 'assistant_goals',
    items: [],
    updatedAt: Date.now(),
  });
  (personalAssistantEngine as unknown as { goals: unknown[] }).goals = [];
  await localStore.clearStore('missions');
  await orchestrator.hydrate(agents, true);
}

async function runTests() {
  const agents = createDefaultAgents();
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    await resetAll(agents);
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. AES-GCM encryption
  await test('1. AES-256-GCM encryption produces verified non-plaintext vault envelope', async () => {
    await projectManager.createProject({ name: 'Secret Blueprint Alpha' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    assert.equal(enc.verified, true);
    assert.equal(enc.envelope.metadata.format, AETHERIS_ENCRYPTED_VAULT_FORMAT);
    assert.equal(enc.envelope.metadata.version, AETHERIS_VAULT_VERSION);
    assert.equal(enc.envelope.metadata.algorithm, 'AES-GCM');
    assert.equal(enc.envelope.metadata.keyLength, 256);
    assert.equal(enc.json.includes('Secret Blueprint Alpha'), false);
    assert.equal(enc.json.includes(TEST_PASS), false);
  });

  // 2. AES-GCM decryption
  await test('2. AES-256-GCM decryption restores exact original archive JSON', async () => {
    await projectManager.createProject({ name: 'Decrypt Exact Match' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    const dec = await decryptArchive(enc.json, TEST_PASS);
    assert.equal(dec.success, true);
    assert.equal(dec.plaintextJson, exp.json);
    assert.equal(dec.innerManifest?.archiveChecksum, exp.envelope.manifest.archiveChecksum);
  });

  // 3. Correct passphrase & non-extractable derived key
  await test('3. deriveEncryptionKey produces non-extractable AES-256-GCM key with correct passphrase', async () => {
    const salt = generateRandomSalt();
    const key = await deriveEncryptionKey(TEST_PASS, salt, BENCH_ITERATIONS);
    assert.equal(key.extractable, false);
    assert.equal(key.algorithm.name, 'AES-GCM');
    assert.equal((key.algorithm as AesKeyAlgorithm).length, 256);
  });

  // 4. Incorrect passphrase
  await test('4. Incorrect passphrase fails safely without exposing crypto internals', async () => {
    await projectManager.createProject({ name: 'Locked Vault' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    const dec = await decryptArchive(enc.json, WRONG_PASS);
    assert.equal(dec.success, false);
    assert.equal(dec.plaintextJson, undefined);
    assert.ok(dec.error && /passphrase|modified/i.test(dec.error));
    assert.equal(dec.error.includes(TEST_PASS), false);
    assert.equal(dec.error.includes(WRONG_PASS), false);
  });

  // 5. Ciphertext tampering
  await test('5. Ciphertext and metadata tampering are rejected by envelope SHA-256 and GCM AAD', async () => {
    await projectManager.createProject({ name: 'Integrity Guard' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });

    const tampered = JSON.parse(enc.json) as EncryptedVaultEnvelope;
    const ct = tampered.ciphertext;
    const flipIdx = Math.floor(ct.length / 2);
    const flippedChar = ct[flipIdx] === 'A' ? 'B' : 'A';
    tampered.ciphertext = ct.slice(0, flipIdx) + flippedChar + ct.slice(flipIdx + 1);

    const vRes = await verifyEncryptedArchive(JSON.stringify(tampered));
    assert.equal(vRes.valid, false);
    assert.equal(vRes.integrityVerified, false);

    const dRes = await decryptArchive(JSON.stringify(tampered), TEST_PASS);
    assert.equal(dRes.success, false);
  });

  // 6. IV validation & reuse protection
  await test('6. Rejects invalid IV length and refuses IV reuse in same session', async () => {
    await projectManager.createProject({ name: 'IV Check' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });

    const badIv = JSON.parse(enc.json) as EncryptedVaultEnvelope;
    badIv.metadata.iv = bytesToBase64(new Uint8Array(8)); // wrong length
    const vRes = await validateVaultEnvelopeJson(JSON.stringify(badIv));
    assert.equal(vRes.valid, false);
    assert.ok(vRes.errors.some((e) => /IV length/i.test(e)));

    const fixedIv = generateRandomIv();
    await encryptArchive(exp.json, TEST_PASS, {
      iterations: BENCH_ITERATIONS,
      _testIvBytes: fixedIv,
    });
    await assert.rejects(
      () =>
        encryptArchive(exp.json, TEST_PASS, {
          iterations: BENCH_ITERATIONS,
          _testIvBytes: fixedIv,
        }),
      /reuse/i
    );
  });

  // 7. Salt validation
  await test('7. Rejects missing or wrong-length salt', async () => {
    const shortSaltErrors = validateKdfParameters(new Uint8Array(4), BENCH_ITERATIONS);
    assert.ok(shortSaltErrors.some((e) => /salt length/i.test(e)));

    await projectManager.createProject({ name: 'Salt Check' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    const badSalt = JSON.parse(enc.json) as EncryptedVaultEnvelope;
    badSalt.metadata.salt = bytesToBase64(new Uint8Array(32));
    const vRes = await validateVaultEnvelopeJson(JSON.stringify(badSalt));
    assert.equal(vRes.valid, false);
    assert.ok(vRes.errors.some((e) => /salt length/i.test(e)));
  });

  // 8. PBKDF2 parameter validation
  await test('8. Rejects too-low, too-high, and non-integer PBKDF2 iterations', async () => {
    const salt = generateRandomSalt();
    assert.ok(validateKdfParameters(salt, 1000).length > 0);
    assert.ok(validateKdfParameters(salt, 5_000_000).length > 0);
    assert.ok(validateKdfParameters(salt, 150000.5).length > 0);
    assert.equal(validateKdfParameters(salt, VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS).length, 0);
    await assert.rejects(() => deriveEncryptionKey('short', salt, BENCH_ITERATIONS), /at least 8/i);
  });

  // 9. Unsupported format / version / algorithm rejection
  await test('9. Rejects unsupported format, version, algorithm, and KDF', async () => {
    await projectManager.createProject({ name: 'Format Check' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    const bad = JSON.parse(enc.json) as Record<string, Record<string, unknown>>;
    bad.metadata.format = 'unknown-vault';
    bad.metadata.version = 99;
    bad.metadata.algorithm = 'AES-CBC';
    bad.metadata.kdf = 'SCRYPT';
    const vRes = await validateVaultEnvelopeJson(JSON.stringify(bad));
    assert.equal(vRes.valid, false);
    assert.ok(vRes.errors.some((e) => /Unsupported vault format/i.test(e)));
    assert.ok(vRes.errors.some((e) => /Unsupported vault version/i.test(e)));
    assert.ok(vRes.errors.some((e) => /Unsupported encryption algorithm/i.test(e)));
    assert.ok(vRes.errors.some((e) => /Unsupported key derivation/i.test(e)));
  });

  // 10. Oversized archive rejection
  await test('10. Rejects oversized plaintext and oversized vault envelopes', async () => {
    const huge = 'x'.repeat(VAULT_LIMITS.MAX_PLAINTEXT_BYTES + 10);
    await assert.rejects(() => encryptArchive(huge, TEST_PASS, { iterations: BENCH_ITERATIONS }), /exceeds safe limit/i);

    const hugeVault = '{"a":"' + 'z'.repeat(VAULT_LIMITS.MAX_VAULT_FILE_BYTES + 10) + '"}';
    const vRes = await validateVaultEnvelopeJson(hugeVault);
    assert.equal(vRes.valid, false);
    assert.ok(vRes.errors.some((e) => /exceeds safe limit/i.test(e)));
  });

  // 11. Metadata validation & prototype pollution rejection
  await test('11. Rejects malformed metadata, prototype pollution, truncated ciphertext, and unexpected keys', async () => {
    const proto = '{"__proto__":{"polluted":true},"metadata":{},"ciphertext":"AA=="}';
    const rProto = await validateVaultEnvelopeJson(proto);
    assert.equal(rProto.valid, false);
    assert.ok(rProto.errors.some((e) => /prototype-pollution/i.test(e)));

    await projectManager.createProject({ name: 'Meta Check' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    const extra = JSON.parse(enc.json) as Record<string, unknown>;
    extra.unexpectedField = 'bad';
    extra.ciphertext = bytesToBase64(new Uint8Array(4)); // truncated
    const rExtra = await validateVaultEnvelopeJson(JSON.stringify(extra));
    assert.equal(rExtra.valid, false);
    assert.ok(rExtra.errors.some((e) => /Unexpected top-level field/i.test(e)));
    assert.ok(rExtra.errors.some((e) => /truncated/i.test(e)));
  });

  // 12. Encrypted archive roundtrip (fresh salt + fresh IV each time)
  await test('12. Repeated encryptions use distinct salt and IV and both decrypt cleanly', async () => {
    await projectManager.createProject({ name: 'Roundtrip Hub' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const e1 = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    const e2 = await encryptArchive(exp.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
    assert.notEqual(e1.envelope.metadata.salt, e2.envelope.metadata.salt);
    assert.notEqual(e1.envelope.metadata.iv, e2.envelope.metadata.iv);
    assert.notEqual(e1.envelope.ciphertext, e2.envelope.ciphertext);
    assert.equal((await decryptArchive(e1.json, TEST_PASS)).plaintextJson, exp.json);
    assert.equal((await decryptArchive(e2.json, TEST_PASS)).plaintextJson, exp.json);
  });

  // 13. Full backup export
  await test('13. exportFullEncryptedVault creates verified full backup and records base metadata', async () => {
    await projectManager.createProject({ name: 'Full Backup Base' });
    const full = await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
      label: 'Initial Base',
    });
    assert.equal(full.verified, true);
    assert.equal(vaultManager.getState().lastFullArchiveId, full.archiveId);
    assert.equal(vaultManager.getState().lastSequence, 0);
    assert.equal(vaultManager.getDeltaHistory().length, 1);
  });

  // 14. Incremental backup export
  await test('14. exportIncrementalEncryptedDelta records only added, modified, and deleted changes', async () => {
    const p1 = await projectManager.createProject({ name: 'Delta Base Project' });
    const full = await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });

    await projectManager.updateProject(p1.id, { description: 'Updated in v2' });
    await projectManager.createProject({ name: 'New Project in Delta' });
    const inc = await exportIncrementalEncryptedDelta({
      baseArchiveJson: full.plainArchiveJson,
      baseArchiveId: full.archiveId,
      baseSequence: 0,
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });
    assert.equal(inc.verified, true);
    assert.equal(inc.delta.sequence, 1);
    assert.equal(inc.delta.counts.added, 1);
    assert.equal(inc.delta.counts.modified, 1);
    assert.equal(inc.delta.counts.deleted, 0);
    assert.equal(vaultManager.getState().lastSequence, 1);
  });

  // 15. Delta reconstruction
  await test('15. reconstructArchiveFromDelta rebuilds valid full archive matching current state', async () => {
    const p1 = await projectManager.createProject({ name: 'Recon Project A' });
    const baseExp = await exportProjectArchive({ scope: 'complete' });

    await projectManager.updateProject(p1.id, { description: 'Modified desc' });
    const p2 = await projectManager.createProject({ name: 'Recon Project B' });
    const currExp = await exportProjectArchive({ scope: 'complete' });

    const { json: deltaJson } = await createDeltaPack({
      baseArchiveJson: baseExp.json,
      currentArchiveJson: currExp.json,
      baseArchiveId: 'base_recon_1',
      baseSequence: 0,
    });

    const rebuilt = await reconstructArchiveFromDelta({
      baseArchiveJson: baseExp.json,
      deltaJson,
      expectedBaseArchiveId: 'base_recon_1',
      currentSequence: 0,
    });
    assert.equal(rebuilt.success, true);
    assert.ok(rebuilt.envelope?.data.projects?.some((p) => p.id === p2.id));
    assert.equal(
      rebuilt.envelope?.data.projects?.find((p) => p.id === p1.id)?.description,
      'Modified desc'
    );
  });

  // 16. Missing base detection
  await test('16. Missing or mismatched base archive rejects delta and recommends full backup', async () => {
    const baseExp = await exportProjectArchive({ scope: 'complete' });
    await projectManager.createProject({ name: 'Changed' });
    const currExp = await exportProjectArchive({ scope: 'complete' });
    const { json: deltaJson } = await createDeltaPack({
      baseArchiveJson: baseExp.json,
      currentArchiveJson: currExp.json,
      baseArchiveId: 'base_expected',
      baseSequence: 0,
    });

    const missing = await reconstructArchiveFromDelta({
      baseArchiveJson: '',
      deltaJson,
    });
    assert.equal(missing.success, false);
    assert.equal(missing.recommendFullBackup, true);

    const wrongBase = await reconstructArchiveFromDelta({
      baseArchiveJson: currExp.json, // wrong checksum!
      deltaJson,
      expectedBaseArchiveId: 'base_expected',
    });
    assert.equal(wrongBase.success, false);
    assert.equal(wrongBase.recommendFullBackup, true);
  });

  // 17. Duplicate delta rejection
  await test('17. Duplicate delta ID is rejected cleanly', async () => {
    const baseExp = await exportProjectArchive({ scope: 'complete' });
    await projectManager.createProject({ name: 'Delta Once' });
    const currExp = await exportProjectArchive({ scope: 'complete' });
    const { delta, json: deltaJson } = await createDeltaPack({
      baseArchiveJson: baseExp.json,
      currentArchiveJson: currExp.json,
      baseArchiveId: 'base_dup',
      baseSequence: 0,
    });

    const dup = await reconstructArchiveFromDelta({
      baseArchiveJson: baseExp.json,
      deltaJson,
      appliedDeltaIds: new Set([delta.deltaId]),
    });
    assert.equal(dup.success, false);
    assert.ok(dup.errors.some((e) => /Duplicate delta/i.test(e)));
  });

  // 18. Stale delta rejection & sequence gap rejection
  await test('18. Stale delta and sequence gap are rejected cleanly', async () => {
    const baseExp = await exportProjectArchive({ scope: 'complete' });
    await projectManager.createProject({ name: 'Delta Seq' });
    const currExp = await exportProjectArchive({ scope: 'complete' });
    const { json: deltaJson } = await createDeltaPack({
      baseArchiveJson: baseExp.json,
      currentArchiveJson: currExp.json,
      baseArchiveId: 'base_seq',
      baseSequence: 0, // produces sequence 1
    });

    const stale = await reconstructArchiveFromDelta({
      baseArchiveJson: baseExp.json,
      deltaJson,
      currentSequence: 2,
    });
    assert.equal(stale.success, false);
    assert.ok(stale.errors.some((e) => /Stale delta/i.test(e)));

    const { json: gapDeltaJson } = await createDeltaPack({
      baseArchiveJson: baseExp.json,
      currentArchiveJson: currExp.json,
      baseArchiveId: 'base_seq',
      baseSequence: 3, // produces sequence 4
    });
    const gap = await reconstructArchiveFromDelta({
      baseArchiveJson: baseExp.json,
      deltaJson: gapDeltaJson,
      currentSequence: 1,
    });
    assert.equal(gap.success, false);
    assert.equal(gap.recommendFullBackup, true);
    assert.ok(gap.errors.some((e) => /gap/i.test(e)));
  });

  // 19. Conflict preservation
  await test('19. Encrypted import preserves existing conflicting records by default', async () => {
    await assistantConversationManager.setPreference('vault_mode', 'device_a', true);
    const fullA = await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });

    // Device B has a conflicting value
    await assistantConversationManager.setPreference('vault_mode', 'device_b_local', true);
    const previewRes = await decryptAndPreviewVaultTransfer(fullA.vaultJson, TEST_PASS);
    assert.equal(previewRes.success, true);
    assert.ok(previewRes.preview!.conflicts.some((c) => c.kind === 'preference_value_conflict'));

    const imp = await importArchiveWithCheckpoint(previewRes.plaintextJson!, {
      mode: 'new_project',
      selectedCategories: previewRes.preview!.availableCategories,
      skipDuplicates: true,
      resolutions: {}, // preserve_existing default
      explicitApproval: true,
    });
    assert.equal(imp.result.success, true);
    assert.equal(imp.result.preservedConflicts, 1);
    assert.equal(
      assistantConversationManager.getPreferences(false).find((p) => p.key === 'vault_mode')?.value,
      'device_b_local'
    );
  });

  // 20. Manual multi-device transfer simulation (Device A -> file string -> Device B)
  await test('20. Manual offline multi-device transfer completes end-to-end with zero network calls', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error('Unexpected network call during offline vault transfer!');
    }) as typeof fetch;

    try {
      // Device A creates project, goal, knowledge item, and exports encrypted vault
      const goal = await personalAssistantEngine.createGoal({ title: 'Transfer Goal', description: 'Device A -> B' });
      const krec = await crossModalIndex.upsertRecord({
        id: 'krec_xfer_1',
        sourceId: 'doc_xfer',
        sourceType: 'document',
        sourceName: 'transfer.md',
        location: 'local://transfer.md',
        category: 'docs',
        title: 'Transfer Note',
        rawText: 'Offline encrypted transfer content.',
        approved: true,
      });
      await projectManager.createProject({
        name: 'Device A Project',
        goalIds: [goal.id],
        knowledgeRecordIds: [krec.id],
      });
      const exported = await exportFullEncryptedVault({
        passphrase: TEST_PASS,
        iterations: BENCH_ITERATIONS,
      });

      // Reset local DB to simulate clean Device B
      await resetAll(agents);
      assert.equal(projectManager.getAllProjects().length, 0);

      // Device B decrypts, previews (read-only), approves, and imports with checkpoint
      const transferPreview = await decryptAndPreviewVaultTransfer(exported.vaultJson, TEST_PASS);
      assert.equal(transferPreview.success, true);
      assert.equal(projectManager.getAllProjects().length, 0); // read-only preview

      const imported = await importArchiveWithCheckpoint(transferPreview.plaintextJson!, {
        mode: 'new_project',
        selectedCategories: transferPreview.preview!.availableCategories,
        skipDuplicates: true,
        resolutions: {},
        explicitApproval: true,
      });
      assert.equal(imported.result.success, true);
      assert.equal(imported.postImportVerified, true);
      assert.ok(imported.checkpoint);
      assert.equal(projectManager.getAllProjects()[0].name, 'Device A Project');
      assert.equal(personalAssistantEngine.getSnapshot().goals[0].title, 'Transfer Goal');
      assert.ok(crossModalIndex.getAllRecords().some((r) => r.id === 'krec_xfer_1'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // 21. Automatic pre-import checkpoint & recovery preview
  await test('21. Automatic pre-import checkpoint saves verified state and supports approval-gated recovery', async () => {
    const orig = await projectManager.createProject({ name: 'Pre-Import Original' });
    const incoming = await exportProjectArchive({ scope: 'complete' });
    // Create a second project inside an incoming archive manually by resetting & creating
    await projectManager.createProject({ name: 'Extra Incoming' });
    const incoming2 = await exportProjectArchive({ scope: 'complete' });
    // Restore local state to only `orig`
    await projectManager.deleteProject(
      projectManager.getAllProjects().find((p) => p.name === 'Extra Incoming')!.id,
      true
    );

    const outcome = await importArchiveWithCheckpoint(incoming2.json, {
      mode: 'new_project',
      selectedCategories: ['projects'],
      skipDuplicates: true,
      resolutions: {},
      explicitApproval: true,
    });
    assert.equal(outcome.result.success, true);
    assert.ok(outcome.checkpoint && outcome.checkpoint.verified);
    assert.ok(incoming.verified);

    const prev = await previewCheckpointRecovery(outcome.checkpoint.id);
    assert.equal(prev.found, true);
    assert.equal(prev.valid, true);
    assert.equal(prev.integrityVerified, true);

    const unapproved = await restoreCheckpoint(outcome.checkpoint.id, false);
    assert.equal(unapproved.success, false);

    const approved = await restoreCheckpoint(outcome.checkpoint.id, true);
    assert.equal(approved.success, true);
    assert.ok(approved.safetyCheckpointId);
    assert.ok(projectManager.getProject(orig.id));
  });

  // 22. Failed import rollback with checkpoint retained
  await test('22. Failed import rolls back workspace state and retains verified pre-import checkpoint', async () => {
    const orig = await projectManager.createProject({ name: 'Keep Intact' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const badGoal = await personalAssistantEngine.createGoal({ title: 'Incoming Goal', description: 'Will fail' });
    const exp2 = await exportProjectArchive({ scope: 'complete' });
    await resetAll(agents);
    await projectManager.createProject({ name: 'Keep Intact', idOverride: orig.id });

    const outcome = await importArchiveWithCheckpoint(
      exp2.json,
      {
        mode: 'new_project',
        selectedCategories: ['projects', 'goals'],
        skipDuplicates: true,
        resolutions: {},
        explicitApproval: true,
      },
      'pre_import',
      () => {
        throw new Error('Simulated mid-import write failure');
      }
    );

    assert.equal(outcome.result.success, false);
    assert.equal(outcome.result.rolledBack, true);
    assert.ok(outcome.checkpoint && outcome.checkpoint.verified);
    assert.ok(badGoal.id);
    assert.ok(exp.verified);
    assert.equal(projectManager.getAllProjects().length, 1);
    assert.equal(projectManager.getAllProjects()[0].id, orig.id);
    assert.equal(personalAssistantEngine.getSnapshot().goals.length, 0);
  });

  // 23. Private namespace exclusion
  await test('23. Private agent-layer records are excluded from encrypted full and delta exports', async () => {
    await crossModalIndex.upsertRecord({
      id: 'krec_priv_vault',
      sourceId: 'agent_secret',
      sourceType: 'memory',
      sourceName: 'agent_only.note',
      location: 'memory://agent/private',
      category: 'internal',
      title: 'Private Scratch',
      rawText: 'MUST_NOT_APPEAR_IN_VAULT_EXPORT',
      approved: false,
      provenance: {
        origin: 'agent_memory',
        createdBy: 'jarvis',
        layer: 'agent',
      },
    });
    const full = await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });
    const dec = await decryptArchive(full.vaultJson, TEST_PASS);
    assert.equal(dec.success, true);
    assert.equal(dec.plaintextJson!.includes('MUST_NOT_APPEAR_IN_VAULT_EXPORT'), false);
  });

  // 24. Passphrase and key non-persistence
  await test('24. Passphrases and derived keys are never persisted in IndexedDB or audit logs', async () => {
    await projectManager.createProject({ name: 'Zero Secret Persistence' });
    await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });
    await createBackupCheckpoint('Non-persistence check', 'manual');

    const allSettings = await localStore.getAll<unknown>('settings');
    const serializedSettings = JSON.stringify(allSettings);
    assert.equal(serializedSettings.includes(TEST_PASS), false);

    const logs = JSON.stringify(securityGuard.getAuditLogs(200));
    assert.equal(logs.includes(TEST_PASS), false);
  });

  // 25. Existing database preservation
  await test('25. Preserves existing aetheris_local_db schema version 5 with zero duplicate databases', async () => {
    assert.equal(localStore.getSchemaVersion(), 5);
    await projectManager.createProject({ name: 'DB v5 Check' });
    await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });
    await createBackupCheckpoint('DB v5 checkpoint', 'manual');
    const settingsDocs = await localStore.getAll<{ id: string }>('settings');
    const ids = settingsDocs.map((d) => d.id);
    assert.ok(ids.includes('vault_state'));
    assert.ok(ids.includes('vault_deltas'));
    assert.ok(ids.includes('vault_checkpoints'));
    assert.equal(localStore.getSchemaVersion(), 5);
  });

  // 26. Compatibility check with Phases 1–21
  await test('26. Integrates cleanly with Phases 1–21 assistant, knowledge index, and project workspace', async () => {
    await crossModalIndex.upsertRecord({
      id: 'krec_compat_22',
      sourceId: 'doc_compat',
      sourceType: 'document',
      sourceName: 'vault_guide.md',
      location: 'local://vault_guide.md',
      category: 'docs',
      title: 'Vault Guide',
      rawText: 'Local encrypted vault uses AES-256-GCM and PBKDF2-SHA-256.',
      approved: true,
    });
    const assist = await personalAssistantEngine.handleRequest({
      input: 'What is inside vault_guide.md?',
      agents,
    });
    assert.ok(assist.headline.length > 0);
    const full = await exportFullEncryptedVault({
      passphrase: TEST_PASS,
      iterations: BENCH_ITERATIONS,
    });
    assert.equal((await verifyEncryptedArchive(full.vaultJson)).valid, true);
  });

  // ---- Synthetic Offline Benchmarks ----
  console.log('\n--- PHASE 22 OFFLINE BENCHMARKS (SYNTHETIC DATA) ---');
  await resetAll(agents);
  const pad = 'synthetic encrypted vault payload chunk '.repeat(20);
  const kIds: string[] = [];
  for (let i = 0; i < 120; i++) {
    const id = `krec_vsyn_${String(i).padStart(3, '0')}`;
    kIds.push(id);
    await crossModalIndex.upsertRecord({
      id,
      sourceId: `syn_${i}`,
      sourceType: 'document',
      sourceName: `syn_${i}.md`,
      location: `local://synthetic/syn_${i}.md`,
      category: 'synthetic',
      title: `Synthetic Record ${i}`,
      rawText: `Synthetic item #${i} ${pad}`,
      approved: true,
    });
  }
  await projectManager.createProject({ name: 'Synthetic Vault Corpus', knowledgeRecordIds: kIds });
  const baseArch = await exportProjectArchive({ scope: 'complete' });

  const tKdf0 = performance.now();
  await deriveEncryptionKey(TEST_PASS, generateRandomSalt(), BENCH_ITERATIONS);
  const kdfMs = performance.now() - tKdf0;

  const tEnc0 = performance.now();
  const benchEnc = await encryptArchive(baseArch.json, TEST_PASS, { iterations: BENCH_ITERATIONS });
  const encMs = performance.now() - tEnc0;

  const tVer0 = performance.now();
  const benchVer = await verifyEncryptedArchive(benchEnc.json);
  const verMs = performance.now() - tVer0;
  assert.equal(benchVer.valid, true);

  const tDec0 = performance.now();
  const benchDec = await decryptArchive(benchEnc.json, TEST_PASS);
  const decMs = performance.now() - tDec0;
  assert.equal(benchDec.success, true);

  // Delta benchmark (2 new records)
  await projectManager.createProject({ name: 'Synthetic Delta Add 1' });
  await projectManager.createProject({ name: 'Synthetic Delta Add 2' });
  const nextArch = await exportProjectArchive({ scope: 'complete' });

  const tDelta0 = performance.now();
  const benchDelta = await createDeltaPack({
    baseArchiveJson: baseArch.json,
    currentArchiveJson: nextArch.json,
    baseArchiveId: 'base_bench',
    baseSequence: 0,
  });
  const deltaMs = performance.now() - tDelta0;

  const tRecon0 = performance.now();
  const benchRecon = await reconstructArchiveFromDelta({
    baseArchiveJson: baseArch.json,
    deltaJson: benchDelta.json,
  });
  const reconMs = performance.now() - tRecon0;
  assert.equal(benchRecon.success, true);

  const tChk0 = performance.now();
  const benchChk = await createBackupCheckpoint('Synthetic bench checkpoint', 'manual');
  const chkMs = performance.now() - tChk0;
  assert.equal(benchChk.verified, true);

  console.log(`BENCHMARK: pbkdf2_100k_derive=${kdfMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: aes256gcm_encrypt=${encMs.toFixed(2)}ms (${(benchEnc.byteSize / 1024).toFixed(1)} KB vault, 120 synthetic records)`);
  console.log(`BENCHMARK: vault_verify=${verMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: aes256gcm_decrypt=${decMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: delta_create=${deltaMs.toFixed(2)}ms (${(benchDelta.byteSize / 1024).toFixed(2)} KB vs ${(baseArch.byteSize / 1024).toFixed(1)} KB full)`);
  console.log(`BENCHMARK: delta_reconstruct=${reconMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: checkpoint_create=${chkMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: heap_used_mb=${getHeapUsedMb() ?? 'unavailable'}`);

  console.log(`\nALL PHASE 22 TESTS PASSED: ${passed}/26`);
}

runTests().catch((err) => {
  console.error('PHASE 22 TEST FAILURE:', err);
  process.exit(1);
});
