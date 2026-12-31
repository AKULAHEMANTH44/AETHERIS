import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  HardDrive,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { triggerBrowserDownload } from '../core/workspace/projectExporter';
import {
  VAULT_LIMITS,
  type VaultCompressionAlgorithm,
} from '../core/vault/vaultTypes';
import { isGzipSupported } from '../core/vault/vaultCompression';
import { rotateVaultKey } from '../core/vault/vaultKeyRotation';
import { buildVaultFileName } from '../core/vault/vaultSerializer';
import {
  generateTransferDiagnosticsReport,
  type TransferDiagnosticsReport,
} from '../core/vault/transferDiagnostics';

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return 'N/A';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VaultDiagnosticsView() {
  // Read-only diagnostics state
  const [diagInputJson, setDiagInputJson] = useState('');
  const [report, setReport] = useState<TransferDiagnosticsReport | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  // Non-destructive key rotation state (passphrases held strictly in transient memory)
  const [rotInputJson, setRotInputJson] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newPassConfirm, setNewPassConfirm] = useState('');
  const [newIterations, setNewIterations] = useState<number>(VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS);
  const [newCompression, setNewCompression] = useState<VaultCompressionAlgorithm>(
    isGzipSupported() ? 'gzip' : 'none'
  );
  const [rotBusy, setRotBusy] = useState(false);
  const [rotResult, setRotResult] = useState<{
    json: string;
    fileName: string;
    originalSize: number;
    newSize: number;
    oldIter: number;
    newIter: number;
    compression: string;
    warnings: string[];
  } | null>(null);
  const [rotError, setRotError] = useState<string | null>(null);
  const [rotStatus, setRotStatus] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const diagFileRef = useRef<HTMLInputElement | null>(null);
  const rotFileRef = useRef<HTMLInputElement | null>(null);
  const gzipAvailable = isGzipSupported();

  const runDiagnostics = async (rawJson?: string) => {
    setDiagBusy(true);
    try {
      const next = await generateTransferDiagnosticsReport({
        rawVaultJson: rawJson ?? diagInputJson,
      });
      setReport(next);
    } finally {
      setDiagBusy(false);
    }
  };

  useEffect(() => {
    void runDiagnostics('');
  }, []);

  const handleRotate = async () => {
    setRotError(null);
    setRotStatus(null);
    setRotResult(null);

    if (!rotInputJson.trim()) {
      setRotError('Load or paste an existing encrypted vault archive first.');
      return;
    }
    if (!oldPass) {
      setRotError('Enter the current passphrase to decrypt and verify the original archive.');
      return;
    }
    if (newPass.length < VAULT_LIMITS.MIN_PASSPHRASE_LENGTH) {
      setRotError(`New passphrase must be at least ${VAULT_LIMITS.MIN_PASSPHRASE_LENGTH} characters.`);
      return;
    }
    if (newPass !== newPassConfirm) {
      setRotError('New passphrase confirmation does not match.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRotBusy(true);

    try {
      const res = await rotateVaultKey({
        originalVaultJson: rotInputJson,
        oldPassphrase: oldPass,
        newPassphrase: newPass,
        newIterations,
        newCompression,
        signal: controller.signal,
      });

      if (res.cancelled) {
        setRotStatus('Key rotation cancelled. Original archive remains completely untouched.');
        return;
      }
      if (!res.success || !res.rotatedVaultJson || !res.newMetadata || !res.originalMetadata) {
        setRotError(res.error ?? 'Key rotation failed.');
        return;
      }

      const fileName = buildVaultFileName({
        scope: res.newMetadata.archiveKind === 'delta' ? 'delta' : 'full',
        slug: 'rotated',
      });
      setRotResult({
        json: res.rotatedVaultJson,
        fileName,
        originalSize: res.originalByteSize ?? 0,
        newSize: res.newByteSize ?? 0,
        oldIter: res.originalMetadata.iterations,
        newIter: res.newMetadata.iterations,
        compression: res.newMetadata.compression ?? 'none',
        warnings: res.warnings,
      });
      setRotStatus(
        'Rotation complete and plaintext SHA-256 verified. Original archive preserved untouched until you replace it.'
      );
    } finally {
      abortRef.current = null;
      setOldPass('');
      setNewPass('');
      setNewPassConfirm('');
      setRotBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Grid: Storage Quota & Diagnostics Inspector */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Storage Quota Dashboard */}
        <div className="border border-white/8 bg-[#080a0f] p-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              <HardDrive className="h-3.5 w-3.5 text-cyan-400" />
              STORAGE QUOTA FORECAST
            </h2>
            <button
              type="button"
              disabled={diagBusy}
              onClick={() => void runDiagnostics()}
              className="border border-white/15 p-1 text-slate-300 hover:bg-white/[0.06] disabled:opacity-40"
              title="Refresh diagnostics"
            >
              <RefreshCw className={`h-3 w-3 ${diagBusy ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {report ? (
            <div className="mt-3 space-y-2 font-mono-tabular text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-400">Pressure</span>
                <span
                  className={
                    report.quota.pressureLevel === 'critical'
                      ? 'text-rose-300'
                      : report.quota.pressureLevel === 'elevated'
                        ? 'text-amber-300'
                        : report.quota.pressureLevel === 'normal'
                          ? 'text-emerald-300'
                          : 'text-slate-400'
                  }
                >
                  {report.quota.pressureLevel.toUpperCase()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Origin Usage</span>
                <span className="text-slate-100">{formatBytes(report.quota.usageBytes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Origin Available</span>
                <span className="text-slate-100">{formatBytes(report.quota.availableBytes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Vault Footprint</span>
                <span className="text-cyan-300">{formatBytes(report.quota.vaultFootprintBytes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Checkpoints</span>
                <span>{formatBytes(report.quota.checkpointFootprintBytes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Backups</span>
                <span>{formatBytes(report.quota.backupFootprintBytes)}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-2">
                <span className="text-slate-400">Est. Next Backup</span>
                <span className="text-emerald-300">
                  {formatBytes(report.quota.estimatedNextBackupBytes)}
                </span>
              </div>
              <p className="pt-1 font-sans text-[10px] text-slate-500">
                {report.quota.scopeNote}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-[11px] text-slate-500">Loading quota forecast…</p>
          )}
        </div>

        {/* Read-Only Transfer Archive Diagnostics */}
        <div className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              READ-ONLY TRANSFER DIAGNOSTICS
            </h2>
            <div className="flex gap-2">
              <input
                ref={diagFileRef}
                type="file"
                accept=".json,.aev.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then((txt) => {
                    setDiagInputJson(txt);
                    void runDiagnostics(txt);
                  });
                }}
              />
              <button
                type="button"
                onClick={() => diagFileRef.current?.click()}
                className="inline-flex items-center gap-1 border border-white/15 bg-white/[0.04] px-2 py-1 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.08]"
              >
                <Upload className="h-3 w-3" />
                INSPECT .AEV.JSON
              </button>
              <button
                type="button"
                disabled={diagBusy}
                onClick={() => void runDiagnostics()}
                className="border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
              >
                RUN CHECK
              </button>
            </div>
          </div>

          <textarea
            value={diagInputJson}
            onChange={(e) => setDiagInputJson(e.target.value)}
            rows={3}
            placeholder="Optional: paste an encrypted vault envelope to inspect parameters read-only (never decrypts or modifies)…"
            className="mt-2 w-full border border-white/10 bg-[#05070b] p-2 font-mono-tabular text-[10px] text-slate-200"
          />

          {report?.vaultDiagnostics ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-3 font-mono-tabular text-[10px]">
              <div className="border border-white/8 bg-[#05070b] p-2">
                <div className="text-slate-500">INTEGRITY</div>
                <div
                  className={
                    report.vaultDiagnostics.integrityVerified
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                  }
                >
                  {report.vaultDiagnostics.checksumStatus.toUpperCase()}
                </div>
              </div>
              <div className="border border-white/8 bg-[#05070b] p-2">
                <div className="text-slate-500">CIPHER / KDF</div>
                <div className="text-slate-200">
                  {report.vaultDiagnostics.algorithm ?? '—'}-{report.vaultDiagnostics.keyLength ?? '—'} ·{' '}
                  {report.vaultDiagnostics.kdf ?? '—'} ({report.vaultDiagnostics.iterations ?? '—'})
                </div>
              </div>
              <div className="border border-white/8 bg-[#05070b] p-2">
                <div className="text-slate-500">COMPRESSION</div>
                <div className="text-cyan-300">
                  {report.vaultDiagnostics.compression.toUpperCase()}
                  {report.vaultDiagnostics.compressionRatioPercent !== undefined
                    ? ` (-${report.vaultDiagnostics.compressionRatioPercent}%)`
                    : ''}
                </div>
              </div>
              <div className="border border-white/8 bg-[#05070b] p-2">
                <div className="text-slate-500">ARCHIVE SIZE</div>
                <div className="text-slate-200">
                  {formatBytes(report.vaultDiagnostics.archiveByteSize)}
                </div>
              </div>
              <div className="border border-white/8 bg-[#05070b] p-2">
                <div className="text-slate-500">PLAINTEXT SIZE</div>
                <div className="text-slate-200">
                  {formatBytes(report.vaultDiagnostics.plaintextByteSize)}
                </div>
              </div>
              <div className="border border-white/8 bg-[#05070b] p-2">
                <div className="text-slate-500">FORMAT</div>
                <div className="text-slate-200">
                  {report.vaultDiagnostics.format ?? 'invalid'} v{report.vaultDiagnostics.version ?? '?'}
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-slate-500">
              Load or paste a vault file to inspect its encryption parameters, compression ratio, and compatibility without decrypting.
            </p>
          )}

          {report && report.vaultDiagnostics && report.vaultDiagnostics.errors.length > 0 && (
            <div className="mt-2 border border-rose-500/30 bg-rose-500/10 p-2 text-[10px] text-rose-200">
              {report.vaultDiagnostics.errors.join(' ')}
            </div>
          )}
        </div>
      </div>

      {/* Delta Chain Visualization & Recommendations */}
      {report && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                DELTA CHAIN HEALTH
              </h2>
              <span
                className={`font-mono-tabular text-[10px] ${
                  report.deltaChain.healthy ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {report.deltaChain.healthy ? 'HEALTHY' : `${report.deltaChain.issues.length} ISSUE(S)`}
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              {report.deltaChain.recommendation}
            </p>
            {report.deltaChain.chainPreview.length > 0 ? (
              <div className="mt-3 max-h-44 space-y-1.5 overflow-y-auto">
                {report.deltaChain.chainPreview.map((node) => (
                  <div
                    key={`${node.deltaId}-${node.sequence}`}
                    className="flex items-center justify-between border border-white/8 bg-[#05070b] px-2.5 py-1.5 font-mono-tabular text-[10px]"
                  >
                    <span className="truncate text-slate-200">
                      [{node.kind === 'full_base' ? 'BASE' : `#${node.sequence}`}] {node.label}
                    </span>
                    <span
                      className={
                        node.status === 'broken'
                          ? 'text-rose-300'
                          : node.status === 'warning'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }
                    >
                      {node.status.toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[10px] text-slate-500">
                No backups or deltas recorded yet.
              </p>
            )}
          </div>

          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              COMPATIBILITY & RECOVERY RECOMMENDATIONS
            </h2>
            <div className="mt-2 space-y-1.5 text-[11px]">
              <div className="font-mono-tabular text-[10px] text-slate-400">
                Verified Checkpoints: {report.verifiedCheckpointCount}/{report.checkpointCount} · Missing Project Refs: {report.missingProjectReferences.length}
              </div>
              {report.recoveryRecommendations.length === 0 ? (
                <div className="flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  No recovery actions needed.
                </div>
              ) : (
                report.recoveryRecommendations.map((rec, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-1.5 border border-amber-500/20 bg-amber-500/5 p-2 text-[10px] text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>{rec}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Non-Destructive Key Rotation Workflow */}
      <div className="border border-white/8 bg-[#080a0f] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
            <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
            NON-DESTRUCTIVE KEY ROTATION & RE-ENCRYPTION
          </h2>
          <div>
            <input
              ref={rotFileRef}
              type="file"
              accept=".json,.aev.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void file.text().then(setRotInputJson);
              }}
            />
            <button
              type="button"
              onClick={() => rotFileRef.current?.click()}
              className="inline-flex items-center gap-1 border border-white/15 bg-white/[0.04] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.08]"
            >
              <Upload className="h-3 w-3" />
              LOAD SOURCE VAULT
            </button>
          </div>
        </div>

        <textarea
          value={rotInputJson}
          onChange={(e) => setRotInputJson(e.target.value)}
          rows={4}
          placeholder="Paste original encrypted vault JSON to rotate passphrase, upgrade PBKDF2 iterations, or enable/disable gzip compression. Original archive is never overwritten…"
          className="mt-3 w-full border border-white/10 bg-[#05070b] p-2 font-mono-tabular text-[10px] text-slate-200"
        />

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-[11px] text-slate-400">
            Old Passphrase
            <input
              type="password"
              autoComplete="current-password"
              value={oldPass}
              onChange={(e) => setOldPass(e.target.value)}
              className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
            />
          </label>
          <label className="text-[11px] text-slate-400">
            New Passphrase
            <input
              type="password"
              autoComplete="new-password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
            />
          </label>
          <label className="text-[11px] text-slate-400">
            Confirm New Passphrase
            <input
              type="password"
              autoComplete="new-password"
              value={newPassConfirm}
              onChange={(e) => setNewPassConfirm(e.target.value)}
              className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
            />
          </label>
          <label className="text-[11px] text-slate-400">
            PBKDF2 Iterations
            <input
              type="number"
              min={VAULT_LIMITS.MIN_PBKDF2_ITERATIONS}
              max={VAULT_LIMITS.MAX_PBKDF2_ITERATIONS}
              step={10000}
              value={newIterations}
              onChange={(e) => setNewIterations(Number(e.target.value))}
              className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
            />
          </label>
          <label className="text-[11px] text-slate-400">
            Compression
            <select
              value={newCompression}
              onChange={(e) => setNewCompression(e.target.value as VaultCompressionAlgorithm)}
              className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="none">Uncompressed</option>
              {gzipAvailable && <option value="gzip">gzip (native)</option>}
            </select>
          </label>
        </div>

        {(rotError || rotStatus) && (
          <div
            className={`mt-3 flex items-center gap-2 border px-3 py-2 text-[11px] ${
              rotError
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            {rotError ? (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{rotError ?? rotStatus}</span>
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={rotBusy}
            onClick={() => void handleRotate()}
            className="inline-flex items-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[11px] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {rotBusy ? 'ROTATING…' : 'ROTATE & VERIFY NEW VAULT'}
          </button>
          {rotBusy && (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-mono-tabular text-[11px] text-rose-200"
            >
              <XCircle className="h-3.5 w-3.5" />
              CANCEL
            </button>
          )}
        </div>

        {rotResult && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-emerald-500/30 bg-emerald-500/5 p-3 text-[11px]">
            <div className="font-mono-tabular text-[10px] text-slate-200">
              {formatBytes(rotResult.originalSize)} → {formatBytes(rotResult.newSize)} · PBKDF2{' '}
              {rotResult.oldIter} → {rotResult.newIter} · compression={rotResult.compression} · Original preserved.
            </div>
            <button
              type="button"
              onClick={() =>
                triggerBrowserDownload(rotResult.json, rotResult.fileName, 'application/json')
              }
              className="inline-flex items-center gap-1.5 border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              DOWNLOAD {rotResult.fileName}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
