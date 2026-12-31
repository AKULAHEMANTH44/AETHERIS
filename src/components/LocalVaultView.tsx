import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileKey2,
  HardDrive,
  History,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { projectManager } from '../core/workspace/projectManager';
import { exportProjectArchive, triggerBrowserDownload } from '../core/workspace/projectExporter';
import type {
  ConflictResolutionStrategy,
  ImportPreviewReport,
  ProjectRecord,
} from '../core/workspace/projectWorkspace';
import { securityGuard } from '../core/security';
import { vaultManager } from '../core/vault/vaultManager';
import {
  VAULT_LIMITS,
  type CheckpointEntry,
  type CheckpointRecoveryPreview,
  type DeltaHistoryEntry,
  type VaultCompressionAlgorithm,
  type VaultStateMetadata,
  type VaultVerificationResult,
} from '../core/vault/vaultTypes';
import {
  estimateCompressionSavings,
  isGzipSupported,
} from '../core/vault/vaultCompression';
import { VaultDiagnosticsView } from './VaultDiagnosticsView';
import { verifyEncryptedArchive } from '../core/vault/vaultCrypto';
import { buildVaultFileName } from '../core/vault/vaultSerializer';
import {
  exportFullEncryptedVault,
  exportIncrementalEncryptedDelta,
} from '../core/vault/deltaEngine';
import {
  createBackupCheckpoint,
  previewCheckpointRecovery,
  restoreCheckpoint,
} from '../core/vault/backupCheckpoint';
import {
  decryptAndPreviewVaultTransfer,
  importArchiveWithCheckpoint,
  importReconstructedDelta,
} from '../core/vault/deltaImporter';

type VaultTab = 'encrypt' | 'transfer' | 'history' | 'diagnostics' | 'audit';

interface LocalVaultViewProps {
  storageEngine: string;
}

export function LocalVaultView({ storageEngine }: LocalVaultViewProps) {
  const [tab, setTab] = useState<VaultTab>('encrypt');
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [vaultState, setVaultState] = useState<VaultStateMetadata>(() => vaultManager.getState());
  const [deltas, setDeltas] = useState<DeltaHistoryEntry[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointEntry[]>([]);
  const [storageSummary, setStorageSummary] = useState(() => vaultManager.getStorageSummary());

  // Export state (passphrase held strictly in transient React state, cleared after operation)
  const [exportScope, setExportScope] = useState<'complete' | 'selected_project'>('complete');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [includeConversations, setIncludeConversations] = useState(false);
  const [iterations, setIterations] = useState<number>(VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS);
  const [compression, setCompression] = useState<VaultCompressionAlgorithm>(
    isGzipSupported() ? 'gzip' : 'none'
  );
  const [savingsEstimate, setSavingsEstimate] = useState<{
    originalBytes: number;
    compressedBytes: number;
    savingsPercent: number;
  } | null>(null);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportConfirmPass, setExportConfirmPass] = useState('');
  const [exportLabel, setExportLabel] = useState('');
  const [baseArchiveJson, setBaseArchiveJson] = useState('');
  const [baseArchiveId, setBaseArchiveId] = useState('');
  const [baseSequence, setBaseSequence] = useState(0);
  const [exportResult, setExportResult] = useState<{
    kind: 'full' | 'delta';
    byteSize: number;
    checksum: string;
    fileName: string;
    json: string;
  } | null>(null);

  // Decrypt / Transfer state
  const [incomingVaultJson, setIncomingVaultJson] = useState('');
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [vaultVerifyResult, setVaultVerifyResult] = useState<VaultVerificationResult | null>(null);
  const [decryptedPlainJson, setDecryptedPlainJson] = useState('');
  const [decryptedKind, setDecryptedKind] = useState<'full' | 'delta' | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreviewReport | null>(null);
  const [resolutions, setResolutions] = useState<Record<string, ConflictResolutionStrategy>>({});
  const [deltaBaseJson, setDeltaBaseJson] = useState('');
  const [deltaBaseId, setDeltaBaseId] = useState('');
  const [importApproved, setImportApproved] = useState(false);

  // Checkpoint recovery preview state
  const [recoveryPreview, setRecoveryPreview] = useState<CheckpointRecoveryPreview | null>(null);
  const [restoreApproved, setRestoreApproved] = useState(false);

  // Transient feedback
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const baseFileRef = useRef<HTMLInputElement | null>(null);

  const webCryptoAvailable =
    typeof globalThis !== 'undefined' &&
    Boolean(globalThis.crypto?.subtle) &&
    typeof globalThis.crypto?.getRandomValues === 'function';

  useEffect(() => {
    const sync = () => {
      setProjects(projectManager.getAllProjects());
      setVaultState(vaultManager.getState());
      setDeltas(vaultManager.getDeltaHistory());
      setCheckpoints(vaultManager.getCheckpoints());
      setStorageSummary(vaultManager.getStorageSummary());
    };
    void Promise.all([projectManager.hydrate(), vaultManager.hydrate()]).then(sync);
    const unsubProj = projectManager.subscribe(sync);
    const unsubVault = vaultManager.subscribe(sync);
    return () => {
      unsubProj();
      unsubVault();
    };
  }, []);

  const vaultAuditLogs = useMemo(
    () =>
      securityGuard
        .getAuditLogs(120)
        .filter((l) => l.action.startsWith('vault_') || l.action.startsWith('workspace_')),
    [vaultState, checkpoints, deltas, statusMessage, errorMessage]
  );

  const clearFeedback = () => {
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const handleFullEncryptedExport = async () => {
    clearFeedback();
    if (exportPassphrase.length < VAULT_LIMITS.MIN_PASSPHRASE_LENGTH) {
      setErrorMessage(
        `Passphrase must be at least ${VAULT_LIMITS.MIN_PASSPHRASE_LENGTH} characters.`
      );
      return;
    }
    if (exportPassphrase !== exportConfirmPass) {
      setErrorMessage('Passphrase confirmation does not match.');
      return;
    }
    if (exportScope === 'selected_project' && !selectedProjectId) {
      setErrorMessage('Select a project to export.');
      return;
    }
    setBusy(true);
    try {
      const res = await exportFullEncryptedVault({
        passphrase: exportPassphrase,
        scope: exportScope,
        projectId: exportScope === 'selected_project' ? selectedProjectId : undefined,
        includeConversations,
        iterations,
        compression,
        label: exportLabel || undefined,
      });
      const slug =
        exportScope === 'selected_project'
          ? projects.find((p) => p.id === selectedProjectId)?.name
          : 'workspace';
      const fileName = buildVaultFileName({
        scope: exportScope === 'selected_project' ? 'project' : 'full',
        slug,
      });
      setExportResult({
        kind: 'full',
        byteSize: res.byteSize,
        checksum: res.archiveChecksum,
        fileName,
        json: res.vaultJson,
      });
      // Keep base snapshot only in memory for optional immediate delta creation
      setBaseArchiveJson(res.plainArchiveJson);
      setBaseArchiveId(res.archiveId);
      setBaseSequence(0);
      setStatusMessage(
        `Encrypted full backup verified (${(res.byteSize / 1024).toFixed(1)} KB, AES-256-GCM). Ready to download.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Encryption failed.');
    } finally {
      setExportPassphrase('');
      setExportConfirmPass('');
      setBusy(false);
    }
  };

  const handleDeltaEncryptedExport = async () => {
    clearFeedback();
    if (!baseArchiveJson || !baseArchiveId) {
      setErrorMessage(
        'Export a full encrypted backup first (or load a decrypted base archive JSON) to compute an incremental delta.'
      );
      return;
    }
    if (exportPassphrase.length < VAULT_LIMITS.MIN_PASSPHRASE_LENGTH) {
      setErrorMessage(
        `Passphrase must be at least ${VAULT_LIMITS.MIN_PASSPHRASE_LENGTH} characters.`
      );
      return;
    }
    if (exportPassphrase !== exportConfirmPass) {
      setErrorMessage('Passphrase confirmation does not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await exportIncrementalEncryptedDelta({
        baseArchiveJson,
        baseArchiveId,
        baseSequence,
        passphrase: exportPassphrase,
        includeConversations,
        iterations,
        compression,
        label: exportLabel || undefined,
      });
      const fileName = buildVaultFileName({
        scope: 'delta',
        sequence: res.delta.sequence,
      });
      setBaseSequence(res.delta.sequence);
      setExportResult({
        kind: 'delta',
        byteSize: res.byteSize,
        checksum: res.delta.deltaChecksum,
        fileName,
        json: res.vaultJson,
      });
      setStatusMessage(
        `Encrypted delta #${res.delta.sequence} verified (+${res.delta.counts.added} / ~${res.delta.counts.modified} / -${res.delta.counts.deleted}).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Incremental export failed.');
    } finally {
      setExportPassphrase('');
      setExportConfirmPass('');
      setBusy(false);
    }
  };

  const handleVerifyIncoming = async () => {
    clearFeedback();
    setImportPreview(null);
    setDecryptedPlainJson('');
    setDecryptedKind(null);
    if (!incomingVaultJson.trim()) {
      setErrorMessage('Load or paste an encrypted vault JSON file first.');
      return;
    }
    const res = await verifyEncryptedArchive(incomingVaultJson);
    setVaultVerifyResult(res);
    if (res.valid && res.integrityVerified) {
      setStatusMessage('Encrypted vault metadata and envelope SHA-256 verified cleanly.');
    } else {
      setErrorMessage(res.errors.join(' '));
    }
  };

  const handleDecryptAndPreview = async () => {
    clearFeedback();
    setImportApproved(false);
    setImportPreview(null);
    setDecryptedPlainJson('');
    setDecryptedKind(null);
    setBusy(true);
    try {
      const res = await decryptAndPreviewVaultTransfer(incomingVaultJson, decryptPassphrase);
      if (!res.success || !res.plaintextJson || !res.archiveKind) {
        setErrorMessage(res.error ?? 'Failed to decrypt vault.');
        return;
      }
      setDecryptedPlainJson(res.plaintextJson);
      setDecryptedKind(res.archiveKind);
      if (res.preview) {
        setImportPreview(res.preview);
        const defaults: Record<string, ConflictResolutionStrategy> = {};
        for (const c of res.preview.conflicts) defaults[c.id] = 'preserve_existing';
        setResolutions(defaults);
        setStatusMessage(
          `Decrypted and verified locally (${res.preview.conflicts.length} conflict(s), ${res.preview.duplicates.length} duplicate(s)). Review before approving import.`
        );
      } else {
        setStatusMessage(
          'Decrypted incremental delta pack. Provide the matching base archive JSON below to reconstruct and import safely.'
        );
      }
    } finally {
      setDecryptPassphrase('');
      setBusy(false);
    }
  };

  const handleApproveImport = async () => {
    clearFeedback();
    if (!importApproved) {
      setErrorMessage('Check the explicit approval box before importing.');
      return;
    }
    setBusy(true);
    try {
      if (decryptedKind === 'full' && importPreview) {
        const outcome = await importArchiveWithCheckpoint(decryptedPlainJson, {
          mode: 'new_project',
          selectedCategories: importPreview.availableCategories,
          skipDuplicates: true,
          resolutions,
          explicitApproval: true,
        });
        if (!outcome.result.success) {
          setErrorMessage(
            `${outcome.result.errors.join(' ')}${outcome.result.rolledBack ? ' (Automatically rolled back to pre-import state.)' : ''}`
          );
          return;
        }
        setStatusMessage(
          `Import completed with pre-import checkpoint (${outcome.checkpoint?.id.slice(0, 12) ?? 'saved'}). Post-import verified: ${outcome.postImportVerified ? 'YES' : 'WARNING'}.`
        );
        setImportPreview(null);
        setDecryptedPlainJson('');
        setImportApproved(false);
      } else if (decryptedKind === 'delta' && decryptedPlainJson) {
        const outcome = await importReconstructedDelta({
          baseArchiveJson: deltaBaseJson,
          deltaJson: decryptedPlainJson,
          expectedBaseArchiveId: deltaBaseId || undefined,
          appliedDeltaIds: new Set(deltas.map((d) => d.deltaId)),
          options: {
            mode: 'new_project',
            selectedCategories: [
              'projects',
              'goals',
              'missions',
              'preferences',
              'knowledgeSnapshot',
            ],
            skipDuplicates: true,
            resolutions: {},
            explicitApproval: true,
          },
        });
        if (!outcome.result.success) {
          setErrorMessage(
            `${outcome.result.errors.join(' ')}${outcome.recommendFullBackup ? ' Recommend exporting a fresh full backup.' : ''}`
          );
          return;
        }
        setStatusMessage(
          `Delta #${outcome.deltaApplied?.sequence ?? '?'} reconstructed and imported with pre-import checkpoint.`
        );
        setDecryptedPlainJson('');
        setDecryptedKind(null);
        setImportApproved(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleManualCheckpoint = async () => {
    clearFeedback();
    setBusy(true);
    try {
      const entry = await createBackupCheckpoint(
        `Manual vault checkpoint ${new Date().toLocaleTimeString()}`,
        'manual'
      );
      setStatusMessage(
        `Saved SHA-256 verified checkpoint "${entry.label}" (${(entry.byteSize / 1024).toFixed(1)} KB).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Checkpoint creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewCheckpoint = async (id: string) => {
    clearFeedback();
    setRestoreApproved(false);
    const prev = await previewCheckpointRecovery(id);
    setRecoveryPreview(prev);
    if (!prev.valid) {
      setErrorMessage(prev.errors.join(' '));
    }
  };

  const handleRestoreCheckpoint = async () => {
    if (!recoveryPreview || !restoreApproved) {
      setErrorMessage('Confirm recovery preview approval before restoring.');
      return;
    }
    setBusy(true);
    try {
      const res = await restoreCheckpoint(recoveryPreview.checkpointId, true);
      if (!res.success) {
        setErrorMessage(res.errors.join(' '));
        return;
      }
      setStatusMessage(
        `Checkpoint "${recoveryPreview.label}" restored cleanly. Safety checkpoint: ${res.safetyCheckpointId ?? 'saved'}.`
      );
      setRecoveryPreview(null);
      setRestoreApproved(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#020204] text-slate-200">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#05070b] px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-cyan-400" />
            <h1 className="font-display text-sm font-semibold tracking-[0.18em] text-slate-100">
              ENCRYPTED LOCAL VAULT
            </h1>
            <span className="border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono-tabular text-[10px] tracking-wider text-emerald-300">
              OFFLINE ONLY
            </span>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[10px] tracking-wider text-slate-500">
            AES-256-GCM · PBKDF2-SHA-256 · MANUAL MULTI-DEVICE FILE TRANSFER · ZERO CLOUD SYNC
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-[10px] text-slate-400">
          <div className="flex items-center gap-1.5">
            <ShieldCheck
              className={`h-3.5 w-3.5 ${webCryptoAvailable ? 'text-emerald-400' : 'text-rose-400'}`}
            />
            <span>{webCryptoAvailable ? 'WEB CRYPTO READY' : 'CRYPTO UNAVAILABLE'}</span>
          </div>
          <span className="text-white/15">|</span>
          <span>ENGINE: {storageEngine.toUpperCase()}</span>
          <span className="text-white/15">|</span>
          <span>
            VAULT STORE: {(storageSummary.totalVaultStorageBytes / 1024).toFixed(1)} KB
          </span>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 border-b border-white/8 bg-[#040508] px-4">
        {(
          [
            { id: 'encrypt', label: 'VAULT & EXPORT', icon: Lock },
            { id: 'transfer', label: 'DECRYPT & TRANSFER', icon: Unlock },
            { id: 'history', label: 'DELTAS & CHECKPOINTS', icon: History },
            { id: 'diagnostics', label: 'ROTATION & DIAGNOSTICS', icon: ShieldCheck },
            { id: 'audit', label: 'AUDIT & STORAGE', icon: HardDrive },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                clearFeedback();
                setTab(item.id);
              }}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] transition-colors ${
                active
                  ? 'border-[var(--hud-accent)] bg-white/[0.03] text-slate-100'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Honest status feedback */}
      {(statusMessage || errorMessage) && (
        <div
          className={`flex items-center gap-2 border-b px-4 py-2 font-mono-tabular text-[11px] ${
            errorMessage
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {errorMessage ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="min-w-0 flex-1">{errorMessage ?? statusMessage}</span>
          <button
            type="button"
            onClick={clearFeedback}
            className="text-[10px] opacity-70 hover:opacity-100"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'encrypt' && (
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Overview KPIs */}
            <div className="lg:col-span-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: 'KEY PERSISTENCE',
                  value: 'NEVER STORED',
                  sub: 'Passphrase & derived key stay in memory only',
                },
                {
                  label: 'LAST FULL BACKUP',
                  value: vaultState.lastFullBackupAt
                    ? new Date(vaultState.lastFullBackupAt).toLocaleDateString()
                    : 'NONE YET',
                  sub: vaultState.lastFullArchiveId
                    ? `Base: ${vaultState.lastFullArchiveId.slice(0, 14)}`
                    : 'Export a full archive to start a delta chain',
                },
                {
                  label: 'DELTA SEQUENCE',
                  value: `SEQ #${vaultState.lastSequence}`,
                  sub: `${deltas.length} recorded export(s)`,
                },
                {
                  label: 'CHECKPOINTS',
                  value: `${checkpoints.length}`,
                  sub: `${storageSummary.backupCount} manual backup(s)`,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="border border-white/8 bg-[#080a0f] p-3"
                >
                  <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-slate-500">
                    {stat.label}
                  </div>
                  <div className="mt-1 font-display text-sm font-semibold text-slate-100">
                    {stat.value}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{stat.sub}</div>
                </div>
              ))}
            </div>

            {/* Encryption builder */}
            <div className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-2">
              <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
                DEVICE A — CREATE ENCRYPTED BACKUP OR DELTA
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-[11px] text-slate-400">
                  Scope
                  <select
                    value={exportScope}
                    onChange={(e) =>
                      setExportScope(e.target.value as 'complete' | 'selected_project')
                    }
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="complete">Complete Workspace</option>
                    <option value="selected_project">Selected Project Only</option>
                  </select>
                </label>

                {exportScope === 'selected_project' ? (
                  <label className="block text-[11px] text-slate-400">
                    Project
                    <select
                      value={selectedProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">Choose project…</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.status})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="block text-[11px] text-slate-400">
                    Backup Label (optional)
                    <input
                      type="text"
                      value={exportLabel}
                      onChange={(e) => setExportLabel(e.target.value)}
                      placeholder="e.g., Laptop Transfer Dec 2026"
                      className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
                    />
                  </label>
                )}

                <label className="block text-[11px] text-slate-400">
                  Passphrase (min {VAULT_LIMITS.MIN_PASSPHRASE_LENGTH} chars)
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={exportPassphrase}
                    onChange={(e) => setExportPassphrase(e.target.value)}
                    placeholder="Never stored or logged"
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
                  />
                </label>

                <label className="block text-[11px] text-slate-400">
                  Confirm Passphrase
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={exportConfirmPass}
                    onChange={(e) => setExportConfirmPass(e.target.value)}
                    placeholder="Re-enter passphrase"
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
                  />
                </label>

                <label className="block text-[11px] text-slate-400">
                  PBKDF2 Iterations (SHA-256)
                  <input
                    type="number"
                    min={VAULT_LIMITS.MIN_PBKDF2_ITERATIONS}
                    max={VAULT_LIMITS.MAX_PBKDF2_ITERATIONS}
                    step={10000}
                    value={iterations}
                    onChange={(e) => setIterations(Number(e.target.value))}
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
                  />
                </label>

                <label className="flex items-center gap-2 pt-5 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeConversations}
                    onChange={(e) => setIncludeConversations(e.target.checked)}
                  />
                  Include conversation history (opt-in)
                </label>

                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    disabled={!isGzipSupported()}
                    checked={compression === 'gzip'}
                    onChange={(e) => setCompression(e.target.checked ? 'gzip' : 'none')}
                  />
                  Enable native gzip compression before encryption
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || !isGzipSupported()}
                    onClick={() => {
                      void (async () => {
                        const exp = await exportProjectArchive({
                          scope: exportScope,
                          projectId: exportScope === 'selected_project' ? selectedProjectId : undefined,
                          includeConversations,
                        });
                        const est = await estimateCompressionSavings(exp.json);
                        setSavingsEstimate(est);
                      })();
                    }}
                    className="border border-white/15 bg-white/[0.04] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.08] disabled:opacity-40"
                  >
                    ESTIMATE SAVINGS
                  </button>
                  {savingsEstimate && (
                    <span className="font-mono-tabular text-[10px] text-cyan-300">
                      {(savingsEstimate.originalBytes / 1024).toFixed(1)} KB → {(savingsEstimate.compressedBytes / 1024).toFixed(1)} KB (-{savingsEstimate.savingsPercent}%)
                    </span>
                  )}
                </div>
              </div>

              <p className="mt-3 text-[11px] text-slate-500">
                Private agent-layer memories are always excluded from exports. Passphrase inputs are cleared immediately after encryption.
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || !webCryptoAvailable}
                  onClick={() => void handleFullEncryptedExport()}
                  className="inline-flex items-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[11px] tracking-wider text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                >
                  <Lock className="h-3.5 w-3.5" />
                  EXPORT FULL ENCRYPTED VAULT
                </button>
                <button
                  type="button"
                  disabled={busy || !webCryptoAvailable || !baseArchiveJson}
                  onClick={() => void handleDeltaEncryptedExport()}
                  className="inline-flex items-center gap-1.5 border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[11px] tracking-wider text-slate-200 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <FileKey2 className="h-3.5 w-3.5" />
                  EXPORT INCREMENTAL DELTA
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleManualCheckpoint()}
                  className="inline-flex items-center gap-1.5 border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono-tabular text-[11px] tracking-wider text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  SAVE CHECKPOINT
                </button>
              </div>
            </div>

            {/* Verified output box */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h3 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                VERIFIED VAULT OUTPUT
              </h3>
              {exportResult ? (
                <div className="mt-3 space-y-2 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Type</span>
                    <span className="font-mono-tabular text-cyan-300">
                      {exportResult.kind.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">File Size</span>
                    <span className="font-mono-tabular text-slate-200">
                      {(exportResult.byteSize / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <div>
                    <div className="text-slate-500">SHA-256 Checksum</div>
                    <div className="mt-0.5 break-all font-mono-tabular text-[10px] text-emerald-300">
                      {exportResult.checksum}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      triggerBrowserDownload(
                        exportResult.json,
                        exportResult.fileName,
                        'application/json'
                      )
                    }
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-2 font-mono-tabular text-[11px] text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <Download className="h-3.5 w-3.5" />
                    DOWNLOAD {exportResult.fileName}
                  </button>
                  <p className="text-[10px] text-slate-500">
                    Transfer manually via USB, local folder, or user-controlled sharing. No automatic cloud sync exists.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-[11px] text-slate-500">
                  No encrypted vault generated in this session yet. Exports are verified via envelope SHA-256 before download is enabled.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === 'transfer' && (
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Step 1: Load & verify */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                <Upload className="h-3.5 w-3.5 text-cyan-400" />
                DEVICE B — LOAD, VERIFY & DECRYPT
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.aev.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void file.text().then((txt) => {
                      setIncomingVaultJson(txt);
                      setVaultVerifyResult(null);
                      setImportPreview(null);
                    });
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.08]"
                >
                  <Upload className="h-3 w-3" />
                  SELECT .AEV.JSON FILE
                </button>
                <button
                  type="button"
                  onClick={() => void handleVerifyIncoming()}
                  className="inline-flex items-center gap-1.5 border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/20"
                >
                  <ShieldCheck className="h-3 w-3" />
                  VERIFY METADATA
                </button>
              </div>
              <textarea
                value={incomingVaultJson}
                onChange={(e) => setIncomingVaultJson(e.target.value)}
                rows={6}
                placeholder="Or paste encrypted aetheris-encrypted-vault JSON here…"
                className="mt-3 w-full border border-white/10 bg-[#05070b] p-2 font-mono-tabular text-[10px] text-slate-200"
              />
              {vaultVerifyResult && (
                <div className="mt-2 border border-white/8 bg-[#05070b] p-2 font-mono-tabular text-[10px]">
                  <div
                    className={
                      vaultVerifyResult.valid ? 'text-emerald-300' : 'text-rose-300'
                    }
                  >
                    {vaultVerifyResult.valid
                      ? `VALID (${vaultVerifyResult.metadata?.algorithm} · PBKDF2=${vaultVerifyResult.metadata?.iterations} · ${vaultVerifyResult.metadata?.archiveKind.toUpperCase()})`
                      : `REJECTED: ${vaultVerifyResult.errors.join(' ')}`}
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="flex-1 text-[11px] text-slate-400">
                  Passphrase
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={decryptPassphrase}
                    onChange={(e) => setDecryptPassphrase(e.target.value)}
                    placeholder="Enter archive passphrase"
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !incomingVaultJson.trim() || !decryptPassphrase}
                  onClick={() => void handleDecryptAndPreview()}
                  className="inline-flex items-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-2 font-mono-tabular text-[11px] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  DECRYPT & PREVIEW
                </button>
              </div>
            </div>

            {/* Step 2: Preview & approve import */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                IMPORT PREVIEW & EXPLICIT APPROVAL
              </h2>

              {decryptedKind === 'full' && importPreview ? (
                <div className="mt-3 space-y-3 text-[11px]">
                  <div className="grid grid-cols-3 gap-2 font-mono-tabular text-[10px]">
                    <div className="border border-white/8 bg-[#05070b] p-2">
                      <div className="text-slate-500">CATEGORIES</div>
                      <div className="text-slate-100">
                        {importPreview.availableCategories.length}
                      </div>
                    </div>
                    <div className="border border-white/8 bg-[#05070b] p-2">
                      <div className="text-slate-500">DUPLICATES</div>
                      <div className="text-slate-100">
                        {importPreview.duplicates.length}
                      </div>
                    </div>
                    <div className="border border-white/8 bg-[#05070b] p-2">
                      <div className="text-slate-500">CONFLICTS</div>
                      <div className="text-amber-300">
                        {importPreview.conflicts.length}
                      </div>
                    </div>
                  </div>

                  {importPreview.conflicts.length > 0 && (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto border border-white/8 bg-[#05070b] p-2">
                      {importPreview.conflicts.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 text-[10px]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-slate-200">{c.label}</div>
                            <div className="text-slate-500">{c.kind}</div>
                          </div>
                          <select
                            value={resolutions[c.id] ?? 'preserve_existing'}
                            onChange={(e) =>
                              setResolutions((prev) => ({
                                ...prev,
                                [c.id]: e.target.value as ConflictResolutionStrategy,
                              }))
                            }
                            className="border border-white/10 bg-[#080a0f] px-1.5 py-0.5 font-mono-tabular text-[10px] text-slate-200"
                          >
                            <option value="preserve_existing">Preserve Existing</option>
                            <option value="accept_incoming">Accept Incoming</option>
                            <option value="skip">Skip</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={importApproved}
                      onChange={(e) => setImportApproved(e.target.checked)}
                    />
                    I approve importing this verified archive (auto pre-import checkpoint will be saved first).
                  </label>

                  <button
                    type="button"
                    disabled={busy || !importApproved}
                    onClick={() => void handleApproveImport()}
                    className="inline-flex w-full items-center justify-center gap-1.5 border border-emerald-500/50 bg-emerald-500/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    CREATE CHECKPOINT & IMPORT
                  </button>
                </div>
              ) : decryptedKind === 'delta' ? (
                <div className="mt-3 space-y-2 text-[11px]">
                  <p className="text-slate-400">
                    Provide the matching verified base archive JSON to reconstruct and import this delta pack safely.
                  </p>
                  <input
                    ref={baseFileRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void f.text().then(setDeltaBaseJson);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => baseFileRef.current?.click()}
                    className="border border-white/15 bg-white/[0.04] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200"
                  >
                    LOAD BASE ARCHIVE JSON
                  </button>
                  <input
                    type="text"
                    value={deltaBaseId}
                    onChange={(e) => setDeltaBaseId(e.target.value)}
                    placeholder="Optional expected baseArchiveId"
                    className="w-full border border-white/10 bg-[#05070b] px-2 py-1 text-[11px] text-slate-200"
                  />
                  <textarea
                    value={deltaBaseJson}
                    onChange={(e) => setDeltaBaseJson(e.target.value)}
                    rows={4}
                    placeholder="Paste base archive JSON…"
                    className="w-full border border-white/10 bg-[#05070b] p-2 font-mono-tabular text-[10px] text-slate-200"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={importApproved}
                      onChange={(e) => setImportApproved(e.target.checked)}
                    />
                    I approve reconstructing and importing this delta with a pre-import checkpoint.
                  </label>
                  <button
                    type="button"
                    disabled={busy || !importApproved || !deltaBaseJson.trim()}
                    onClick={() => void handleApproveImport()}
                    className="w-full border border-emerald-500/50 bg-emerald-500/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-200 disabled:opacity-40"
                  >
                    RECONSTRUCT & IMPORT DELTA
                  </button>
                </div>
              ) : (
                <p className="mt-3 text-[11px] text-slate-500">
                  Decrypt a valid vault archive on the left to inspect its contents, duplicates, and conflicts before approving any local changes.
                </p>
              )}
            </div>
          </div>
        )}

        {tab === 'history' && (
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Delta history */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                DELTA & BACKUP CHAIN HISTORY
              </h2>
              {deltas.length === 0 ? (
                <p className="mt-3 text-[11px] text-slate-500">
                  No encrypted full backups or deltas recorded yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {deltas.map((d) => (
                    <div
                      key={d.deltaId}
                      className="border border-white/8 bg-[#05070b] p-2.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200">{d.label}</span>
                        <span className="font-mono-tabular text-[10px] text-cyan-300">
                          {d.kind === 'full_base' ? 'FULL BASE' : `DELTA #${d.sequence}`}
                        </span>
                      </div>
                      <div className="mt-1 font-mono-tabular text-[10px] text-slate-400">
                        +{d.addedCount} / ~{d.modifiedCount} / -{d.deletedCount} ·{' '}
                        {(d.byteSize / 1024).toFixed(1)} KB ·{' '}
                        {new Date(d.createdAt).toLocaleString()}
                      </div>
                      <div className="mt-0.5 truncate font-mono-tabular text-[10px] text-slate-500">
                        SHA-256: {d.checksum}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Checkpoint history & recovery preview */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                  AUTOMATIC & MANUAL CHECKPOINTS
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleManualCheckpoint()}
                  className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/20"
                >
                  + NEW
                </button>
              </div>
              {checkpoints.length === 0 ? (
                <p className="mt-3 text-[11px] text-slate-500">
                  No local checkpoints saved yet. Checkpoints are created automatically before every approved import.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {checkpoints.map((c) => (
                    <div
                      key={c.id}
                      className="border border-white/8 bg-[#05070b] p-2.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-200">
                          {c.label}
                        </span>
                        <span className="font-mono-tabular text-[10px] text-emerald-300">
                          {c.verified ? 'VERIFIED' : 'UNVERIFIED'}
                        </span>
                      </div>
                      <div className="mt-1 font-mono-tabular text-[10px] text-slate-400">
                        {c.reason} · {(c.byteSize / 1024).toFixed(1)} KB ·{' '}
                        {new Date(c.createdAt).toLocaleString()}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handlePreviewCheckpoint(c.id)}
                          className="inline-flex items-center gap-1 border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.06]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          RECOVERY PREVIEW
                        </button>
                        <button
                          type="button"
                          onClick={() => void vaultManager.deleteCheckpoint(c.id)}
                          className="inline-flex items-center gap-1 border border-rose-500/30 px-2 py-0.5 font-mono-tabular text-[10px] text-rose-300 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3 w-3" />
                          DELETE
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {recoveryPreview && (
                <div className="mt-4 border border-amber-500/40 bg-amber-500/10 p-3 text-[11px]">
                  <div className="font-mono-tabular text-[10px] font-semibold text-amber-200">
                    RECOVERY PREVIEW: {recoveryPreview.label}
                  </div>
                  <div className="mt-1 font-mono-tabular text-[10px] text-slate-200">
                    Integrity: {recoveryPreview.integrityVerified ? 'VERIFIED' : 'FAILED'} ·{' '}
                    {(recoveryPreview.byteSize / 1024).toFixed(1)} KB
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-[11px] text-slate-200">
                    <input
                      type="checkbox"
                      checked={restoreApproved}
                      onChange={(e) => setRestoreApproved(e.target.checked)}
                    />
                    I approve restoring this checkpoint (a pre-restore safety snapshot will be created first).
                  </label>
                  <button
                    type="button"
                    disabled={!recoveryPreview.valid || !restoreApproved || busy}
                    onClick={() => void handleRestoreCheckpoint()}
                    className="mt-2 w-full border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 font-mono-tabular text-[10px] text-amber-100 disabled:opacity-40"
                  >
                    RESTORE VERIFIED CHECKPOINT
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'diagnostics' && <VaultDiagnosticsView />}

        {tab === 'audit' && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                LOCAL STORAGE USAGE
              </h2>
              <div className="mt-3 space-y-2 font-mono-tabular text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Checkpoints ({storageSummary.checkpointCount})</span>
                  <span>{(storageSummary.checkpointBytes / 1024).toFixed(1)} KB</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Workspace Backups ({storageSummary.backupCount})</span>
                  <span>{(storageSummary.backupBytes / 1024).toFixed(1)} KB</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Delta Metadata ({storageSummary.deltaCount})</span>
                  <span>{(storageSummary.deltaMetaBytes / 1024).toFixed(1)} KB</span>
                </div>
                <div className="border-t border-white/10 pt-2 flex justify-between font-semibold text-cyan-300">
                  <span>Total Vault Footprint</span>
                  <span>{(storageSummary.totalVaultStorageBytes / 1024).toFixed(1)} KB</span>
                </div>
              </div>
              <p className="mt-3 text-[10px] text-slate-500">
                Stored inside existing IndexedDB `aetheris_local_db` (v5). Passphrases and derived encryption keys are never persisted.
              </p>
            </div>

            <div className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-2">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                SECURITY & VAULT AUDIT ACTIVITY
              </h2>
              {vaultAuditLogs.length === 0 ? (
                <p className="mt-3 text-[11px] text-slate-500">
                  No vault or workspace security events logged in this session yet.
                </p>
              ) : (
                <div className="mt-3 max-h-96 space-y-1.5 overflow-y-auto">
                  {vaultAuditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-start justify-between gap-3 border border-white/6 bg-[#05070b] p-2 font-mono-tabular text-[10px]"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-200">{log.action}</div>
                        <div className="text-slate-400">{log.detail}</div>
                      </div>
                      <span
                        className={`shrink-0 ${
                          log.outcome === 'allowed' ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {log.outcome.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
