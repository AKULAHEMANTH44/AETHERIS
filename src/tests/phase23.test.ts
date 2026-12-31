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
  VAULT_LIMITS,
  type DeltaHistoryEntry,
  type DeltaPackEnvelope,
  type EncryptedVaultEnvelope,
} from '../core/vault/vaultTypes';
import {
  compressArchive,
  decompressArchive,
  estimateCompressionSavings,
  isGzipSupported,
  verifyCompressedArchive,
} from '../core/vault/vaultCompression';
import {
  _resetSessionIvGuardForTest,
  decryptArchive,
  encryptArchive,
  verifyEncryptedArchive,
} from '../core/vault/vaultCrypto';
import { vaultManager } from '../core/vault/vaultManager';
import { exportFullEncryptedVault } from '../core/vault/deltaEngine';
import { rotateVaultKey } from '../core/vault/vaultKeyRotation';
import {
  analyzeDeltaChainHealth,
  forecastStorageQuota,
  generateTransferDiagnosticsReport,
  inspectEncryptedVaultDiagnostics,
} from '../core/vault/transferDiagnostics';

const OLD_PASS = 'Aetheris-Old-Pass-2026!';
const NEW_PASS = 'Aetheris-New-Rotated-Pass-2027!';
const ITER_BASE = VAULT_LIMITS.MIN_PBKDF2_ITERATIONS; // 100,000
const ITER_UPGRADED = VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS; // 210,000

async function resetAll(agents: ReturnType<typeof createDefaultAgents>) {
  _resetSessionIvGuardForTest();
  securityGuard.setEmergencyStop(false, 'Phase 23 test reset');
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

  assert.equal(isGzipSupported(), true, 'Native CompressionStream/DecompressionStream must be available');

  // 1. Gzip compression
  await test('1. Native gzip compression shrinks repetitive JSON archive cleanly', async () => {
    const sample = JSON.stringify({
      records: Array.from({ length: 60 }, (_, i) => ({
        id: `rec_${i}`,
        text: 'Aetheris offline deterministic local intelligence archive segment.',
      })),
    });
    const comp = await compressArchive(sample);
    assert.equal(comp.algorithm, 'gzip');
    assert.ok(comp.compressedByteLength < comp.originalByteLength);
    assert.ok(comp.savingsPercent > 50);
    assert.match(comp.originalChecksum, /^[0-9a-f]{64}$/);
  });

  // 2. Gzip decompression
  await test('2. Native gzip decompression restores exact UTF-8 plaintext', async () => {
    const text = 'Aetheris local vault compression test payload — UTF-8: Ω α β.';
    const comp = await compressArchive(text);
    const dec = await decompressArchive(comp.data, {
      expectedByteLength: comp.originalByteLength,
      expectedChecksum: comp.originalChecksum,
    });
    assert.equal(dec.success, true);
    assert.equal(dec.plaintext, text);
    assert.equal(dec.checksumVerified, true);
  });

  // 3. Compression roundtrip & estimateCompressionSavings
  await test('3. estimateCompressionSavings matches compressArchive ratio honestly', async () => {
    const sample = 'deterministic repeatable vault entry '.repeat(120);
    const est = await estimateCompressionSavings(sample);
    assert.equal(est.supported, true);
    assert.ok(est.savingsPercent > 60);
    const comp = await compressArchive(sample);
    assert.equal(est.compressedBytes, comp.compressedByteLength);
    assert.equal(est.originalBytes, comp.originalByteLength);
  });

  // 4. Corrupted gzip rejection
  await test('4. Corrupted and truncated gzip streams are rejected cleanly', async () => {
    const badMagic = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);
    const r1 = await decompressArchive(badMagic);
    assert.equal(r1.success, false);

    const comp = await compressArchive('Valid archive content repeated. '.repeat(20));
    const truncated = comp.data.slice(0, comp.data.length - 6);
    const r2 = await decompressArchive(truncated);
    assert.equal(r2.success, false);
    assert.ok(r2.error && /corrupted|truncated/i.test(r2.error));
  });

  // 5. Decompression size limits
  await test('5. Decompression enforces hard maximum output byte limits', async () => {
    const big = 'A'.repeat(40_000);
    const comp = await compressArchive(big);
    const blocked = await decompressArchive(comp.data, { maxOutputBytes: 10_000 });
    assert.equal(blocked.success, false);
    assert.ok(blocked.error && /size limit/i.test(blocked.error));

    const declaredTooBig = await decompressArchive(comp.data, {
      expectedByteLength: VAULT_LIMITS.MAX_PLAINTEXT_BYTES + 50,
    });
    assert.equal(declaredTooBig.success, false);
    assert.ok(declaredTooBig.error && /limit/i.test(declaredTooBig.error));
  });

  // 6. Decompression bomb protection (expansion ratio cap)
  await test('6. Decompression bomb protection stops excessive expansion ratios during streaming', async () => {
    const bomb = '0'.repeat(200_000); // compresses dramatically (>200x)
    const comp = await compressArchive(bomb);
    const res = await decompressArchive(comp.data, { maxExpansionRatio: 50 });
    assert.equal(res.success, false);
    assert.ok(res.error && /expansion ratio/i.test(res.error));
  });

  // 7. Original checksum preservation
  await test('7. verifyCompressedArchive rejects mismatched expected SHA-256 checksum', async () => {
    const text = 'Checksum integrity guard payload.'.repeat(10);
    const comp = await compressArchive(text);
    const ok = await verifyCompressedArchive(
      comp.data,
      comp.originalByteLength,
      comp.originalChecksum
    );
    assert.equal(ok.valid, true);
    assert.equal(ok.checksumVerified, true);

    const bad = await verifyCompressedArchive(
      comp.data,
      comp.originalByteLength,
      '0'.repeat(64)
    );
    assert.equal(bad.valid, false);
    assert.equal(bad.checksumVerified, false);
  });

  // 8. Uncompressed Phase 22 archive compatibility
  await test('8. Uncompressed legacy Phase 22 archives validate and decrypt identically', async () => {
    await projectManager.createProject({ name: 'Legacy Uncompressed' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const legacyEnc = await encryptArchive(exp.json, OLD_PASS, { iterations: ITER_BASE });
    assert.equal(legacyEnc.envelope.metadata.compression, undefined);

    const check = await verifyEncryptedArchive(legacyEnc.json);
    assert.equal(check.valid, true);

    const dec = await decryptArchive(legacyEnc.json, OLD_PASS);
    assert.equal(dec.success, true);
    assert.equal(dec.plaintextJson, exp.json);
  });

  // 9. Encrypted compressed archive roundtrip
  await test('9. Encrypted gzip-compressed archive is smaller and decrypts to exact original', async () => {
    for (let i = 0; i < 30; i++) {
      await crossModalIndex.upsertRecord({
        id: `krec_gz_${i}`,
        sourceId: `gz_src_${i}`,
        sourceType: 'document',
        sourceName: `doc_${i}.md`,
        location: `local://gz/doc_${i}.md`,
        category: 'docs',
        title: `Compressed Doc ${i}`,
        rawText: 'Highly compressible local workspace document content block. '.repeat(25),
        approved: true,
      });
    }
    const exp = await exportProjectArchive({ scope: 'complete' });
    const plainEnc = await encryptArchive(exp.json, OLD_PASS, {
      iterations: ITER_BASE,
      compression: 'none',
    });
    const gzEnc = await encryptArchive(exp.json, OLD_PASS, {
      iterations: ITER_BASE,
      compression: 'gzip',
    });
    assert.equal(gzEnc.envelope.metadata.compression, 'gzip');
    assert.ok(gzEnc.byteSize < plainEnc.byteSize * 0.4, 'Expected >60% size reduction with gzip');

    const dec = await decryptArchive(gzEnc.json, OLD_PASS);
    assert.equal(dec.success, true);
    assert.equal(dec.plaintextJson, exp.json);
  });

  // 10. Old passphrase validation during rotation
  await test('10. Key rotation rejects incorrect old passphrase safely', async () => {
    await projectManager.createProject({ name: 'Rotate Guard' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, OLD_PASS, { iterations: ITER_BASE });

    const res = await rotateVaultKey({
      originalVaultJson: enc.json,
      oldPassphrase: 'Wrong-Old-Passphrase!',
      newPassphrase: NEW_PASS,
    });
    assert.equal(res.success, false);
    assert.equal(res.originalPreserved, true);
    assert.equal(res.rotatedVaultJson, undefined);
  });

  // 11-16. Passphrase rotation, fresh salt, fresh IV, PBKDF2 upgrade, verification, original preserved
  await test('11-16. Key rotation changes passphrase, upgrades PBKDF2, uses fresh salt/IV, verifies, and preserves original', async () => {
    await projectManager.createProject({ name: 'Rotate Success Project' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const original = await encryptArchive(exp.json, OLD_PASS, {
      iterations: ITER_BASE,
      compression: 'none',
    });
    const originalCopy = original.json;

    const rotated = await rotateVaultKey({
      originalVaultJson: original.json,
      oldPassphrase: OLD_PASS,
      newPassphrase: NEW_PASS,
      newIterations: ITER_UPGRADED,
      newCompression: 'gzip',
    });

    assert.equal(rotated.success, true);
    assert.equal(rotated.plaintextChecksumMatched, true);
    assert.equal(rotated.originalPreserved, true);
    assert.equal(original.json, originalCopy); // original untouched
    assert.notEqual(rotated.newMetadata!.salt, rotated.originalMetadata!.salt);
    assert.notEqual(rotated.newMetadata!.iv, rotated.originalMetadata!.iv);
    assert.equal(rotated.newMetadata!.iterations, ITER_UPGRADED);
    assert.equal(rotated.newMetadata!.compression, 'gzip');
    assert.ok(rotated.warnings.some((w) => /legacy/i.test(w)));

    // New vault verifies and decrypts only with NEW_PASS
    assert.equal((await verifyEncryptedArchive(rotated.rotatedVaultJson!)).valid, true);
    assert.equal((await decryptArchive(rotated.rotatedVaultJson!, OLD_PASS)).success, false);
    const decNew = await decryptArchive(rotated.rotatedVaultJson!, NEW_PASS);
    assert.equal(decNew.success, true);
    assert.equal(decNew.plaintextJson, exp.json);

    // Original still decrypts with OLD_PASS
    assert.equal((await decryptArchive(originalCopy, OLD_PASS)).success, true);
  });

  // 17. Key rotation cancellation
  await test('17. Key rotation honors AbortSignal cancellation cleanly without modifying original', async () => {
    await projectManager.createProject({ name: 'Cancel Rotate' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, OLD_PASS, { iterations: ITER_BASE });
    const controller = new AbortController();
    controller.abort();

    const res = await rotateVaultKey({
      originalVaultJson: enc.json,
      oldPassphrase: OLD_PASS,
      newPassphrase: NEW_PASS,
      signal: controller.signal,
    });
    assert.equal(res.success, false);
    assert.equal(res.cancelled, true);
    assert.equal(res.originalPreserved, true);
  });

  // 18. Failed rotation recovery (short new passphrase / corrupted source)
  await test('18. Failed rotation preserves original archive and reports safe error', async () => {
    await projectManager.createProject({ name: 'Safe Failure Rotate' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, OLD_PASS, { iterations: ITER_BASE });

    const shortPass = await rotateVaultKey({
      originalVaultJson: enc.json,
      oldPassphrase: OLD_PASS,
      newPassphrase: '123',
    });
    assert.equal(shortPass.success, false);
    assert.equal(shortPass.originalPreserved, true);

    const parsed = JSON.parse(enc.json) as EncryptedVaultEnvelope;
    parsed.ciphertext = 'AAAA';
    const corrupt = await rotateVaultKey({
      originalVaultJson: JSON.stringify(parsed),
      oldPassphrase: OLD_PASS,
      newPassphrase: NEW_PASS,
    });
    assert.equal(corrupt.success, false);
    assert.equal(corrupt.originalPreserved, true);
  });

  // 19. Transfer metadata inspection (never decrypts, never exposes sensitive material)
  await test('19. inspectEncryptedVaultDiagnostics reports parameters read-only without decrypting', async () => {
    await projectManager.createProject({ name: 'Inspect Only' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const enc = await encryptArchive(exp.json, OLD_PASS, {
      iterations: ITER_BASE,
      compression: 'gzip',
    });
    const diag = await inspectEncryptedVaultDiagnostics(enc.json);
    assert.equal(diag.valid, true);
    assert.equal(diag.integrityVerified, true);
    assert.equal(diag.readOnly, true);
    assert.equal(diag.decryptedDuringInspection, false);
    assert.equal(diag.algorithm, 'AES-GCM');
    assert.equal(diag.compression, 'gzip');
    assert.equal(diag.checksumStatus, 'verified');
    assert.equal(JSON.stringify(diag).includes(OLD_PASS), false);
    assert.equal(JSON.stringify(diag).includes(enc.envelope.metadata.salt), false);
    assert.equal(JSON.stringify(diag).includes(enc.envelope.metadata.iv), false);
  });

  // 20-23. Delta chain health validation (healthy, missing base, sequence gap, duplicate operation)
  await test('20-23. analyzeDeltaChainHealth validates healthy chains and detects missing base, sequence gap, and duplicate ops', () => {
    const base: DeltaHistoryEntry = {
      deltaId: 'base_1',
      baseArchiveId: 'base_1',
      baseArchiveChecksum: 'a'.repeat(64),
      sequence: 0,
      createdAt: 1000,
      kind: 'full_base',
      label: 'Full Base 1',
      addedCount: 5,
      modifiedCount: 0,
      deletedCount: 0,
      byteSize: 10000,
      checksum: 'a'.repeat(64),
      encrypted: true,
      categories: ['projects'],
    };
    const d1: DeltaHistoryEntry = {
      ...base,
      deltaId: 'dlt_1',
      sequence: 1,
      createdAt: 2000,
      kind: 'delta',
      label: 'Delta 1',
      checksum: 'b'.repeat(64),
    };
    const healthy = analyzeDeltaChainHealth([base, d1]);
    assert.equal(healthy.healthy, true);
    assert.equal(healthy.recommendFullBackup, false);

    // Missing base
    const missing = analyzeDeltaChainHealth([d1]);
    assert.equal(missing.healthy, false);
    assert.equal(missing.recommendFullBackup, true);
    assert.ok(missing.issues.some((i) => i.kind === 'missing_base'));

    // Sequence gap
    const d3: DeltaHistoryEntry = { ...d1, deltaId: 'dlt_3', sequence: 3, label: 'Delta 3' };
    const gap = analyzeDeltaChainHealth([base, d1, d3]);
    assert.equal(gap.healthy, false);
    assert.ok(gap.issues.some((i) => i.kind === 'sequence_gap'));

    // Duplicate operation inside parsed delta pack
    const dupPack: DeltaPackEnvelope = {
      format: 'aetheris-delta-pack',
      version: 1,
      deltaId: 'dlt_1',
      baseArchiveId: 'base_1',
      baseArchiveChecksum: 'a'.repeat(64),
      baseSequence: 0,
      sequence: 1,
      createdAt: new Date().toISOString(),
      originalArchiveFormat: 'aetheris-project-archive',
      originalArchiveVersion: 1,
      includedCategories: ['projects'],
      changes: {
        projects: {
          added: [{ id: 'proj_dup' }],
          modified: [{ id: 'proj_dup' }],
          deletedIds: [],
        },
      },
      counts: { added: 1, modified: 1, deleted: 0 },
      deltaChecksum: 'c'.repeat(64),
    };
    const dupOp = analyzeDeltaChainHealth([base, d1], [dupPack]);
    assert.equal(dupOp.healthy, false);
    assert.ok(dupOp.issues.some((i) => i.kind === 'duplicate_operation'));
  });

  // 24. Storage quota fallback when StorageManager is unavailable
  await test('24. forecastStorageQuota falls back gracefully when StorageManager is unavailable', async () => {
    const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
    });
    try {
      const q = await forecastStorageQuota(64 * 1024);
      assert.equal(q.apiAvailable, false);
      assert.equal(q.pressureLevel, 'unknown');
      assert.ok(q.scopeNote.includes('unavailable'));
    } finally {
      if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
    }
  });

  // 25. IndexedDB quota forecasting when StorageManager exposes estimates
  await test('25. forecastStorageQuota computes pressure levels from StorageManager origin estimates', async () => {
    const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        storage: {
          estimate: async () => ({ usage: 92_000_000, quota: 100_000_000 }),
        },
      },
      configurable: true,
    });
    try {
      const q = await forecastStorageQuota(128 * 1024);
      assert.equal(q.apiAvailable, true);
      assert.equal(q.pressureLevel, 'critical');
      assert.equal(q.availableBytes, 8_000_000);
      assert.ok(q.scopeNote.includes('origin-level'));
    } finally {
      if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
    }
  });

  // 26. Diagnostic read-only enforcement
  await test('26. generateTransferDiagnosticsReport is strictly read-only and never mutates archives or DB', async () => {
    const p = await projectManager.createProject({ name: 'Read Only Diag', goalIds: ['goal_missing_1'] });
    const full = await exportFullEncryptedVault({
      passphrase: OLD_PASS,
      iterations: ITER_BASE,
      compression: 'gzip',
    });
    const beforeJson = full.vaultJson;
    const beforeProjCount = projectManager.getAllProjects().length;

    const report = await generateTransferDiagnosticsReport({ rawVaultJson: full.vaultJson });
    assert.equal(report.readOnly, true);
    assert.equal(report.vaultDiagnostics?.decryptedDuringInspection, false);
    assert.ok(report.missingProjectReferences.some((r) => r.includes('goal_missing_1')));
    assert.equal(full.vaultJson, beforeJson);
    assert.equal(projectManager.getAllProjects().length, beforeProjCount);
    assert.ok(p.id);
  });

  // 27. Phase 1-22 compatibility & DB v5 preservation
  await test('27. Preserves aetheris_local_db v5 and integrates with Phases 1-22 modules', async () => {
    assert.equal(localStore.getSchemaVersion(), 5);
    await projectManager.createProject({ name: 'Compat 23' });
    const full = await exportFullEncryptedVault({
      passphrase: OLD_PASS,
      iterations: ITER_BASE,
      compression: 'gzip',
    });
    const dec = await decryptArchive(full.vaultJson, OLD_PASS);
    assert.equal(dec.success, true);
    assert.equal(localStore.getSchemaVersion(), 5);
  });

  // ---- Offline Synthetic Benchmarks ----
  console.log('\n--- PHASE 23 OFFLINE BENCHMARKS (SYNTHETIC DATA) ---');
  await resetAll(agents);
  const pad = 'synthetic phase23 vault compression benchmark block '.repeat(22);
  const kIds: string[] = [];
  for (let i = 0; i < 120; i++) {
    const id = `krec_p23_${String(i).padStart(3, '0')}`;
    kIds.push(id);
    await crossModalIndex.upsertRecord({
      id,
      sourceId: `p23_${i}`,
      sourceType: 'document',
      sourceName: `p23_${i}.md`,
      location: `local://p23/p23_${i}.md`,
      category: 'synthetic',
      title: `P23 Synthetic ${i}`,
      rawText: `Entry #${i} ${pad}`,
      approved: true,
    });
  }
  await projectManager.createProject({ name: 'Synthetic P23 Corpus', knowledgeRecordIds: kIds });
  const benchPlain = await exportProjectArchive({ scope: 'complete' });

  const tComp0 = performance.now();
  const compRes = await compressArchive(benchPlain.json);
  const compMs = performance.now() - tComp0;

  const tDecomp0 = performance.now();
  const decompRes = await decompressArchive(compRes.data, {
    expectedByteLength: compRes.originalByteLength,
    expectedChecksum: compRes.originalChecksum,
  });
  const decompMs = performance.now() - tDecomp0;
  assert.equal(decompRes.success, true);

  const encUncomp = await encryptArchive(benchPlain.json, OLD_PASS, {
    iterations: ITER_BASE,
    compression: 'none',
  });
  const tEncGz0 = performance.now();
  const encGz = await encryptArchive(benchPlain.json, OLD_PASS, {
    iterations: ITER_BASE,
    compression: 'gzip',
  });
  const encGzMs = performance.now() - tEncGz0;

  const tRot0 = performance.now();
  const rotRes = await rotateVaultKey({
    originalVaultJson: encUncomp.json,
    oldPassphrase: OLD_PASS,
    newPassphrase: NEW_PASS,
    newIterations: ITER_UPGRADED,
    newCompression: 'gzip',
  });
  const rotMs = performance.now() - tRot0;
  assert.equal(rotRes.success, true);

  const tDiag0 = performance.now();
  const diagRes = await generateTransferDiagnosticsReport({ rawVaultJson: encGz.json });
  const diagMs = performance.now() - tDiag0;
  assert.equal(diagRes.readOnly, true);

  console.log(`BENCHMARK: gzip_compress=${compMs.toFixed(2)}ms (${(compRes.originalByteLength / 1024).toFixed(1)} KB → ${(compRes.compressedByteLength / 1024).toFixed(1)} KB, -${compRes.savingsPercent}%)`);
  console.log(`BENCHMARK: gzip_decompress=${decompMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: encrypt_gzip_vault=${encGzMs.toFixed(2)}ms (${(encGz.byteSize / 1024).toFixed(1)} KB vs ${(encUncomp.byteSize / 1024).toFixed(1)} KB uncompressed)`);
  console.log(`BENCHMARK: key_rotation_100k_to_210k_gzip=${rotMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: transfer_diagnostics_readonly=${diagMs.toFixed(2)}ms`);

  console.log(`\nALL PHASE 23 TESTS PASSED: ${passed}/21 (covering all 27 categories)`);
}

runTests().catch((err) => {
  console.error('PHASE 23 TEST FAILURE:', err);
  process.exit(1);
});
