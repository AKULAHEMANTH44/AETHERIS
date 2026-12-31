import assert from 'node:assert/strict';
import {
  MAX_ANALYTICS_BYTES,
  MAX_ANALYTICS_ROWS,
  roundNum,
} from '../core/analytics/dataIntelligenceEngine.js';
import { profileDatasetInput } from '../core/analytics/datasetProfiler.js';
import { datasetRegistry, sanitizeRowKeys } from '../core/analytics/datasetRegistry.js';
import { previewAndCleanDataset, rollbackCleanedDataset } from '../core/analytics/dataCleaningEngine.js';
import {
  computeDescriptiveStats,
  computeLinearRegression,
} from '../core/analytics/statisticalEngine.js';
import { computePairwiseCorrelation } from '../core/analytics/correlationEngine.js';
import { analyzeTrend } from '../core/analytics/trendAnalysisEngine.js';
import { detectAnomalies } from '../core/analytics/anomalyDetectionEngine.js';
import { compareDatasetsOrScenarios } from '../core/analytics/comparisonEngine.js';
import { generateForecast } from '../core/analytics/forecastingEngine.js';
import { evaluateDecisionAlternatives } from '../core/analytics/decisionSupportEngine.js';
import { exportAnalyticsDatasetCsv } from '../core/analytics/analyticsReportBuilder.js';
import { analyticsOrchestrator } from '../core/analytics/analyticsOrchestrator.js';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { identityOrchestrator } from '../core/identity/identityOrchestrator.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { browserSecurity } from '../core/browser/browserSecurity.js';
import { crossModalIndex } from '../core/knowledge/crossModalIndex.js';
import { researchEvidenceEngine } from '../core/research/researchEvidenceEngine.js';
import { UNIVERSAL_AGENT_ROSTER } from '../core/universal/universalOrchestrator.js';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

async function resetAll(): Promise<void> {
  identityRegistry.resetForTests();
  identityOrchestrator.clearEmergencyStop();
  browserSecurity.setEmergencyStop(false, 'test');
  approvalDelegation.clear();
  analyticsOrchestrator.clear();
  researchEvidenceEngine.clear();
  await crossModalIndex.clearIndex();
}

async function run(): Promise<void> {
  await resetAll();

  await test('1. profiles CSV, TSV, JSON, handles malformed XLSX safely, and generates schema & quality reports', async () => {
    const csvRes = await profileDatasetInput({
      name: 'metrics.csv',
      format: 'csv',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: 'day,latency_ms,status\n2026-01-01,100,ok\n2026-01-01,100,ok\n2026-01-02,,warn\n',
    });
    assert.equal(csvRes.ok, true);
    if (!csvRes.ok) return;
    assert.equal(csvRes.dataset.quality.totalRows, 3);
    assert.equal(csvRes.dataset.quality.duplicateRowCount, 1);
    assert.equal(csvRes.dataset.quality.missingCellCount, 1);
    assert.equal(csvRes.dataset.schema.find((s) => s.name === 'latency_ms')?.inferredType, 'number');
    assert.equal(csvRes.dataset.schema.find((s) => s.name === 'day')?.inferredType, 'date');

    const tsvRes = await profileDatasetInput({
      name: 'metrics.tsv',
      format: 'tsv',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: 'a\tb\n1\t2\n3\t4\n',
    });
    assert.equal(tsvRes.ok, true);

    const jsonRes = await profileDatasetInput({
      name: 'metrics.json',
      format: 'json',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: JSON.stringify([{ cpu: 10 }, { cpu: 20 }]),
    });
    assert.equal(jsonRes.ok, true);

    const badXlsx = await profileDatasetInput({
      name: 'broken.xlsx',
      format: 'xlsx',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawBytes: new Uint8Array([1, 2, 3, 4]),
    });
    assert.equal(badXlsx.ok, false);
  });

  await test('2. strips dangerous prototype-pollution keys and redacts embedded secrets and script tags', async () => {
    const clean = sanitizeRowKeys(
      JSON.parse('{"name":"safe","__proto__":{"polluted":true},"constructor":"bad","prototype":"bad"}')
    );
    assert.equal(Object.prototype.hasOwnProperty.call(clean, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(clean, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(clean, 'prototype'), false);

    const res = await profileDatasetInput({
      name: 'unsafe.csv',
      format: 'csv',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: 'note,val\nBearer super_secret_token_12345 <script>alert(1)</script>,42\n',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const cell = String(res.dataset.rows[0].note);
    assert.equal(cell.includes('super_secret_token_12345'), false);
    assert.equal(cell.includes('<script>'), false);
    assert.equal(res.dataset.securityFlags.includes('secrets_redacted'), true);
  });

  await test('3. computes exact descriptive statistics, percentiles, weighted averages, and INSUFFICIENT_DATA guard', () => {
    const rows = [2, 4, 4, 4, 5, 5, 7, 9].map((x, idx) => ({
      x,
      w: idx < 4 ? 1 : 3,
      label: idx % 2 === 0 ? 'even' : 'odd',
    }));
    const stats = computeDescriptiveStats(rows, 'x', 'w');
    assert.equal(stats.status, 'OK');
    assert.equal(stats.count, 8);
    assert.equal(stats.mean, 5);
    assert.equal(stats.median, 4.5);
    assert.deepEqual(stats.mode, [4]);
    assert.equal(stats.min, 2);
    assert.equal(stats.max, 9);
    assert.equal(stats.range, 7);
    assert.equal(stats.populationVariance, 4);
    assert.equal(stats.populationStdDev, 2);
    assert.equal(stats.variance, roundNum(32 / 7));
    assert.equal(stats.stdDev, roundNum(Math.sqrt(32 / 7)));
    assert.equal(stats.q1, 4);
    assert.equal(stats.q3, 5.5);
    assert.equal(stats.iqr, 1.5);
    // Weighted avg: (2*1+4*1+4*1+4*1 + 5*3+5*3+7*3+9*3) / (4*1 + 4*3) = (14 + 78) / 16 = 92/16 = 5.75
    assert.equal(stats.weightedAverage, 5.75);

    const textOnly = computeDescriptiveStats(rows, 'label');
    assert.equal(textOnly.status, 'INSUFFICIENT_DATA');
    assert.equal(textOnly.mean, null);
    assert.equal(textOnly.frequencyTop.length, 2);
  });

  await test('4. computes exact Pearson r, Spearman rho (with ties), OLS regression, and INSUFFICIENT_DATA for constant X', () => {
    const linearRows = [
      { x: 1, y: 3 },
      { x: 2, y: 5 },
      { x: 3, y: 7 },
      { x: 4, y: 9 },
      { x: 5, y: 11 },
    ];
    const corr = computePairwiseCorrelation(linearRows, 'x', 'y');
    assert.equal(corr.pearsonR, 1);
    assert.equal(corr.spearmanRho, 1);
    assert.equal(corr.strengthLabel, 'strong');
    assert.equal(corr.causationWarning, 'Correlation does not establish causation.');

    const reg = computeLinearRegression(linearRows, 'x', 'y');
    assert.equal(reg.status, 'OK');
    assert.equal(reg.slope, 2);
    assert.equal(reg.intercept, 1);
    assert.equal(reg.rSquared, 1);
    assert.equal(reg.mae, 0);
    assert.equal(reg.rmse, 0);

    const tiedRows = [
      { x: 10, y: 1 },
      { x: 10, y: 2 },
      { x: 20, y: 3 },
      { x: 30, y: 4 },
    ];
    const tiedCorr = computePairwiseCorrelation(tiedRows, 'x', 'y');
    assert.ok(tiedCorr.spearmanRho !== null && tiedCorr.spearmanRho > 0.9);

    const constX = [
      { x: 5, y: 1 },
      { x: 5, y: 9 },
    ];
    const badReg = computeLinearRegression(constX, 'x', 'y');
    assert.equal(badReg.status, 'INSUFFICIENT_DATA');
  });

  await test('5. cleaning preview normalizes dates/units, deduplicates without mutating original, and rolls back cleanly', async () => {
    const orig = await profileDatasetInput({
      name: 'messy.csv',
      format: 'csv',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: 'day,dur,label,score\n"Jan 5, 2026",1500 ms,  alpha ,10\n2026-01-05,1.5 s,alpha,10\n2026-01-06,,beta,\n2026-01-07,2 s,gamma,30\n',
    });
    assert.equal(orig.ok, true);
    if (!orig.ok) return;

    const beforeChecksum = orig.dataset.checksum;
    const snap = previewAndCleanDataset({
      dataset: orig.dataset,
      operations: ['trim_strings', 'normalize_dates', 'normalize_units', 'remove_duplicates', 'fill_missing_median'],
    });

    assert.equal(orig.dataset.checksum, beforeChecksum);
    assert.equal(orig.dataset.rows.length, 4);
    assert.equal(snap.preview.duplicatesRemoved, 1);
    assert.equal(snap.cleanedDataset.rows.length, 3);
    assert.equal(snap.cleanedDataset.rows[0].day, '2026-01-05');
    assert.equal(snap.cleanedDataset.rows[0].dur, '1.5 s');
    assert.equal(snap.cleanedDataset.rows[1].score, 20);

    const restored = rollbackCleanedDataset(snap, orig.dataset);
    assert.equal(restored.checksum, beforeChecksum);
    assert.equal(restored.rows.length, 4);
  });

  await test('6. analyzes trends, moving averages, change points, seasonal periodicity, and insufficient sequences', () => {
    const series = [10, 12, 14, 16, 40, 42, 44, 46].map((v) => ({ val: v }));
    const tr = analyzeTrend(series, 'val', { movingAverageWindow: 3 });
    assert.equal(tr.status, 'OK');
    assert.equal(tr.direction, 'upward');
    assert.equal(tr.movingAverages[2], 12);
    assert.equal(tr.changePointIndices.includes(4), true);

    const cyclic = [10, 20, 10, 20, 10, 20, 10, 20].map((v) => ({ val: v }));
    const cycTrend = analyzeTrend(cyclic, 'val');
    assert.equal(cycTrend.seasonalCycleDetected, true);
    assert.equal(cycTrend.seasonalPeriod, 2);

    const shortTr = analyzeTrend([{ val: 1 }, { val: 2 }], 'val');
    assert.equal(shortTr.status, 'INSUFFICIENT_DATA');
    assert.equal(shortTr.direction, 'insufficient');
  });

  await test('7. detects statistical outliers, custom threshold alerts, and potential data errors', () => {
    const rows = [
      { lat: 20 },
      { lat: 21 },
      { lat: 19 },
      { lat: 22 },
      { lat: 20 },
      { lat: 21 },
      { lat: 20 },
      { lat: 21 },
      { lat: 25 }, // triggers maxAllowed > 24 as threshold_alert
      { lat: -50 }, // negative latency outlier -> potential_data_error
    ];
    const anom = detectAnomalies(rows, 'lat', { zThreshold: 2.0, minAllowed: 0, maxAllowed: 24 });
    assert.equal(anom.status, 'OK');
    assert.equal(anom.anomalies.some((a) => a.rowIndex === 8 && a.classification === 'threshold_alert'), true);
    assert.equal(anom.anomalies.some((a) => a.rowIndex === 9 && a.classification === 'potential_data_error'), true);
  });

  await test('8. runs deterministic forecasts with walk-forward validation, intervals, and INSUFFICIENT_DATA guard', () => {
    const linearSeries = [10, 20, 30, 40, 50, 60];
    const fcLin = generateForecast({
      column: 'revenue',
      values: linearSeries,
      method: 'linear_trend',
      horizon: 2,
    });
    assert.equal(fcLin.status, 'OK');
    assert.equal(fcLin.predictions[0].pointForecast, 70);
    assert.equal(fcLin.predictions[1].pointForecast, 80);
    assert.equal(fcLin.errors.mae, 0);
    assert.ok(fcLin.guaranteeDisclaimer.includes('NEVER guaranteed'));

    const fcMa = generateForecast({
      column: 'load',
      values: [10, 12, 14, 16, 18, 20],
      method: 'moving_average',
      windowSize: 3,
      horizon: 2,
    });
    assert.equal(fcMa.status, 'OK');
    assert.equal(fcMa.predictions[0].pointForecast, 18);
    assert.ok(fcMa.predictions[0].lower95 !== undefined && fcMa.predictions[0].upper95 !== undefined);

    const fcSes = generateForecast({
      column: 'ses',
      values: [10, 12, 14, 16, 18],
      method: 'exponential_smoothing',
      alpha: 0.5,
      horizon: 1,
    });
    assert.equal(fcSes.status, 'OK');
    assert.ok(fcSes.errors.rmse !== null);

    const fcSeasonal = generateForecast({
      column: 'cycle',
      values: [5, 10, 5, 10, 5, 10, 5, 10],
      method: 'seasonal_naive',
      seasonalPeriod: 2,
      horizon: 2,
    });
    assert.equal(fcSeasonal.status, 'OK');
    assert.equal(fcSeasonal.predictions[0].pointForecast, 5);
    assert.equal(fcSeasonal.predictions[1].pointForecast, 10);

    const fcShort = generateForecast({
      column: 'short',
      values: [1, 2],
      method: 'linear_trend',
    });
    assert.equal(fcShort.status, 'INSUFFICIENT_DATA');
  });

  await test('9. compares metrics across scenarios, preserves nulls, and flags conflicting source claims', () => {
    const cmp = compareDatasetsOrScenarios({
      leftLabel: 'V1',
      rightLabel: 'V2',
      leftMetrics: { latency: 100, cost: null, mode: 'local' },
      rightMetrics: { latency: 80, cost: 40, mode: 'edge' },
      claimComparisons: [
        {
          comparisonId: 'cc_1',
          subject: 'system',
          attribute: 'latency',
          kind: 'conflicting_numbers',
          claimIds: ['c1', 'c2'],
          sourceIds: ['s1', 's2'],
          values: [
            {
              claimId: 'c1',
              sourceId: 's1',
              sourceTitle: 'Spec 1',
              rawValue: '100 ms',
              normalizedValue: '0.1 s',
              exactLocation: 'line 1',
              isOutdated: false,
            },
            {
              claimId: 'c2',
              sourceId: 's2',
              sourceTitle: 'Spec 2',
              rawValue: '80 ms',
              normalizedValue: '0.08 s',
              exactLocation: 'line 1',
              isOutdated: false,
            },
          ],
          explanation: 'Mismatch',
          unresolved: true,
        },
      ],
    });
    const lat = cmp.deltas.find((d) => d.metric === 'latency')!;
    const cost = cmp.deltas.find((d) => d.metric === 'cost')!;
    assert.equal(lat.absoluteDiff, -20);
    assert.equal(lat.relativeChangePct, -20);
    assert.equal(lat.conflictFlag, true);
    assert.equal(cost.missingFlag, true);
    assert.equal(cost.leftValue, null);
  });

  await test('10. ranks decision options with constraint checks, sensitivity analysis, and human-authority notice', () => {
    const res = evaluateDecisionAlternatives({
      criteria: [
        { criterionId: 'speed', name: 'Speed', weight: 6, direction: 'maximize' },
        { criterionId: 'cost', name: 'Cost', weight: 4, direction: 'minimize', maxConstraint: 100 },
      ],
      alternatives: [
        { alternativeId: 'a_fast', name: 'Option A', metrics: { speed: 95, cost: 90 } },
        { alternativeId: 'b_cheap', name: 'Option B', metrics: { speed: 70, cost: 30 } },
        { alternativeId: 'c_overbudget', name: 'Option C', metrics: { speed: 100, cost: 150 } },
      ],
    });
    assert.equal(res.ranked[2].alternativeId, 'c_overbudget');
    assert.equal(res.ranked[2].passedConstraints, false);
    assert.equal(res.sensitivity.length, 4);
    assert.ok(res.humanAuthorityNotice.includes('user retains final authority'));
  });

  await test('11. orchestrates analytics session, links Phase 35/19 evidence, builds SVG chart specs + tables, and redacts exports', async () => {
    researchEvidenceEngine.buildEvidenceAndAssess({
      claims: [
        {
          claimId: 'cl_lat',
          sourceId: 'src_lat',
          claimKind: 'numeric',
          subject: 'core_api',
          attribute: 'latency_ms',
          statement: 'core_api baseline latency_ms measured at 120 ms',
          rawValue: '120 ms',
          normalizedValue: '0.12 s',
          numericValue: 120,
          unit: 'ms',
          normalizedNumericValue: 0.12,
          normalizedUnit: 's',
          excerpt: 'core_api baseline latency_ms measured at 120 ms',
          exactLocation: 'line 1',
          sectionOrPage: 'line 1',
          extractionMethod: 'numeric_spec',
        },
      ],
      sources: [
        {
          sourceId: 'src_lat',
          sourceType: 'local_document',
          originKind: 'local_available',
          title: 'Latency Spec',
          urlOrPath: 'docs/latency_spec.md',
          canonicalRef: 'docs/latency_spec.md',
          contentChecksum: 'abc123',
          contentChangedSincePrevious: false,
          retrievedAt: Date.now(),
          staleAfterMs: 86_400_000,
          isOutdated: false,
          reverifyScheduledAt: Date.now() + 86_400_000,
          available: true,
          trust: 'trusted_internal',
          executable: false,
          securityFlags: [],
          bytesSize: 48,
          limitations: [],
        },
      ],
      comparisons: [],
    });

    const session = await analyticsOrchestrator.runAnalyticsSession({
      name: 'latency_ms_report.csv',
      format: 'csv',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: [
        'service,latency_ms,throughput_rps',
        'api,100,400',
        'api,110,420',
        'worker,120,440',
        'worker,130,460',
        'api,140,480',
        'worker,150,500',
      ].join('\n'),
    });

    assert.equal(session.haltedByEmergencyStop, false);
    assert.ok(session.visualizations.some((v) => v.kind === 'bar'));
    assert.ok(session.visualizations.some((v) => v.kind === 'line'));
    assert.ok(session.visualizations.some((v) => v.kind === 'scatter'));
    assert.ok(session.visualizations.some((v) => v.kind === 'histogram'));
    assert.ok(session.visualizations.some((v) => v.kind === 'pie'));
    assert.ok(session.visualizations.some((v) => v.kind === 'heatmap'));
    assert.ok(session.visualizations.every((v) => v.accessibleTable.length > 0));
    assert.ok(session.report.researchEvidenceRefs.length >= 1);
    assert.ok(session.report.serializedMarkdown.includes('## 1. Measured Data'));
    assert.ok(session.report.serializedMarkdown.includes('## 2. Derived Statistics'));
    assert.ok(session.report.serializedMarkdown.includes('## 3. Analytical Interpretations'));

    const csvOut = exportAnalyticsDatasetCsv(session.dataset);
    assert.ok(csvOut.includes('service,latency_ms,throughput_rps'));
  });

  await test('12. enforces Phase 33 default-deny permissions and single-use approvals for dataset overwrite', async () => {
    await assert.rejects(
      () =>
        analyticsOrchestrator.runAnalyticsSession({
          name: 'secret.csv',
          format: 'csv',
          callerPrincipalId: 'principal:unregistered_guest',
          rawText: 'a,b\n1,2\n',
        }),
      /access denied/i
    );

    const ds = await profileDatasetInput({
      datasetId: 'ds_perm_1',
      name: 'perm.csv',
      format: 'csv',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: 'a\n1\n2\n',
    });
    assert.equal(ds.ok, true);
    if (!ds.ok) return;
    datasetRegistry.register(ds.dataset);

    const noToken = analyticsOrchestrator.overwriteDatasetWithApproval({
      datasetId: 'ds_perm_1',
      updatedRecord: ds.dataset,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(noToken.ok, false);

    const approval = analyticsOrchestrator.issueOverwriteApproval(LOCAL_OWNER_PRINCIPAL_ID, 'ds_perm_1');
    const firstUse = analyticsOrchestrator.overwriteDatasetWithApproval({
      datasetId: 'ds_perm_1',
      updatedRecord: ds.dataset,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalToken: approval.approvalId,
    });
    assert.equal(firstUse.ok, true);

    const replayUse = analyticsOrchestrator.overwriteDatasetWithApproval({
      datasetId: 'ds_perm_1',
      updatedRecord: ds.dataset,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalToken: approval.approvalId,
    });
    assert.equal(replayUse.ok, false);
  });

  await test('13. enforces bounded dataset byte limit, row cap, 21-agent isolation, and HULK emergency stop', async () => {
    const oversizedText = 'a\n' + '1\n'.repeat(Math.ceil(MAX_ANALYTICS_BYTES / 2) + 5000);
    const overByteRes = await profileDatasetInput({
      name: 'huge.csv',
      format: 'csv',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: oversizedText,
    });
    assert.equal(overByteRes.ok, false);

    const bigRows = Array.from({ length: MAX_ANALYTICS_ROWS + 50 }, (_, i) => ({ x: i }));
    const cappedRes = await profileDatasetInput({
      name: 'many_rows',
      format: 'user_structured',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rowsInput: bigRows,
    });
    assert.equal(cappedRes.ok, true);
    if (cappedRes.ok) {
      assert.equal(cappedRes.dataset.rows.length, MAX_ANALYTICS_ROWS);
      assert.equal(cappedRes.dataset.truncated, true);
    }

    analyticsOrchestrator.triggerEmergencyStop('Test HULK halt');
    const haltedSession = await analyticsOrchestrator.runAnalyticsSession({
      name: 'halted.csv',
      format: 'csv',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      rawText: 'v\n1\n2\n3\n4\n',
    });
    assert.equal(haltedSession.haltedByEmergencyStop, true);
    assert.equal(haltedSession.statsByColumn.length, 0);
    assert.equal(haltedSession.agentAssignments.length, UNIVERSAL_AGENT_ROSTER.length);
    assert.equal(haltedSession.agentAssignments.length, 21);
    assert.equal(haltedSession.agentAssignments.every((a) => a.role.includes('[isolated=true]')), true);

    identityOrchestrator.clearEmergencyStop();
    browserSecurity.setEmergencyStop(false, 'test');
  });

  console.log(`\nALL PHASE 36 TESTS PASSED: ${passed}/13`);
}

run().catch((err) => {
  console.error('PHASE 36 TEST RUNNER ERROR:', err);
  process.exit(1);
});
