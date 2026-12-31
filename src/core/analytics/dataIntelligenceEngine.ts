import type { StructuredDataAnalysis } from '../multimodal/formats';
import type { EvidenceCitation } from '../knowledge/queryEngine';
import type { ResearchEvidenceRecord } from '../research/researchSpecification';

export const MAX_ANALYTICS_BYTES = 512 * 1024;
export const MAX_ANALYTICS_ROWS = 5000;
export const ANALYTICS_TIMEOUT_MS = 10_000;

export type DatasetSourceFormat =
  | 'csv'
  | 'tsv'
  | 'json'
  | 'xlsx'
  | 'project_dataset'
  | 'knowledge_index'
  | 'research_evidence'
  | 'user_structured';

export type CellValue = string | number | boolean | null;
export type DataRow = Record<string, CellValue>;

export type InferredAnalyticsType = 'number' | 'boolean' | 'date' | 'string' | 'mixed' | 'empty';

export interface ColumnProfile {
  name: string;
  inferredType: InferredAnalyticsType;
  detectedUnit?: string;
  totalCount: number;
  missingCount: number;
  invalidFormatCount: number;
  uniqueCount: number;
  sampleValues: CellValue[];
}

export interface DataQualityReport {
  totalRows: number;
  totalColumns: number;
  missingCellCount: number;
  completenessRatio: number;
  duplicateRowCount: number;
  duplicateRowIndices: number[];
  invalidFormatCells: Array<{ rowIndex: number; column: string; value: string; reason: string }>;
  consistencyIssues: string[];
  overallQualityLabel: 'GOOD' | 'FAIR' | 'POOR' | 'EMPTY';
}

export interface DatasetRecord {
  datasetId: string;
  name: string;
  format: DatasetSourceFormat;
  originNote: string;
  ownerPrincipalId: string;
  columns: string[];
  rows: DataRow[];
  schema: ColumnProfile[];
  quality: DataQualityReport;
  checksum: string;
  bytesSize: number;
  truncated: boolean;
  immutableOriginal: true;
  parentDatasetId?: string;
  securityFlags: string[];
  limitations: string[];
  structuredAnalysis?: StructuredDataAnalysis;
  createdAt: number;
}

export type CleaningOperationKind =
  | 'remove_duplicates'
  | 'drop_missing_rows'
  | 'fill_missing_mean'
  | 'fill_missing_median'
  | 'normalize_dates'
  | 'normalize_units'
  | 'trim_strings';

export interface CleaningPreview {
  sourceDatasetId: string;
  operations: CleaningOperationKind[];
  targetColumns: string[];
  rowsBefore: number;
  rowsAfter: number;
  cellsModifiedCount: number;
  duplicatesRemoved: number;
  sampleChanges: Array<{ rowIndex: number; column: string; before: CellValue; after: CellValue }>;
  reversible: true;
  requiresApprovalToOverwriteOriginal: true;
}

export interface CleanedDatasetSnapshot {
  cleanedDataset: DatasetRecord;
  preview: CleaningPreview;
  undoChecksum: string;
  undoRows: DataRow[];
}

export interface FrequencyBin {
  label: string;
  count: number;
  ratio: number;
}

export interface DescriptiveStats {
  column: string;
  count: number;
  missingCount: number;
  invalidCount: number;
  mean: number | null;
  median: number | null;
  mode: Array<string | number>;
  min: number | null;
  max: number | null;
  range: number | null;
  variance: number | null; // sample variance when n >= 2
  populationVariance: number | null;
  stdDev: number | null;
  populationStdDev: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
  percentiles: { p10: number | null; p25: number | null; p50: number | null; p75: number | null; p90: number | null };
  weightedAverage?: number | null;
  frequencyTop: FrequencyBin[];
  formulas: string[];
  assumptions: string[];
  status: 'OK' | 'INSUFFICIENT_DATA';
}

export interface LinearRegressionResult {
  xColumn: string;
  yColumn: string;
  pairCount: number;
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  mae: number | null;
  rmse: number | null;
  equation: string;
  formula: string;
  status: 'OK' | 'INSUFFICIENT_DATA';
}

export interface CorrelationPairResult {
  columnA: string;
  columnB: string;
  pairCount: number;
  covariance: number | null;
  pearsonR: number | null;
  spearmanRho: number | null;
  strengthLabel: 'strong' | 'moderate' | 'weak' | 'insufficient';
  causationWarning: 'Correlation does not establish causation.';
}

export interface TrendAnalysisResult {
  column: string;
  pointCount: number;
  direction: 'upward' | 'downward' | 'flat' | 'insufficient';
  slopePerStep: number | null;
  movingAverageWindow: number;
  movingAverages: Array<number | null>;
  changePointIndices: number[];
  seasonalCycleDetected: boolean;
  seasonalPeriod?: number;
  assumptions: string[];
  status: 'OK' | 'INSUFFICIENT_DATA';
}

export interface AnomalyDetectionResult {
  column: string;
  method: 'z_score_and_iqr';
  zThreshold: number;
  anomalies: Array<{
    rowIndex: number;
    value: number;
    zScore: number | null;
    outsideIqrFence: boolean;
    exceedsCustomThreshold: boolean;
    classification: 'statistical_outlier' | 'threshold_alert' | 'potential_data_error';
    reason: string;
  }>;
  iqrFences: { lower: number | null; upper: number | null };
  status: 'OK' | 'INSUFFICIENT_DATA';
}

export type ForecastMethod = 'moving_average' | 'exponential_smoothing' | 'linear_trend' | 'seasonal_naive';

export interface ForecastResult {
  column: string;
  method: ForecastMethod;
  status: 'OK' | 'INSUFFICIENT_DATA';
  trainingWindowSize: number;
  horizon: number;
  historicalValues: number[];
  predictions: Array<{
    step: number;
    pointForecast: number;
    lower95?: number;
    upper95?: number;
  }>;
  errors: {
    mae: number | null;
    rmse: number | null;
    mapePct: number | null;
  };
  assumptions: string[];
  limitations: string[];
  guaranteeDisclaimer: 'Forecasts are deterministic projections from historical inputs and are NEVER guaranteed outcomes.';
}

export interface ComparisonMetricDelta {
  metric: string;
  leftValue: number | string | null;
  rightValue: number | string | null;
  absoluteDiff: number | null;
  relativeChangePct: number | null;
  missingFlag: boolean;
  conflictFlag: boolean;
  note: string;
}

export interface ComparisonResult {
  comparisonId: string;
  leftLabel: string;
  rightLabel: string;
  deltas: ComparisonMetricDelta[];
  limitations: string[];
}

export interface DecisionCriterion {
  criterionId: string;
  name: string;
  weight: number; // positive weight
  direction: 'maximize' | 'minimize';
  minConstraint?: number;
  maxConstraint?: number;
}

export interface DecisionAlternativeInput {
  alternativeId: string;
  name: string;
  metrics: Record<string, number | null>;
  evidenceNote?: string;
  riskIndicator?: 'low' | 'medium' | 'high';
}

export interface RankedDecisionOption {
  alternativeId: string;
  name: string;
  weightedScore: number;
  passedConstraints: boolean;
  failedConstraints: string[];
  breakdown: Array<{
    criterionId: string;
    rawValue: number | null;
    normalizedScore: number;
    weight: number;
    contribution: number;
  }>;
  riskIndicator: 'low' | 'medium' | 'high';
  evidenceNote?: string;
}

export interface DecisionAnalysisResult {
  decisionId: string;
  ranked: RankedDecisionOption[];
  sensitivity: Array<{
    criterionId: string;
    perturbedWeightPct: number;
    topWinnerChanged: boolean;
    resultingTopId: string | null;
  }>;
  assumptions: string[];
  limitations: string[];
  humanAuthorityNotice: 'Advisory analysis only: user retains final authority for financial, medical, legal, and operational decisions.';
}

export type ChartKind = 'bar' | 'line' | 'scatter' | 'histogram' | 'pie' | 'heatmap';

export interface VisualizationSeriesPoint {
  x: string | number;
  y: number;
  label?: string;
}

export interface VisualizationSpec {
  chartId: string;
  kind: ChartKind;
  title: string;
  xAxisLabel: string;
  yAxisLabel: string;
  unit?: string;
  points: VisualizationSeriesPoint[];
  accessibleTable: Array<{ label: string; value: string }>;
}

export interface AnalyticsReport {
  reportId: string;
  datasetId: string;
  title: string;
  createdAt: number;
  measuredDataSummary: string;
  derivedStatisticsSummary: string;
  analyticalInterpretations: string[];
  provenanceRefs: string[];
  researchEvidenceRefs: ResearchEvidenceRecord[];
  knowledgeCitations: EvidenceCitation[];
  limitations: string[];
  serializedMarkdown: string;
  serializedJson: string;
}

export interface AnalyticsSessionResult {
  sessionId: string;
  dataset: DatasetRecord;
  statsByColumn: DescriptiveStats[];
  correlations: CorrelationPairResult[];
  regressions: LinearRegressionResult[];
  trends: TrendAnalysisResult[];
  anomalies: AnomalyDetectionResult[];
  forecasts: ForecastResult[];
  visualizations: VisualizationSpec[];
  report: AnalyticsReport;
  agentAssignments: Array<{ agentId: string; role: string }>;
  haltedByEmergencyStop: boolean;
  createdAt: number;
}

export function roundNum(val: number, decimals = 4): number {
  if (!Number.isFinite(val)) return 0;
  const factor = 10 ** decimals;
  return Math.round((val + Number.EPSILON) * factor) / factor;
}
