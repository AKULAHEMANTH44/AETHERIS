import { computeBackupChecksum } from '../quality/debuggingEngine';
import { normalizeDateIso, normalizeNumericAndUnit } from '../research/researchClaimExtractor';
import {
  roundNum,
  type CellValue,
  type CleanedDatasetSnapshot,
  type CleaningOperationKind,
  type CleaningPreview,
  type DataRow,
  type DatasetRecord,
} from './dataIntelligenceEngine';
import { analyzeDatasetSchemaAndQuality } from './schemaAnalyzer';

function numericValuesForColumn(rows: DataRow[], col: string): number[] {
  const out: number[] = [];
  for (const r of rows) {
    const v = r[col];
    if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
  }
  return out;
}

function medianOf(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

/**
 * Deterministic Data Cleaning Engine (Phase 36).
 * Generates previews before transforming data and returns a reversible new
 * snapshot without mutating the original dataset.
 */
export function previewAndCleanDataset(params: {
  dataset: DatasetRecord;
  operations: CleaningOperationKind[];
  targetColumns?: string[];
}): CleanedDatasetSnapshot {
  const originalRows = params.dataset.rows.map((r) => ({ ...r }));
  let working: DataRow[] = params.dataset.rows.map((r) => ({ ...r }));
  const cols = params.targetColumns && params.targetColumns.length > 0
    ? params.targetColumns
    : params.dataset.columns;

  const sampleChanges: CleaningPreview['sampleChanges'] = [];
  let cellsModifiedCount = 0;
  let duplicatesRemoved = 0;

  const recordChange = (rowIndex: number, column: string, before: CellValue, after: CellValue) => {
    if (before === after) return;
    cellsModifiedCount += 1;
    if (sampleChanges.length < 40) {
      sampleChanges.push({ rowIndex, column, before, after });
    }
  };

  for (const op of params.operations) {
    if (op === 'remove_duplicates') {
      const seen = new Set<string>();
      const deduped: DataRow[] = [];
      for (const r of working) {
        const key = JSON.stringify(params.dataset.columns.map((c) => r[c] ?? null));
        if (seen.has(key)) {
          duplicatesRemoved += 1;
        } else {
          seen.add(key);
          deduped.push(r);
        }
      }
      working = deduped;
    } else if (op === 'drop_missing_rows') {
      working = working.filter((r) =>
        cols.every((c) => r[c] !== null && r[c] !== undefined && r[c] !== '')
      );
    } else if (op === 'fill_missing_mean' || op === 'fill_missing_median') {
      for (const col of cols) {
        const nums = numericValuesForColumn(working, col);
        if (nums.length === 0) continue;
        const fill =
          op === 'fill_missing_mean'
            ? roundNum(nums.reduce((a, b) => a + b, 0) / nums.length)
            : roundNum(medianOf(nums)!);
        working.forEach((r, idx) => {
          if (r[col] === null || r[col] === undefined || r[col] === '') {
            recordChange(idx, col, r[col] ?? null, fill);
            r[col] = fill;
          }
        });
      }
    } else if (op === 'trim_strings') {
      working.forEach((r, idx) => {
        for (const col of cols) {
          const v = r[col];
          if (typeof v === 'string') {
            const trimmed = v.trim().replace(/\s+/g, ' ');
            if (trimmed !== v) {
              recordChange(idx, col, v, trimmed);
              r[col] = trimmed;
            }
          }
        }
      });
    } else if (op === 'normalize_dates') {
      working.forEach((r, idx) => {
        for (const col of cols) {
          const v = r[col];
          if (typeof v === 'string' && !/^\d+$/.test(v.trim())) {
            const iso = normalizeDateIso(v);
            if (iso && iso !== v) {
              recordChange(idx, col, v, iso);
              r[col] = iso;
            }
          }
        }
      });
    } else if (op === 'normalize_units') {
      working.forEach((r, idx) => {
        for (const col of cols) {
          const v = r[col];
          if (typeof v === 'string') {
            const m = v.trim().match(/^(-?\d+(?:\.\d+)?)\s*(ms|s|sec|min|hr|kb|mb|gb)$/i);
            if (m) {
              const norm = normalizeNumericAndUnit(Number(m[1]), m[2]);
              const formatted = `${roundNum(norm.value, 6)} ${norm.unit}`;
              if (formatted !== v) {
                recordChange(idx, col, v, formatted);
                r[col] = formatted;
              }
            }
          }
        }
      });
    }
  }

  const { schema, quality } = analyzeDatasetSchemaAndQuality(params.dataset.columns, working);
  const serialized = JSON.stringify({ columns: params.dataset.columns, rows: working });

  const preview: CleaningPreview = {
    sourceDatasetId: params.dataset.datasetId,
    operations: [...params.operations],
    targetColumns: [...cols],
    rowsBefore: originalRows.length,
    rowsAfter: working.length,
    cellsModifiedCount,
    duplicatesRemoved,
    sampleChanges,
    reversible: true,
    requiresApprovalToOverwriteOriginal: true,
  };

  const cleanedDataset: DatasetRecord = {
    ...params.dataset,
    datasetId: `${params.dataset.datasetId}_cleaned_${Date.now()}`,
    name: `${params.dataset.name} (Cleaned Snapshot)`,
    parentDatasetId: params.dataset.datasetId,
    rows: working,
    schema,
    quality,
    checksum: computeBackupChecksum(serialized),
    bytesSize: new TextEncoder().encode(serialized).length,
    createdAt: Date.now(),
  };

  return {
    cleanedDataset,
    preview,
    undoChecksum: params.dataset.checksum,
    undoRows: originalRows,
  };
}

export function rollbackCleanedDataset(snapshot: CleanedDatasetSnapshot, original: DatasetRecord): DatasetRecord {
  const { schema, quality } = analyzeDatasetSchemaAndQuality(original.columns, snapshot.undoRows);
  return {
    ...original,
    rows: snapshot.undoRows.map((r) => ({ ...r })),
    schema,
    quality,
    checksum: snapshot.undoChecksum,
  };
}
