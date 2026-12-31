import { processStructuredDataBytes } from '../multimodal/structuredDataPipeline';
import { computeBackupChecksum } from '../quality/debuggingEngine';
import { redactBrowserSecrets } from '../browser/browserSecurity';
import { detectSuspiciousPatterns } from '../security/inputTrustEngine';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { researchEvidenceEngine } from '../research/researchEvidenceEngine';
import { projectManager } from '../workspace/projectManager';
import {
  MAX_ANALYTICS_BYTES,
  MAX_ANALYTICS_ROWS,
  type DataRow,
  type DatasetRecord,
  type DatasetSourceFormat,
} from './dataIntelligenceEngine';
import { analyzeDatasetSchemaAndQuality, sanitizeRowKeys } from './schemaAnalyzer';

/**
 * Dataset Profiler & Multi-Format Loader (Phase 36).
 * Reuses Phase 18 structuredDataPipeline for CSV/TSV/JSON/XLSX and integrates
 * Phase 19 knowledge records, Phase 21 projects, and Phase 35 research evidence.
 */
export async function profileDatasetInput(params: {
  datasetId?: string;
  name: string;
  format: DatasetSourceFormat;
  ownerPrincipalId: string;
  rawText?: string;
  rawBytes?: Uint8Array;
  rowsInput?: Array<Record<string, unknown>>;
}): Promise<{ ok: true; dataset: DatasetRecord } | { ok: false; error: string }> {
  const bytes =
    params.rawBytes ??
    (params.rawText !== undefined ? new TextEncoder().encode(params.rawText) : undefined);

  if (bytes && bytes.byteLength > MAX_ANALYTICS_BYTES) {
    return {
      ok: false,
      error: `Dataset "${params.name}" exceeds max analytics size cap (${MAX_ANALYTICS_BYTES} bytes).`,
    };
  }

  let columns: string[] = [];
  let rows: DataRow[] = [];
  let originNote = `${params.format} input`;
  const limitations: string[] = [];
  let structuredAnalysis;
  let truncated = false;

  if (params.format === 'csv' || params.format === 'tsv' || params.format === 'json' || params.format === 'xlsx') {
    if (!bytes) {
      return { ok: false, error: `No raw content or bytes provided for ${params.format.toUpperCase()} dataset "${params.name}".` };
    }
    const extName = params.name.endsWith(`.${params.format}`) ? params.name : `${params.name}.${params.format}`;
    structuredAnalysis = await processStructuredDataBytes(extName, bytes);
    if (!structuredAnalysis.valid && structuredAnalysis.rowCount === 0) {
      return { ok: false, error: structuredAnalysis.validationErrors.join('; ') || 'Invalid structured dataset.' };
    }
    columns = [...structuredAnalysis.columns];
    rows = structuredAnalysis.rows.map((r) => sanitizeRowKeys(r));
    truncated = structuredAnalysis.truncated;
    limitations.push(...structuredAnalysis.limitations);
  } else if (params.format === 'research_evidence') {
    const evList = researchEvidenceEngine.listAll();
    if (evList.length === 0 && !params.rowsInput) {
      return { ok: false, error: 'No Phase 35 research evidence records available to profile.' };
    }
    const srcRows = params.rowsInput ?? evList.map((e) => ({
      evidenceId: e.evidenceId,
      claimId: e.claimId,
      sourceType: e.sourceType,
      originKind: e.originKind,
      verificationStatus: e.verificationStatus,
      sourceExists: e.tracking.sourceExists,
      sourceAuthentic: e.tracking.sourceAuthentic,
      corroborated: e.tracking.independentCorroboration,
      currentlyValid: e.tracking.currentlyValid,
    }));
    rows = srcRows.slice(0, MAX_ANALYTICS_ROWS + 1).map((r) => sanitizeRowKeys(r));
    columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    originNote = 'Phase 35 Research Evidence Engine';
  } else if (params.format === 'knowledge_index') {
    await crossModalIndex.hydrate();
    const recs = crossModalIndex.getAllRecords();
    const srcRows = params.rowsInput ?? recs.map((r) => ({
      id: r.id,
      sourceType: r.sourceType,
      sourceName: r.sourceName,
      category: r.category,
      confidence: r.confidence,
      factsCount: r.facts.length,
      timestamp: r.timestamp,
      stale: r.stale,
    }));
    rows = srcRows.slice(0, MAX_ANALYTICS_ROWS + 1).map((r) => sanitizeRowKeys(r));
    columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    originNote = 'Phase 19 Cross-Modal Knowledge Index';
  } else if (params.format === 'project_dataset') {
    await projectManager.hydrate();
    const projects = projectManager.getAllProjects();
    const srcRows = params.rowsInput ?? projects.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
      goalsCount: p.goalIds.length,
      missionsCount: p.missionIds.length,
      knowledgeCount: p.knowledgeRecordIds.length,
      updatedAt: p.updatedAt,
    }));
    rows = srcRows.slice(0, MAX_ANALYTICS_ROWS + 1).map((r) => sanitizeRowKeys(r));
    columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    originNote = 'Phase 21 Local Project Workspace';
  } else {
    const srcRows = params.rowsInput ?? [];
    if (srcRows.length === 0 && params.rawText) {
      const parsed = await processStructuredDataBytes(`${params.name}.json`, new TextEncoder().encode(params.rawText));
      if (!parsed.valid && parsed.rowCount === 0) {
        return { ok: false, error: parsed.validationErrors.join('; ') || 'Could not parse user_structured input.' };
      }
      columns = [...parsed.columns];
      rows = parsed.rows.map((r) => sanitizeRowKeys(r));
    } else {
      rows = srcRows.slice(0, MAX_ANALYTICS_ROWS + 1).map((r) => sanitizeRowKeys(r));
      columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    }
    originNote = 'User-provided structured data';
  }

  if (rows.length > MAX_ANALYTICS_ROWS) {
    rows = rows.slice(0, MAX_ANALYTICS_ROWS);
    truncated = true;
    limitations.push(`Row count capped at ${MAX_ANALYTICS_ROWS} rows for bounded execution.`);
  }

  // Defensive redaction & prompt-injection/XSS pattern flagging across string cells
  const securityFlags = new Set<string>();
  rows = rows.map((row) => {
    const cleanRow: DataRow = {};
    for (const [k, val] of Object.entries(row)) {
      if (typeof val === 'string') {
        const flags = detectSuspiciousPatterns(val);
        flags.forEach((f) => securityFlags.add(f));
        const red = redactBrowserSecrets(val);
        if (red.redactedCount > 0) securityFlags.add('secrets_redacted');
        cleanRow[k] = red.text.replace(/<script[\s\S]*?<\/script>/gi, '[REMOVED_SCRIPT]');
      } else {
        cleanRow[k] = val;
      }
    }
    return cleanRow;
  });

  const { schema, quality } = analyzeDatasetSchemaAndQuality(columns, rows);
  const serialized = JSON.stringify({ columns, rows });
  const now = Date.now();

  return {
    ok: true,
    dataset: {
      datasetId: params.datasetId ?? `ds_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: params.name,
      format: params.format,
      originNote,
      ownerPrincipalId: params.ownerPrincipalId,
      columns,
      rows,
      schema,
      quality,
      checksum: computeBackupChecksum(serialized),
      bytesSize: bytes?.byteLength ?? new TextEncoder().encode(serialized).length,
      truncated,
      immutableOriginal: true,
      securityFlags: Array.from(securityFlags),
      limitations,
      structuredAnalysis,
      createdAt: now,
    },
  };
}
