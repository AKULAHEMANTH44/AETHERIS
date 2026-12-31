import { approvalDelegation } from '../identity/approvalDelegation';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { identityAudit } from '../identity/identityAudit';
import type { CellValue, DataQualityReport, DataRow, InferredAnalyticsType, ColumnProfile } from './dataIntelligenceEngine';
import { normalizeDateIso } from '../research/researchClaimExtractor';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeRowKeys(raw: Record<string, unknown>): DataRow {
  const out: DataRow = {};
  for (const [k, v] of Object.entries(raw)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v ?? null;
    } else {
      out[k] = JSON.stringify(v);
    }
  }
  return out;
}

function detectUnitHint(values: CellValue[]): string | undefined {
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const m = v.trim().match(/^-?\d+(?:\.\d+)?\s*(%|ms|s|sec|min|hr|kb|mb|gb|px|hz|kg|usd)$/i);
    if (m) return m[1].toLowerCase();
  }
  return undefined;
}

function isIsoOrCalendarDateString(v: CellValue): boolean {
  if (typeof v !== 'string') return false;
  const t = v.trim();
  if (!t || /^\d+$/.test(t)) return false;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return true;
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(t)) return true;
  if (/^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}$/i.test(t)) {
    return Boolean(normalizeDateIso(t));
  }
  return false;
}

/**
 * Schema & Quality Analyzer (Phase 36).
 * Deterministically infers column types, units, missing cells, duplicate rows,
 * format errors, and data consistency issues.
 */
export function analyzeDatasetSchemaAndQuality(
  columns: string[],
  rows: DataRow[]
): { schema: ColumnProfile[]; quality: DataQualityReport } {
  const safeCols = columns.filter((c) => !DANGEROUS_KEYS.has(c));
  const invalidFormatCells: DataQualityReport['invalidFormatCells'] = [];
  const consistencyIssues: string[] = [];

  // Duplicate detection across all columns
  const seenRowKeys = new Map<string, number>();
  const duplicateRowIndices: number[] = [];
  rows.forEach((row, idx) => {
    const key = JSON.stringify(safeCols.map((c) => row[c] ?? null));
    if (seenRowKeys.has(key)) duplicateRowIndices.push(idx);
    else seenRowKeys.set(key, idx);
  });

  let missingCellCount = 0;

  const schema: ColumnProfile[] = safeCols.map((col) => {
    let missing = 0;
    let numCount = 0;
    let boolCount = 0;
    let dateCount = 0;
    let strCount = 0;
    const unique = new Set<string>();
    const samples: CellValue[] = [];

    rows.forEach((row, rIdx) => {
      const val = row[col];
      if (val === null || val === undefined || val === '') {
        missing += 1;
        missingCellCount += 1;
      } else {
        unique.add(String(val));
        if (samples.length < 5) samples.push(val);
        if (typeof val === 'number' && Number.isFinite(val)) numCount += 1;
        else if (typeof val === 'number' && !Number.isFinite(val)) {
          invalidFormatCells.push({ rowIndex: rIdx, column: col, value: String(val), reason: 'Non-finite number' });
        } else if (typeof val === 'boolean') boolCount += 1;
        else if (isIsoOrCalendarDateString(val)) dateCount += 1;
        else strCount += 1;
      }
    });

    const present = numCount + boolCount + dateCount + strCount;
    let inferredType: InferredAnalyticsType = 'empty';
    if (present === 0) inferredType = 'empty';
    else if (numCount === present) inferredType = 'number';
    else if (boolCount === present) inferredType = 'boolean';
    else if (dateCount === present) inferredType = 'date';
    else if (strCount === present) inferredType = 'string';
    else inferredType = 'mixed';

    if (inferredType === 'mixed') {
      consistencyIssues.push(`Column "${col}" contains mixed value types (${numCount} num, ${dateCount} date, ${boolCount} bool, ${strCount} string).`);
      // Flag non-numeric anomalies if majority is numeric
      if (numCount > strCount + dateCount) {
        rows.forEach((row, rIdx) => {
          const v = row[col];
          if (v !== null && v !== undefined && v !== '' && typeof v !== 'number') {
            invalidFormatCells.push({
              rowIndex: rIdx,
              column: col,
              value: String(v),
              reason: `Expected numeric value matching majority of column "${col}".`,
            });
          }
        });
      }
    }

    return {
      name: col,
      inferredType,
      detectedUnit: detectUnitHint(samples),
      totalCount: rows.length,
      missingCount: missing,
      invalidFormatCount: invalidFormatCells.filter((c) => c.column === col).length,
      uniqueCount: unique.size,
      sampleValues: samples,
    };
  });

  const totalCells = rows.length * safeCols.length;
  const completenessRatio =
    totalCells > 0 ? Number(((totalCells - missingCellCount) / totalCells).toFixed(4)) : 0;

  let overallQualityLabel: DataQualityReport['overallQualityLabel'] = 'GOOD';
  if (rows.length === 0 || safeCols.length === 0) overallQualityLabel = 'EMPTY';
  else if (completenessRatio < 0.7 || invalidFormatCells.length > rows.length * 0.2) overallQualityLabel = 'POOR';
  else if (completenessRatio < 0.95 || duplicateRowIndices.length > 0 || consistencyIssues.length > 0) overallQualityLabel = 'FAIR';

  return {
    schema,
    quality: {
      totalRows: rows.length,
      totalColumns: safeCols.length,
      missingCellCount,
      completenessRatio,
      duplicateRowCount: duplicateRowIndices.length,
      duplicateRowIndices,
      invalidFormatCells: invalidFormatCells.slice(0, 100),
      consistencyIssues,
      overallQualityLabel,
    },
  };
}

/**
 * Isolated Dataset Registry (Phase 36).
 * Preserves immutable original datasets and enforces Phase 33 ownership,
 * permission checks, and single-use approval before overwriting stored records.
 */
export class DatasetRegistry {
  private datasets = new Map<string, { record: import('./dataIntelligenceEngine').DatasetRecord; archived?: boolean }>();

  register(record: import('./dataIntelligenceEngine').DatasetRecord): import('./dataIntelligenceEngine').DatasetRecord {
    this.datasets.set(record.datasetId, { record: cloneDataset(record) });
    return cloneDataset(record);
  }

  get(datasetId: string, callerPrincipalId: string): { ok: true; dataset: import('./dataIntelligenceEngine').DatasetRecord } | { ok: false; error: string } {
    const entry = this.datasets.get(datasetId);
    if (!entry) return { ok: false, error: `Dataset "${datasetId}" not found.` };

    const perm = authorizePrincipalAction({
      callerPrincipalId,
      action: 'filesystem.read',
      resource: `dataset:${datasetId}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }
    return { ok: true, dataset: cloneDataset(entry.record) };
  }

  overwriteWithApproval(params: {
    datasetId: string;
    updatedRecord: import('./dataIntelligenceEngine').DatasetRecord;
    callerPrincipalId: string;
    approvalToken?: string;
  }): { ok: true; dataset: import('./dataIntelligenceEngine').DatasetRecord } | { ok: false; error: string } {
    const existing = this.datasets.get(params.datasetId);
    if (!existing) return { ok: false, error: `Dataset "${params.datasetId}" not found.` };

    if (!params.approvalToken) {
      return {
        ok: false,
        error: 'Explicit single-use approval token is required before modifying an existing dataset.',
      };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'filesystem.update',
      resource: `dataset:${params.datasetId}`,
      approvalConfirmed: true,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const consumed = approvalDelegation.consumeApproval({
      approvalId: params.approvalToken,
      principalId: params.callerPrincipalId,
      action: 'filesystem.update',
      resource: `dataset:${params.datasetId}`,
    });
    if (!consumed.valid) {
      return { ok: false, error: consumed.reason };
    }

    this.datasets.set(params.datasetId, { record: cloneDataset(params.updatedRecord) });
    identityAudit.record({
      principalId: params.callerPrincipalId,
      action: 'analytics.dataset_overwrite',
      resource: `dataset:${params.datasetId}`,
      outcome: 'allow',
      reason: `Overwrote dataset "${params.datasetId}" after consuming single-use approval.`,
      policyVersion: perm.policyVersion,
    });
    return { ok: true, dataset: cloneDataset(params.updatedRecord) };
  }

  listForPrincipal(callerPrincipalId: string): import('./dataIntelligenceEngine').DatasetRecord[] {
    const perm = authorizePrincipalAction({
      callerPrincipalId,
      action: 'filesystem.read',
      resource: 'dataset:*',
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return [];
    }
    return Array.from(this.datasets.values()).map((e) => cloneDataset(e.record));
  }

  clear(): void {
    this.datasets.clear();
  }
}

function cloneDataset(rec: import('./dataIntelligenceEngine').DatasetRecord): import('./dataIntelligenceEngine').DatasetRecord {
  return {
    ...rec,
    columns: [...rec.columns],
    rows: rec.rows.map((r) => ({ ...r })),
    schema: rec.schema.map((s) => ({ ...s, sampleValues: [...s.sampleValues] })),
    quality: {
      ...rec.quality,
      duplicateRowIndices: [...rec.quality.duplicateRowIndices],
      invalidFormatCells: rec.quality.invalidFormatCells.map((c) => ({ ...c })),
      consistencyIssues: [...rec.quality.consistencyIssues],
    },
    securityFlags: [...rec.securityFlags],
    limitations: [...rec.limitations],
  };
}

export const datasetRegistry = new DatasetRegistry();
