import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { browserSecurity } from '../browser/browserSecurity';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { authorizePrincipalAction, isAgentIsolated } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { knowledgeQueryEngine, type EvidenceCitation } from '../knowledge/queryEngine';
import { researchEvidenceEngine } from '../research/researchEvidenceEngine';
import {
  ANALYTICS_TIMEOUT_MS,
  type AnalyticsSessionResult,
  type AnomalyDetectionResult,
  type ComparisonResult,
  type CorrelationPairResult,
  type DatasetRecord,
  type DatasetSourceFormat,
  type DecisionAlternativeInput,
  type DecisionAnalysisResult,
  type DecisionCriterion,
  type DescriptiveStats,
  type ForecastMethod,
  type ForecastResult,
  type LinearRegressionResult,
  type TrendAnalysisResult,
  type VisualizationSpec,
} from './dataIntelligenceEngine';
import { profileDatasetInput } from './datasetProfiler';
import { datasetRegistry } from './datasetRegistry';
import { previewAndCleanDataset, rollbackCleanedDataset } from './dataCleaningEngine';
import { computeDescriptiveStats, computeLinearRegression, extractNumericColumn } from './statisticalEngine';
import { computeCorrelationMatrix } from './correlationEngine';
import { analyzeTrend } from './trendAnalysisEngine';
import { detectAnomalies } from './anomalyDetectionEngine';
import { compareDatasetsOrScenarios } from './comparisonEngine';
import { generateForecast } from './forecastingEngine';
import { evaluateDecisionAlternatives } from './decisionSupportEngine';
import { buildAnalyticsReport } from './analyticsReportBuilder';

function buildVisualizations(params: {
  dataset: DatasetRecord;
  statsByColumn: DescriptiveStats[];
  correlations: CorrelationPairResult[];
  trends: TrendAnalysisResult[];
}): VisualizationSpec[] {
  const specs: VisualizationSpec[] = [];
  const { dataset, statsByColumn, correlations, trends } = params;
  const numericCols = dataset.schema.filter((c) => c.inferredType === 'number');
  const catCol = dataset.schema.find((c) => c.inferredType === 'string' || c.inferredType === 'date');
  const primaryNumCol = numericCols[0];

  // 1. Bar chart: top category frequencies or numeric mean comparison across columns
  if (primaryNumCol && catCol) {
    const grouped = new Map<string, { sum: number; count: number }>();
    for (const r of dataset.rows) {
      const k = r[catCol.name];
      const v = r[primaryNumCol.name];
      if (k !== null && k !== undefined && k !== '' && typeof v === 'number' && Number.isFinite(v)) {
        const key = String(k);
        const cur = grouped.get(key) ?? { sum: 0, count: 0 };
        cur.sum += v;
        cur.count += 1;
        grouped.set(key, cur);
      }
    }
    const pts = Array.from(grouped.entries())
      .slice(0, 10)
      .map(([k, agg]) => ({
        x: k,
        y: Number((agg.sum / agg.count).toFixed(4)),
        label: k,
      }));
    if (pts.length > 0) {
      specs.push({
        chartId: 'viz_bar_category',
        kind: 'bar',
        title: `Mean ${primaryNumCol.name} by ${catCol.name}`,
        xAxisLabel: catCol.name,
        yAxisLabel: `Mean ${primaryNumCol.name}`,
        unit: primaryNumCol.detectedUnit,
        points: pts,
        accessibleTable: pts.map((p) => ({ label: String(p.x), value: String(p.y) })),
      });
    }
  } else if (statsByColumn.some((s) => s.status === 'OK')) {
    const pts = statsByColumn
      .filter((s) => s.status === 'OK' && s.mean !== null)
      .slice(0, 10)
      .map((s) => ({ x: s.column, y: s.mean!, label: s.column }));
    specs.push({
      chartId: 'viz_bar_means',
      kind: 'bar',
      title: 'Column Means Comparison',
      xAxisLabel: 'Numeric Column',
      yAxisLabel: 'Mean Value',
      points: pts,
      accessibleTable: pts.map((p) => ({ label: String(p.x), value: String(p.y) })),
    });
  }

  // 2. Line chart: primary numeric sequential trend
  if (primaryNumCol && trends[0]?.status === 'OK') {
    const { values } = extractNumericColumn(dataset.rows, primaryNumCol.name);
    const pts = values.slice(0, 60).map((val, idx) => ({
      x: idx + 1,
      y: val,
      label: `Row ${idx + 1}`,
    }));
    specs.push({
      chartId: 'viz_line_trend',
      kind: 'line',
      title: `Sequential Series: ${primaryNumCol.name}`,
      xAxisLabel: 'Observation Index',
      yAxisLabel: primaryNumCol.name,
      unit: primaryNumCol.detectedUnit,
      points: pts,
      accessibleTable: pts.map((p) => ({ label: `Obs ${p.x}`, value: String(p.y) })),
    });
  }

  // 3. Scatter plot: first 2 numeric columns
  if (numericCols.length >= 2) {
    const xCol = numericCols[0].name;
    const yCol = numericCols[1].name;
    const pts: Array<{ x: number; y: number; label: string }> = [];
    dataset.rows.forEach((r, idx) => {
      const xv = r[xCol];
      const yv = r[yCol];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
        pts.push({ x: xv, y: yv, label: `Row ${idx + 1}` });
      }
    });
    if (pts.length >= 2) {
      specs.push({
        chartId: 'viz_scatter_pair',
        kind: 'scatter',
        title: `${yCol} vs ${xCol}`,
        xAxisLabel: xCol,
        yAxisLabel: yCol,
        points: pts.slice(0, 120),
        accessibleTable: pts.slice(0, 20).map((p) => ({ label: `${xCol}=${p.x}`, value: `${yCol}=${p.y}` })),
      });
    }
  }

  // 4. Histogram: deterministic 5-bin distribution of primary numeric column
  if (primaryNumCol) {
    const { values } = extractNumericColumn(dataset.rows, primaryNumCol.name);
    if (values.length >= 2) {
      const min = Math.min(...values);
      const max = Math.max(...values);
      const binCount = 5;
      const width = max === min ? 1 : (max - min) / binCount;
      const counts = new Array<number>(binCount).fill(0);
      for (const v of values) {
        const rawIdx = max === min ? 0 : Math.floor((v - min) / width);
        counts[Math.min(binCount - 1, Math.max(0, rawIdx))] += 1;
      }
      const pts = counts.map((c, idx) => {
        const lo = (min + idx * width).toFixed(2);
        const hi = (min + (idx + 1) * width).toFixed(2);
        return { x: `${lo}–${hi}`, y: c, label: `[${lo}, ${hi}]` };
      });
      specs.push({
        chartId: 'viz_histogram',
        kind: 'histogram',
        title: `Distribution Histogram: ${primaryNumCol.name}`,
        xAxisLabel: `${primaryNumCol.name} Bin`,
        yAxisLabel: 'Frequency Count',
        points: pts,
        accessibleTable: pts.map((p) => ({ label: String(p.x), value: String(p.y) })),
      });
    }
  }

  // 5. Pie chart: categorical breakdown
  if (catCol) {
    const catStat = statsByColumn.find((s) => s.column === catCol.name);
    if (catStat && catStat.frequencyTop.length > 0) {
      const pts = catStat.frequencyTop.slice(0, 6).map((b) => ({
        x: b.label,
        y: b.count,
        label: `${b.label} (${(b.ratio * 100).toFixed(1)}%)`,
      }));
      specs.push({
        chartId: 'viz_pie_categories',
        kind: 'pie',
        title: `Category Share: ${catCol.name}`,
        xAxisLabel: catCol.name,
        yAxisLabel: 'Row Count',
        points: pts,
        accessibleTable: pts.map((p) => ({ label: String(p.x), value: String(p.y) })),
      });
    }
  }

  // 6. Heatmap: pairwise correlation strength
  if (correlations.length > 0) {
    const pts = correlations.slice(0, 12).map((c) => ({
      x: `${c.columnA}×${c.columnB}`,
      y: c.pearsonR ?? 0,
      label: `${c.columnA} vs ${c.columnB}: r=${c.pearsonR ?? 'n/a'}`,
    }));
    specs.push({
      chartId: 'viz_heatmap_corr',
      kind: 'heatmap',
      title: 'Correlation Matrix Heatmap (Pearson r)',
      xAxisLabel: 'Column Pair',
      yAxisLabel: 'Pearson r',
      points: pts,
      accessibleTable: pts.map((p) => ({ label: String(p.x), value: String(p.y) })),
    });
  }

  return specs;
}

export class AnalyticsOrchestrator {
  private sessions: AnalyticsSessionResult[] = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  async runAnalyticsSession(params: {
    name: string;
    format: DatasetSourceFormat;
    callerPrincipalId: string;
    rawText?: string;
    bytes?: Uint8Array;
    rows?: Array<Record<string, unknown>>;
    originNote?: string;
    forecastMethod?: ForecastMethod;
    forecastHorizon?: number;
    zThreshold?: number;
    minThreshold?: number;
    maxThreshold?: number;
  }): Promise<AnalyticsSessionResult> {
    identityOrchestrator.ensureInitialized();
    const sessionId = `ases_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const startedAt = Date.now();

    if (securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped()) {
      const haltedDataset: DatasetRecord = {
        datasetId: `ds_halted_${sessionId}`,
        name: params.name,
        format: params.format,
        originNote: 'Halted prior to ingestion by HULK emergency stop',
        ownerPrincipalId: params.callerPrincipalId,
        columns: [],
        rows: [],
        schema: [],
        quality: {
          totalRows: 0,
          totalColumns: 0,
          missingCellCount: 0,
          completenessRatio: 0,
          duplicateRowCount: 0,
          duplicateRowIndices: [],
          invalidFormatCells: [],
          consistencyIssues: ['Halted by active HULK emergency stop.'],
          overallQualityLabel: 'EMPTY',
        },
        checksum: '',
        bytesSize: 0,
        truncated: false,
        immutableOriginal: true,
        securityFlags: ['hulk_emergency_stop'],
        limitations: ['Analytics execution halted immediately by HULK emergency stop.'],
        createdAt: startedAt,
      };
      const report = buildAnalyticsReport({
        dataset: haltedDataset,
        statsByColumn: [],
        correlations: [],
        regressions: [],
        trends: [],
        anomalies: [],
        forecasts: [],
        researchEvidenceRefs: [],
        knowledgeCitations: [],
      });
      const halted: AnalyticsSessionResult = {
        sessionId,
        dataset: haltedDataset,
        statsByColumn: [],
        correlations: [],
        regressions: [],
        trends: [],
        anomalies: [],
        forecasts: [],
        visualizations: [],
        report,
        agentAssignments: UNIVERSAL_AGENT_ROSTER.map((a) => ({
          agentId: a.agentId,
          role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
        })),
        haltedByEmergencyStop: true,
        createdAt: Date.now(),
      };
      this.sessions.unshift(halted);
      this.notify();
      return halted;
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'filesystem.read',
      resource: `dataset:${params.name}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      throw new Error(`Analytics access denied for "${params.callerPrincipalId}": ${perm.reason}`);
    }

    const profiled = await profileDatasetInput({
      name: params.name,
      format: params.format,
      ownerPrincipalId: params.callerPrincipalId,
      rawText: params.rawText,
      rawBytes: params.bytes,
      rowsInput: params.rows,
    });
    if (!profiled.ok) {
      throw new Error(profiled.error);
    }
    const dataset = profiled.dataset;

    datasetRegistry.register(dataset);

    const boundedCols = dataset.columns.slice(0, 24);
    const statsByColumn = boundedCols.map((c) => computeDescriptiveStats(dataset.rows, c));

    const numericCols = dataset.schema
      .filter((s) => s.inferredType === 'number')
      .map((s) => s.name);

    const correlations = computeCorrelationMatrix(dataset.rows, numericCols);
    const regressions: LinearRegressionResult[] = [];
    for (let i = 0; i < Math.min(3, numericCols.length - 1); i++) {
      regressions.push(computeLinearRegression(dataset.rows, numericCols[i], numericCols[i + 1]));
    }

    const trends: TrendAnalysisResult[] = [];
    const anomalies: AnomalyDetectionResult[] = [];
    const forecasts: ForecastResult[] = [];

    for (const col of numericCols.slice(0, 6)) {
      if (Date.now() - startedAt > ANALYTICS_TIMEOUT_MS) break;
      trends.push(analyzeTrend(dataset.rows, col));
      anomalies.push(
        detectAnomalies(dataset.rows, col, {
          zThreshold: params.zThreshold,
          minAllowed: params.minThreshold,
          maxAllowed: params.maxThreshold,
        })
      );
      const { values } = extractNumericColumn(dataset.rows, col);
      forecasts.push(
        generateForecast({
          column: col,
          values,
          method: params.forecastMethod ?? 'linear_trend',
          horizon: params.forecastHorizon ?? 3,
        })
      );
    }

    const visualizations = buildVisualizations({
      dataset,
      statsByColumn,
      correlations,
      trends,
    });

    // Link Phase 35 research evidence & Phase 19 knowledge citations deterministically
    const tokens = new Set(
      `${dataset.name} ${dataset.columns.join(' ')}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3)
    );
    const researchEvidenceRefs = researchEvidenceEngine
      .listAll()
      .filter((ev) =>
        Array.from(tokens).some((t) => ev.supportingText.toLowerCase().includes(t) || ev.urlOrFileRef.toLowerCase().includes(t))
      )
      .slice(0, 10);

    const khits = knowledgeQueryEngine.searchKnowledge(`${dataset.name} ${numericCols.join(' ')}`, { limit: 6 });
    const knowledgeCitations: EvidenceCitation[] = khits.map((h, idx) => ({
      citationNumber: idx + 1,
      recordId: h.record.id,
      sourceName: h.record.sourceName,
      sourceType: h.record.sourceType,
      location: h.record.location,
      timestamp: h.record.timestamp,
      score: h.score,
      excerpt: h.excerpts[0] ?? h.record.text.slice(0, 160),
      explanation: h.explanation,
      provenance: `${h.record.provenance.origin} · by ${h.record.provenance.createdBy}`,
    }));

    const report = buildAnalyticsReport({
      dataset,
      statsByColumn,
      correlations,
      regressions,
      trends,
      anomalies,
      forecasts,
      researchEvidenceRefs,
      knowledgeCitations,
    });

    const agentAssignments = UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
    }));

    const result: AnalyticsSessionResult = {
      sessionId,
      dataset,
      statsByColumn,
      correlations,
      regressions,
      trends,
      anomalies,
      forecasts,
      visualizations,
      report,
      agentAssignments,
      haltedByEmergencyStop: false,
      createdAt: Date.now(),
    };

    this.sessions.unshift(result);
    if (this.sessions.length > 30) this.sessions.pop();

    securityGuard.recordAudit(
      'banner',
      'analytics_session_complete',
      'allowed',
      `Analytics session ${sessionId} analyzed "${dataset.name}" (${dataset.quality.totalRows} rows x ${dataset.quality.totalColumns} cols).`,
      'info'
    );

    messageBus.emit({
      missionId: sessionId,
      fromAgentId: 'banner',
      toAgentId: 'jarvis',
      type: 'result_submit',
      summary: `Analytics session ${sessionId} completed for "${dataset.name}".`,
    });

    this.notify();
    return result;
  }

  previewCleaning: typeof previewAndCleanDataset = (params) => previewAndCleanDataset(params);
  rollbackCleaning: typeof rollbackCleanedDataset = (snapshot, original) =>
    rollbackCleanedDataset(snapshot, original);
  compare: typeof compareDatasetsOrScenarios = (params): ComparisonResult => compareDatasetsOrScenarios(params);
  evaluateDecision = (params: {
    decisionId?: string;
    criteria: DecisionCriterion[];
    alternatives: DecisionAlternativeInput[];
  }): DecisionAnalysisResult => evaluateDecisionAlternatives(params);

  overwriteDatasetWithApproval(params: {
    datasetId: string;
    updatedRecord: DatasetRecord;
    callerPrincipalId: string;
    approvalToken?: string;
  }) {
    return datasetRegistry.overwriteWithApproval(params);
  }

  issueOverwriteApproval(callerPrincipalId: string, datasetId: string) {
    return approvalDelegation.issueApproval({
      principalId: callerPrincipalId,
      action: 'filesystem.update',
      resource: `dataset:${datasetId}`,
    });
  }

  triggerEmergencyStop(reason = 'HULK emergency stop from Analytics Centre'): void {
    identityOrchestrator.triggerEmergencyRevocation(reason);
    browserSecurity.setEmergencyStop(true, 'hulk');
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped();
  }

  getHistory(): AnalyticsSessionResult[] {
    return [...this.sessions];
  }

  clear(): void {
    this.sessions = [];
    datasetRegistry.clear();
    this.notify();
  }
}

export const analyticsOrchestrator = new AnalyticsOrchestrator();
