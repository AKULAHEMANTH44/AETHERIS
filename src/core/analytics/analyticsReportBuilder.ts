import { redactBrowserSecrets } from '../browser/browserSecurity';
import { exportDatasetToCsv } from '../multimodal/structuredDataPipeline';
import type { EvidenceCitation } from '../knowledge/queryEngine';
import type { ResearchEvidenceRecord } from '../research/researchSpecification';
import type {
  AnalyticsReport,
  AnomalyDetectionResult,
  CorrelationPairResult,
  DatasetRecord,
  DescriptiveStats,
  ForecastResult,
  LinearRegressionResult,
  TrendAnalysisResult,
} from './dataIntelligenceEngine';

export function buildAnalyticsReport(params: {
  dataset: DatasetRecord;
  statsByColumn: DescriptiveStats[];
  correlations: CorrelationPairResult[];
  regressions: LinearRegressionResult[];
  trends: TrendAnalysisResult[];
  anomalies: AnomalyDetectionResult[];
  forecasts: ForecastResult[];
  researchEvidenceRefs: ResearchEvidenceRecord[];
  knowledgeCitations: EvidenceCitation[];
}): AnalyticsReport {
  const { dataset } = params;
  const createdAt = Date.now();
  const reportId = `arpt_${createdAt}_${Math.random().toString(36).slice(2, 7)}`;

  const measuredDataSummary =
    `Measured dataset "${dataset.name}" (${dataset.format.toUpperCase()}): ${dataset.quality.totalRows} row(s), ` +
    `${dataset.quality.totalColumns} column(s), completeness ${(dataset.quality.completenessRatio * 100).toFixed(1)}%, ` +
    `quality ${dataset.quality.overallQualityLabel}, duplicate rows ${dataset.quality.duplicateRowCount}.`;

  const okStats = params.statsByColumn.filter((s) => s.status === 'OK');
  const derivedStatisticsSummary =
    okStats.length === 0
      ? 'No numeric columns available for statistical calculation.'
      : okStats
          .map(
            (s) =>
              `${s.column}: n=${s.count}, mean=${s.mean}, median=${s.median}, stdDev=${s.stdDev ?? 'n/a'}, min=${s.min}, max=${s.max}`
          )
          .join(' | ');

  const analyticalInterpretations: string[] = [];
  for (const corr of params.correlations) {
    if (corr.pearsonR !== null) {
      analyticalInterpretations.push(
        `${corr.columnA} vs ${corr.columnB}: ${corr.strengthLabel} association (Pearson r=${corr.pearsonR}, Spearman rho=${corr.spearmanRho}). ${corr.causationWarning}`
      );
    }
  }
  for (const reg of params.regressions) {
    if (reg.status === 'OK') {
      analyticalInterpretations.push(
        `Linear fit ${reg.equation} (R^2=${reg.rSquared}, MAE=${reg.mae}, RMSE=${reg.rmse}).`
      );
    }
  }
  for (const tr of params.trends) {
    if (tr.status === 'OK') {
      analyticalInterpretations.push(
        `${tr.column} trend: ${tr.direction} (slope=${tr.slopePerStep}/step${tr.seasonalCycleDetected ? `, cyclic period ~${tr.seasonalPeriod}` : ''}).`
      );
    }
  }
  for (const anom of params.anomalies) {
    if (anom.anomalies.length > 0) {
      analyticalInterpretations.push(
        `${anom.column}: ${anom.anomalies.length} flagged observation(s) via Z-score/IQR (${anom.anomalies.map((a) => `${a.classification}@row${a.rowIndex}`).join(', ')}).`
      );
    }
  }
  for (const fc of params.forecasts) {
    if (fc.status === 'OK') {
      analyticalInterpretations.push(
        `${fc.column} forecast (${fc.method}, h=${fc.horizon}): next=${fc.predictions[0]?.pointForecast ?? 'n/a'}, MAE=${fc.errors.mae}, RMSE=${fc.errors.rmse}. ${fc.guaranteeDisclaimer}`
      );
    } else {
      analyticalInterpretations.push(
        `${fc.column} forecast (${fc.method}): ${fc.status} — ${fc.limitations.join(' ')}`
      );
    }
  }

  const provenanceRefs = [
    `dataset:${dataset.datasetId}:sha256_stub:${dataset.checksum}`,
    `owner:${dataset.ownerPrincipalId}`,
    `origin:${dataset.originNote}`,
    ...params.researchEvidenceRefs.map((e) => `research:${e.evidenceId}:${e.urlOrFileRef}`),
    ...params.knowledgeCitations.map((c) => `knowledge:${c.recordId}:${c.location}`),
  ];

  const limitations = Array.from(
    new Set([
      ...dataset.limitations,
      ...params.forecasts.flatMap((f) => f.limitations),
      'All interpretations are deterministic mathematical derivations and exclude generative speculation.',
    ])
  );

  const mdLines: string[] = [
    `# Aetheris Analytics Report: ${dataset.name}`,
    `Report ID: ${reportId}`,
    `Checksum: ${dataset.checksum}`,
    '',
    '## 1. Measured Data (Direct Observations)',
    measuredDataSummary,
    '',
    '## 2. Derived Statistics (Calculated Summaries)',
    derivedStatisticsSummary,
    '',
    '## 3. Analytical Interpretations (Pattern & Model Outputs)',
    ...(analyticalInterpretations.length > 0
      ? analyticalInterpretations.map((i) => `- ${i}`)
      : ['- No analytical patterns exceeded reporting thresholds.']),
    '',
    '## 4. Research Evidence & Knowledge Citations',
    ...(params.researchEvidenceRefs.length > 0
      ? params.researchEvidenceRefs.map((e) => `- [${e.verificationStatus}] ${e.supportingText} (${e.urlOrFileRef})`)
      : ['- No linked Phase 35 research evidence records.']),
    ...(params.knowledgeCitations.length > 0
      ? params.knowledgeCitations.map((c) => `- [Citation #${c.citationNumber}] ${c.sourceName}: ${c.excerpt}`)
      : ['- No linked Phase 19 knowledge citations.']),
    '',
    '## 5. Provenance & Limitations',
    ...provenanceRefs.map((p) => `- ${p}`),
    ...limitations.map((l) => `- Limitation: ${l}`),
  ];

  const serializedMarkdown = redactBrowserSecrets(mdLines.join('\n')).text;
  const jsonPayload = {
    reportId,
    datasetId: dataset.datasetId,
    checksum: dataset.checksum,
    createdAt,
    measuredDataSummary,
    derivedStatisticsSummary,
    analyticalInterpretations,
    statsByColumn: params.statsByColumn,
    correlations: params.correlations,
    regressions: params.regressions,
    trends: params.trends,
    anomalies: params.anomalies,
    forecasts: params.forecasts,
    researchEvidenceRefs: params.researchEvidenceRefs,
    knowledgeCitations: params.knowledgeCitations,
    provenanceRefs,
    limitations,
  };
  const serializedJson = redactBrowserSecrets(JSON.stringify(jsonPayload, null, 2)).text;

  return {
    reportId,
    datasetId: dataset.datasetId,
    title: `Analytics Report: ${dataset.name}`,
    createdAt,
    measuredDataSummary,
    derivedStatisticsSummary,
    analyticalInterpretations,
    provenanceRefs,
    researchEvidenceRefs: params.researchEvidenceRefs,
    knowledgeCitations: params.knowledgeCitations,
    limitations,
    serializedMarkdown,
    serializedJson,
  };
}

export function exportAnalyticsDatasetCsv(dataset: DatasetRecord): string {
  const csv = exportDatasetToCsv(dataset.columns, dataset.rows);
  return redactBrowserSecrets(csv).text;
}
