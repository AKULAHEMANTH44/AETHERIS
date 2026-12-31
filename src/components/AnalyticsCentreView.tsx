import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  GitCompare,
  History,
  Layers,
  LineChart,
  Play,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { analyticsOrchestrator } from '../core/analytics/analyticsOrchestrator';
import { exportAnalyticsDatasetCsv } from '../core/analytics/analyticsReportBuilder';
import type {
  AnalyticsSessionResult,
  CleanedDatasetSnapshot,
  CleaningOperationKind,
  ComparisonResult,
  DatasetSourceFormat,
  DecisionAlternativeInput,
  DecisionAnalysisResult,
  DecisionCriterion,
  ForecastMethod,
  VisualizationSpec,
} from '../core/analytics/dataIntelligenceEngine';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { browserSecurity } from '../core/browser/browserSecurity';

type AnalyticsSubTab =
  | 'workspace'
  | 'schema'
  | 'stats'
  | 'trends'
  | 'decision'
  | 'charts'
  | 'evidence'
  | 'report'
  | 'history';

const SAMPLE_PRESETS: Array<{ label: string; name: string; format: DatasetSourceFormat; rawText: string }> = [
  {
    label: 'Runtime Telemetry Series (CSV)',
    name: 'runtime_telemetry.csv',
    format: 'csv',
    rawText: [
      'period,service,latency_ms,throughput_rps,error_pct',
      '2026-01-01,core_api,120,410,0.4',
      '2026-01-02,core_api,125,430,0.3',
      '2026-01-03,core_api,132,455,0.5',
      '2026-01-04,core_api,138,470,0.4',
      '2026-01-05,core_api,144,495,0.6',
      '2026-01-06,core_api,150,510,0.5',
      '2026-01-07,core_api,310,520,2.9',
      '2026-01-08,core_api,158,540,0.4',
    ].join('\n'),
  },
  {
    label: 'Cost & Reliability Benchmarks (JSON)',
    name: 'benchmark_matrix.json',
    format: 'json',
    rawText: JSON.stringify(
      [
        { tier: 'local_worker', cpu_pct: 22, mem_mb: 140, latency_ms: 18 },
        { tier: 'edge_node', cpu_pct: 41, mem_mb: 260, latency_ms: 29 },
        { tier: 'batch_runner', cpu_pct: 65, mem_mb: 480, latency_ms: 46 },
        { tier: 'local_worker', cpu_pct: 24, mem_mb: 145, latency_ms: 19 },
        { tier: 'edge_node', cpu_pct: 43, mem_mb: 270, latency_ms: 31 },
        { tier: 'batch_runner', cpu_pct: 68, mem_mb: 505, latency_ms: 49 },
      ],
      null,
      2
    ),
  },
  {
    label: 'Messy Quality Audit (CSV w/ Dupes & Nulls)',
    name: 'quality_audit.csv',
    format: 'csv',
    rawText: [
      'recorded_at,node,score,cost_usd',
      '2026-01-05,alpha,82,120',
      '2026-01-06,beta,,145',
      '2026-01-06,beta,,145',
      '2026-01-07,gamma,91,160',
      '2026-01-08,alpha,88,155',
      '2026-01-09,delta,14,190',
    ].join('\n'),
  },
];

const DEFAULT_CRITERIA: DecisionCriterion[] = [
  { criterionId: 'latency', name: 'Latency (ms)', weight: 4, direction: 'minimize', maxConstraint: 80 },
  { criterionId: 'reliability', name: 'Reliability (%)', weight: 5, direction: 'maximize', minConstraint: 95 },
  { criterionId: 'cost', name: 'Monthly Cost ($)', weight: 3, direction: 'minimize', maxConstraint: 500 },
];

const DEFAULT_ALTERNATIVES: DecisionAlternativeInput[] = [
  {
    alternativeId: 'opt_local',
    name: 'Local Worker Engine',
    metrics: { latency: 22, reliability: 99.4, cost: 40 },
    riskIndicator: 'low',
    evidenceNote: 'Offline-first deterministic execution',
  },
  {
    alternativeId: 'opt_hybrid',
    name: 'Hybrid Edge Cluster',
    metrics: { latency: 48, reliability: 98.1, cost: 220 },
    riskIndicator: 'medium',
    evidenceNote: 'Higher capacity with moderate operational cost',
  },
  {
    alternativeId: 'opt_legacy',
    name: 'Legacy Polling Pipeline',
    metrics: { latency: 115, reliability: 91.5, cost: 310 },
    riskIndicator: 'high',
    evidenceNote: 'Fails both latency and reliability constraints',
  },
];

function badgeTone(label: string): string {
  if (label === 'GOOD' || label === 'OK' || label === 'strong' || label === 'low' || label === 'upward') {
    return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  }
  if (label === 'FAIR' || label === 'moderate' || label === 'medium' || label === 'flat') {
    return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-300';
  }
  if (label === 'WARNING' || label === 'threshold_alert' || label === 'downward' || label === 'weak') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
}

function SvgVisualizationCard({ spec }: { spec: VisualizationSpec }) {
  const width = 460;
  const height = 210;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const yValues = spec.points.map((p) => p.y);
  const rawMinY = spec.kind === 'heatmap' ? -1 : Math.min(0, ...yValues);
  const rawMaxY = spec.kind === 'heatmap' ? 1 : Math.max(1, ...yValues);
  const spanY = rawMaxY - rawMinY || 1;
  const scaleY = (v: number) => padT + innerH - ((v - rawMinY) / spanY) * innerH;

  return (
    <div className="border border-white/10 bg-[#060910] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h4 className="font-mono-tabular text-xs font-semibold text-slate-100">{spec.title}</h4>
          <p className="font-mono-tabular text-[10px] text-slate-400">
            X: {spec.xAxisLabel} · Y: {spec.yAxisLabel}
            {spec.unit ? ` (${spec.unit})` : ''}
          </p>
        </div>
        <span className="border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono-tabular text-[10px] uppercase text-cyan-300">
          {spec.kind}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-xl border border-white/6 bg-[#03050a]"
        role="img"
        aria-label={spec.title}
      >
        <line x1={padL} y1={padT} x2={padL} y2={height - padB} stroke="#334155" strokeWidth="1" />
        <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke="#334155" strokeWidth="1" />
        <text x={4} y={padT + 8} fill="#94a3b8" fontSize="9" fontFamily="monospace">
          {rawMaxY.toFixed(1)}
        </text>
        <text x={4} y={height - padB} fill="#94a3b8" fontSize="9" fontFamily="monospace">
          {rawMinY.toFixed(1)}
        </text>

        {(spec.kind === 'bar' || spec.kind === 'histogram') &&
          spec.points.map((pt, idx) => {
            const slotW = innerW / Math.max(1, spec.points.length);
            const barW = Math.max(8, slotW * 0.68);
            const x = padL + idx * slotW + (slotW - barW) / 2;
            const yTop = scaleY(pt.y);
            const yZero = scaleY(Math.max(0, rawMinY));
            const h = Math.max(2, Math.abs(yZero - yTop));
            return (
              <g key={`${spec.chartId}_${idx}`}>
                <rect
                  x={x}
                  y={Math.min(yTop, yZero)}
                  width={barW}
                  height={h}
                  fill={spec.kind === 'histogram' ? '#38bdf8' : '#22d3ee'}
                  fillOpacity={0.78}
                />
                <text
                  x={x + barW / 2}
                  y={height - padB + 12}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="8"
                  fontFamily="monospace"
                >
                  {String(pt.x).slice(0, 8)}
                </text>
              </g>
            );
          })}

        {spec.kind === 'line' && spec.points.length > 0 && (
          <>
            <polyline
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2"
              points={spec.points
                .map((pt, idx) => {
                  const x = padL + (spec.points.length === 1 ? innerW / 2 : (idx / (spec.points.length - 1)) * innerW);
                  return `${x},${scaleY(pt.y)}`;
                })
                .join(' ')}
            />
            {spec.points.map((pt, idx) => {
              const x = padL + (spec.points.length === 1 ? innerW / 2 : (idx / (spec.points.length - 1)) * innerW);
              return <circle key={idx} cx={x} cy={scaleY(pt.y)} r="3" fill="#67e8f9" />;
            })}
          </>
        )}

        {spec.kind === 'scatter' &&
          (() => {
            const xs = spec.points.map((p) => Number(p.x) || 0);
            const minX = Math.min(...xs);
            const maxX = Math.max(...xs);
            const spanX = maxX - minX || 1;
            return spec.points.map((pt, idx) => {
              const cx = padL + (((Number(pt.x) || 0) - minX) / spanX) * innerW;
              const cy = scaleY(pt.y);
              return <circle key={idx} cx={cx} cy={cy} r="3.5" fill="#34d399" fillOpacity={0.85} />;
            });
          })()}

        {spec.kind === 'pie' &&
          (() => {
            const total = spec.points.reduce((s, p) => s + Math.max(0, p.y), 0) || 1;
            const palette = ['#22d3ee', '#34d399', '#a78bfa', '#fbbf24', '#f87171', '#60a5fa'];
            let angle = 0;
            const cx = 110;
            const cy = height / 2;
            const r = 64;
            return (
              <>
                {spec.points.map((pt, idx) => {
                  const slice = (Math.max(0, pt.y) / total) * Math.PI * 2;
                  const x1 = cx + r * Math.cos(angle);
                  const y1 = cy + r * Math.sin(angle);
                  const next = angle + slice;
                  const x2 = cx + r * Math.cos(next);
                  const y2 = cy + r * Math.sin(next);
                  const large = slice > Math.PI ? 1 : 0;
                  const d =
                    slice >= Math.PI * 1.999
                      ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`
                      : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`;
                  angle = next;
                  return (
                    <g key={idx}>
                      <path d={d} fill={palette[idx % palette.length]} fillOpacity={0.85} stroke="#03050a" strokeWidth="1" />
                      <rect x={210} y={24 + idx * 24} width={10} height={10} fill={palette[idx % palette.length]} />
                      <text x={226} y={33 + idx * 24} fill="#cbd5e1" fontSize="10" fontFamily="monospace">
                        {String(pt.label ?? pt.x).slice(0, 26)}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          })()}

        {spec.kind === 'heatmap' &&
          spec.points.map((pt, idx) => {
            const cols = 4;
            const cellW = innerW / cols;
            const cellH = 38;
            const gx = padL + (idx % cols) * cellW;
            const gy = padT + Math.floor(idx / cols) * (cellH + 6);
            const intensity = Math.min(1, Math.abs(pt.y));
            const color = pt.y >= 0 ? `rgba(16, 185, 129, ${0.2 + intensity * 0.7})` : `rgba(244, 63, 94, ${0.2 + intensity * 0.7})`;
            return (
              <g key={idx}>
                <rect x={gx + 2} y={gy} width={cellW - 4} height={cellH} fill={color} stroke="#1e293b" />
                <text x={gx + cellW / 2} y={gy + 16} textAnchor="middle" fill="#f8fafc" fontSize="9" fontFamily="monospace">
                  {String(pt.x).slice(0, 14)}
                </text>
                <text x={gx + cellW / 2} y={gy + 29} textAnchor="middle" fill="#cbd5e1" fontSize="9" fontFamily="monospace">
                  r={pt.y}
                </text>
              </g>
            );
          })}
      </svg>

      <details className="mt-2 border border-white/8 bg-[#04070d] p-2">
        <summary className="cursor-pointer font-mono-tabular text-[10px] text-slate-400">
          Accessible Data Table ({spec.accessibleTable.length} rows)
        </summary>
        <table className="mt-2 w-full border-collapse font-mono-tabular text-[10px] text-slate-300">
          <thead>
            <tr className="border-b border-white/10 text-left text-slate-400">
              <th className="py-1 pr-2">{spec.xAxisLabel}</th>
              <th className="py-1">{spec.yAxisLabel}</th>
            </tr>
          </thead>
          <tbody>
            {spec.accessibleTable.map((row, i) => (
              <tr key={i} className="border-b border-white/5">
                <td className="py-1 pr-2">{row.label}</td>
                <td className="py-1">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function AnalyticsCentreView() {
  const [subTab, setSubTab] = useState<AnalyticsSubTab>('workspace');
  const [datasetName, setDatasetName] = useState(SAMPLE_PRESETS[0].name);
  const [format, setFormat] = useState<DatasetSourceFormat>(SAMPLE_PRESETS[0].format);
  const [rawText, setRawText] = useState(SAMPLE_PRESETS[0].rawText);
  const [forecastMethod, setForecastMethod] = useState<ForecastMethod>('linear_trend');
  const [forecastHorizon, setForecastHorizon] = useState(3);
  const [zThreshold, setZThreshold] = useState(2.2);

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [cleaningOps, setCleaningOps] = useState<CleaningOperationKind[]>([
    'remove_duplicates',
    'trim_strings',
    'normalize_dates',
  ]);
  const [cleaningSnapshot, setCleaningSnapshot] = useState<CleanedDatasetSnapshot | null>(null);

  const [compareLeftInput, setCompareLeftInput] = useState('{"latency_ms": 120, "throughput_rps": 410, "error_pct": 0.4}');
  const [compareRightInput, setCompareRightInput] = useState('{"latency_ms": 96, "throughput_rps": 540, "error_pct": null}');
  const [comparisonResult, setComparisonResult] = useState<ComparisonResult | null>(null);

  const [criteria, setCriteria] = useState<DecisionCriterion[]>(DEFAULT_CRITERIA);
  const [alternatives] = useState<DecisionAlternativeInput[]>(DEFAULT_ALTERNATIVES);
  const [decisionResult, setDecisionResult] = useState<DecisionAnalysisResult | null>(() =>
    analyticsOrchestrator.evaluateDecision({
      criteria: DEFAULT_CRITERIA,
      alternatives: DEFAULT_ALTERNATIVES,
    })
  );

  const [running, setRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsub = analyticsOrchestrator.subscribe(refresh);
    refresh();
    return () => unsub();
  }, [refresh]);

  const history = analyticsOrchestrator.getHistory();
  const activeSession: AnalyticsSessionResult | null = useMemo(
    () => history.find((s) => s.sessionId === selectedSessionId) ?? history[0] ?? null,
    [history, selectedSessionId]
  );

  const emergencyStopped = analyticsOrchestrator.isEmergencyStopped();

  const handleRunAnalysis = async () => {
    setRunning(true);
    setStatusMsg(null);
    setCleaningSnapshot(null);
    try {
      const res = await analyticsOrchestrator.runAnalyticsSession({
        name: datasetName,
        format,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        rawText,
        forecastMethod,
        forecastHorizon,
        zThreshold,
      });
      setSelectedSessionId(res.sessionId);
      setStatusMsg(
        res.haltedByEmergencyStop
          ? 'Halted by HULK Emergency Stop.'
          : `Analyzed "${res.dataset.name}" (${res.dataset.quality.totalRows} rows x ${res.dataset.quality.totalColumns} cols).`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop();
    const fmt: DatasetSourceFormat =
      ext === 'tsv' ? 'tsv' : ext === 'json' ? 'json' : ext === 'xlsx' ? 'xlsx' : 'csv';
    setDatasetName(file.name);
    setFormat(fmt);
    if (fmt === 'xlsx') {
      const buf = new Uint8Array(await file.arrayBuffer());
      setRunning(true);
      try {
        const res = await analyticsOrchestrator.runAnalyticsSession({
          name: file.name,
          format: 'xlsx',
          callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
          bytes: buf,
          forecastMethod,
          forecastHorizon,
          zThreshold,
        });
        setSelectedSessionId(res.sessionId);
        setStatusMsg(`Imported XLSX "${file.name}" (${res.dataset.quality.totalRows} rows).`);
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setRunning(false);
      }
    } else {
      const txt = await file.text();
      setRawText(txt);
      setStatusMsg(`Loaded "${file.name}" into workspace. Click Run Analysis to execute.`);
    }
  };

  const handlePreviewCleaning = () => {
    if (!activeSession) return;
    const snap = analyticsOrchestrator.previewCleaning({
      dataset: activeSession.dataset,
      operations: cleaningOps,
    });
    setCleaningSnapshot(snap);
    setStatusMsg(
      `Cleaning preview ready: ${snap.preview.cellsModifiedCount} cell(s) modified, ${snap.preview.duplicatesRemoved} duplicate(s) removed. Original untouched.`
    );
  };

  const handleApproveAndOverwrite = () => {
    if (!activeSession || !cleaningSnapshot) return;
    const approval = analyticsOrchestrator.issueOverwriteApproval(
      LOCAL_OWNER_PRINCIPAL_ID,
      activeSession.dataset.datasetId
    );
    const res = analyticsOrchestrator.overwriteDatasetWithApproval({
      datasetId: activeSession.dataset.datasetId,
      updatedRecord: cleaningSnapshot.cleanedDataset,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalToken: approval.approvalId,
    });
    setStatusMsg(
      res.ok
        ? `Overwrote dataset "${activeSession.dataset.datasetId}" using single-use approval ${approval.approvalId}.`
        : res.error
    );
  };

  const handleRollback = () => {
    if (!cleaningSnapshot || !activeSession) return;
    analyticsOrchestrator.rollbackCleaning(cleaningSnapshot, activeSession.dataset);
    setCleaningSnapshot(null);
    setStatusMsg('Rolled back cleaning preview; original dataset intact.');
  };

  const handleDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runComparisonCheck = () => {
    try {
      const left = JSON.parse(compareLeftInput) as Record<string, number | string | null>;
      const right = JSON.parse(compareRightInput) as Record<string, number | string | null>;
      setComparisonResult(
        analyticsOrchestrator.compare({
          leftLabel: 'Baseline Scenario',
          rightLabel: 'Candidate Scenario',
          leftMetrics: left,
          rightMetrics: right,
        })
      );
    } catch (err) {
      setStatusMsg(`Comparison JSON error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-[#03050a] p-3 sm:p-4 text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#060910] p-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-sm font-bold tracking-[0.18em] text-slate-100">
              UNIVERSAL DATA INTELLIGENCE &amp; ANALYTICS CENTRE
            </h2>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-400">
            Deterministic statistical analysis, schema profiling, anomaly detection, walk-forward forecasting &amp; advisory decision support · Zero LLMs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`border px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.14em] ${
              emergencyStopped
                ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {emergencyStopped ? 'HULK EMERGENCY STOP ACTIVE' : 'DETERMINISTIC ENGINE READY'}
          </span>

          <button
            type="button"
            onClick={() => {
              if (emergencyStopped) {
                identityOrchestrator.clearEmergencyStop();
                browserSecurity.setEmergencyStop(false, 'owner');
              } else {
                analyticsOrchestrator.triggerEmergencyStop('Owner activated HULK stop in Analytics Centre');
              }
              refresh();
            }}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
              emergencyStopped
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{emergencyStopped ? 'CLEAR HULK STOP' : 'HULK EMERGENCY STOP'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between border border-cyan-500/35 bg-cyan-950/35 px-3 py-2 font-mono-tabular text-xs text-cyan-200">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-[10px] text-cyan-400 hover:underline">
            DISMISS
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-white/10 pb-2">
        {(
          [
            { id: 'workspace', label: 'DATASET & IMPORT', icon: Database },
            { id: 'schema', label: 'SCHEMA & CLEANING', icon: FileSpreadsheet },
            { id: 'stats', label: 'STATS & CORRELATION', icon: Activity },
            { id: 'trends', label: 'TRENDS, ANOMALIES & FORECAST', icon: TrendingUp },
            { id: 'decision', label: 'COMPARISON & DECISION', icon: Scale },
            { id: 'charts', label: 'VISUALIZATIONS', icon: LineChart },
            { id: 'evidence', label: 'EVIDENCE & 21 AGENTS', icon: Layers },
            { id: 'report', label: 'REPORT & EXPORTS', icon: Download },
            { id: 'history', label: `HISTORY (${history.length})`, icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] transition-colors ${
                active
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                  : 'border-white/10 bg-[#060910] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'workspace' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-3 border border-white/10 bg-[#060910] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono-tabular text-xs font-semibold tracking-[0.14em] text-slate-100">
                STRUCTURED DATA INPUT &amp; SOURCE PRESETS
              </h3>
              <label className="inline-flex cursor-pointer items-center gap-1.5 border border-white/15 bg-white/5 px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-cyan-400/50">
                <Upload className="h-3 w-3 text-cyan-300" />
                <span>UPLOAD CSV / TSV / JSON / XLSX</span>
                <input
                  type="file"
                  accept=".csv,.tsv,.json,.xlsx"
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    setDatasetName(preset.name);
                    setFormat(preset.format);
                    setRawText(preset.rawText);
                  }}
                  className="border border-white/10 bg-[#04070d] px-2 py-1 font-mono-tabular text-[10px] text-slate-300 hover:border-cyan-400/40"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={async () => {
                  const res = await analyticsOrchestrator.runAnalyticsSession({
                    name: 'knowledge_index_snapshot',
                    format: 'knowledge_index',
                    callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                    forecastMethod,
                    forecastHorizon,
                    zThreshold,
                  });
                  setSelectedSessionId(res.sessionId);
                  setStatusMsg(`Loaded ${res.dataset.quality.totalRows} Phase 19 Knowledge Index records.`);
                }}
                className="border border-violet-400/35 bg-violet-500/10 px-2 py-1 font-mono-tabular text-[10px] text-violet-200 hover:bg-violet-500/20"
              >
                Analyze Knowledge Index
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await analyticsOrchestrator.runAnalyticsSession({
                    name: 'phase35_research_evidence',
                    format: 'research_evidence',
                    callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
                    forecastMethod,
                    forecastHorizon,
                    zThreshold,
                  });
                  setSelectedSessionId(res.sessionId);
                  setStatusMsg(`Loaded ${res.dataset.quality.totalRows} Phase 35 Research Evidence records.`);
                }}
                className="border border-emerald-400/35 bg-emerald-500/10 px-2 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/20"
              >
                Analyze Phase 35 Evidence
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="block font-mono-tabular text-[10px] text-slate-400">Dataset Name</label>
                <input
                  value={datasetName}
                  onChange={(e) => setDatasetName(e.target.value)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block font-mono-tabular text-[10px] text-slate-400">Source Format</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as DatasetSourceFormat)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-100"
                >
                  <option value="csv">CSV</option>
                  <option value="tsv">TSV</option>
                  <option value="json">JSON</option>
                  <option value="user_structured">User Structured JSON</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => void handleRunAnalysis()}
                  className="inline-flex w-full items-center justify-center gap-1.5 border border-cyan-400/60 bg-cyan-500/20 px-3 py-1.5 font-mono-tabular text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{running ? 'ANALYZING…' : 'RUN ANALYTICS'}</span>
                </button>
              </div>
            </div>

            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={10}
              className="w-full border border-white/12 bg-[#03050a] p-2.5 font-mono-tabular text-xs text-slate-200"
              placeholder="Paste CSV, TSV, or JSON rows…"
            />
          </div>

          <div className="space-y-3 border border-white/10 bg-[#060910] p-3">
            <h3 className="font-mono-tabular text-xs font-semibold tracking-[0.14em] text-slate-100">
              EXECUTION PARAMETERS
            </h3>

            <div className="space-y-2">
              <label className="block font-mono-tabular text-[10px] text-slate-400">
                Forecast Method
                <select
                  value={forecastMethod}
                  onChange={(e) => setForecastMethod(e.target.value as ForecastMethod)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="linear_trend">Linear Trend (OLS)</option>
                  <option value="moving_average">Moving Average</option>
                  <option value="exponential_smoothing">Exponential Smoothing</option>
                  <option value="seasonal_naive">Seasonal Naive</option>
                </select>
              </label>

              <label className="block font-mono-tabular text-[10px] text-slate-400">
                Forecast Horizon (1–24 steps)
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={forecastHorizon}
                  onChange={(e) => setForecastHorizon(Number(e.target.value) || 3)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2 py-1.5 text-xs text-slate-100"
                />
              </label>

              <label className="block font-mono-tabular text-[10px] text-slate-400">
                Anomaly Z-Score Threshold
                <input
                  type="number"
                  step={0.1}
                  min={1}
                  max={6}
                  value={zThreshold}
                  onChange={(e) => setZThreshold(Number(e.target.value) || 2.5)}
                  className="mt-1 w-full border border-white/15 bg-[#03050a] px-2 py-1.5 text-xs text-slate-100"
                />
              </label>
            </div>

            {activeSession ? (
              <div className="border-t border-white/10 pt-3 font-mono-tabular text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Active Dataset</span>
                  <span className="text-slate-100 font-semibold">{activeSession.dataset.name}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Dimensions</span>
                  <span>
                    {activeSession.dataset.quality.totalRows} rows × {activeSession.dataset.quality.totalColumns} cols
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Quality</span>
                  <span className={`border px-1.5 py-0.5 text-[10px] ${badgeTone(activeSession.dataset.quality.overallQualityLabel)}`}>
                    {activeSession.dataset.quality.overallQualityLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Anomalies Found</span>
                  <span>{activeSession.anomalies.reduce((s, a) => s + a.anomalies.length, 0)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Charts Built</span>
                  <span>{activeSession.visualizations.length}</span>
                </div>
              </div>
            ) : (
              <p className="border-t border-white/10 pt-3 font-mono-tabular text-[11px] text-slate-500">
                Run an analysis session to inspect schema, descriptive statistics, correlations, forecasts, and charts.
              </p>
            )}
          </div>
        </div>
      )}

      {subTab === 'schema' && activeSession && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div className="border border-white/10 bg-[#060910] p-2.5 font-mono-tabular">
              <div className="text-[10px] text-slate-400">ROWS</div>
              <div className="text-base font-bold text-slate-100">{activeSession.dataset.quality.totalRows}</div>
            </div>
            <div className="border border-white/10 bg-[#060910] p-2.5 font-mono-tabular">
              <div className="text-[10px] text-slate-400">COLUMNS</div>
              <div className="text-base font-bold text-slate-100">{activeSession.dataset.quality.totalColumns}</div>
            </div>
            <div className="border border-white/10 bg-[#060910] p-2.5 font-mono-tabular">
              <div className="text-[10px] text-slate-400">COMPLETENESS</div>
              <div className="text-base font-bold text-cyan-300">
                {(activeSession.dataset.quality.completenessRatio * 100).toFixed(1)}%
              </div>
            </div>
            <div className="border border-white/10 bg-[#060910] p-2.5 font-mono-tabular">
              <div className="text-[10px] text-slate-400">DUPLICATE ROWS</div>
              <div className="text-base font-bold text-amber-300">{activeSession.dataset.quality.duplicateRowCount}</div>
            </div>
            <div className="border border-white/10 bg-[#060910] p-2.5 font-mono-tabular">
              <div className="text-[10px] text-slate-400">QUALITY GRADE</div>
              <div className="mt-0.5 inline-block border px-2 py-0.5 text-xs font-bold">
                {activeSession.dataset.quality.overallQualityLabel}
              </div>
            </div>
          </div>

          <div className="border border-white/10 bg-[#060910] p-3">
            <h3 className="mb-2 font-mono-tabular text-xs font-semibold text-slate-100">COLUMN SCHEMA PROFILE</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse font-mono-tabular text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-left text-[10px] text-slate-400">
                    <th className="py-1.5 pr-3">COLUMN</th>
                    <th className="py-1.5 pr-3">INFERRED TYPE</th>
                    <th className="py-1.5 pr-3">UNIT</th>
                    <th className="py-1.5 pr-3">MISSING</th>
                    <th className="py-1.5 pr-3">UNIQUE</th>
                    <th className="py-1.5">SAMPLES</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSession.dataset.schema.map((col) => (
                    <tr key={col.name} className="border-b border-white/5">
                      <td className="py-1.5 pr-3 font-semibold text-slate-100">{col.name}</td>
                      <td className="py-1.5 pr-3 text-cyan-300">{col.inferredType}</td>
                      <td className="py-1.5 pr-3 text-slate-400">{col.detectedUnit ?? '—'}</td>
                      <td className="py-1.5 pr-3">{col.missingCount}</td>
                      <td className="py-1.5 pr-3">{col.uniqueCount}</td>
                      <td className="py-1.5 text-slate-400">{col.sampleValues.map(String).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border border-white/10 bg-[#060910] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-cyan-400" />
                <h3 className="font-mono-tabular text-xs font-semibold text-slate-100">
                  REVERSIBLE DATA CLEANING PREVIEW (ORIGINAL DATASET IMMUTABLE)
                </h3>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePreviewCleaning}
                  className="border border-cyan-400/60 bg-cyan-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25"
                >
                  PREVIEW CLEANING
                </button>
                {cleaningSnapshot && (
                  <>
                    <button
                      type="button"
                      onClick={handleApproveAndOverwrite}
                      className="border border-emerald-400/60 bg-emerald-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/25"
                    >
                      ISSUE APPROVAL &amp; COMMIT CLEANED
                    </button>
                    <button
                      type="button"
                      onClick={handleRollback}
                      className="inline-flex items-center gap-1 border border-amber-400/60 bg-amber-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>ROLLBACK</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  'remove_duplicates',
                  'drop_missing_rows',
                  'fill_missing_mean',
                  'fill_missing_median',
                  'trim_strings',
                  'normalize_dates',
                  'normalize_units',
                ] as CleaningOperationKind[]
              ).map((op) => {
                const checked = cleaningOps.includes(op);
                return (
                  <label
                    key={op}
                    className={`inline-flex cursor-pointer items-center gap-1.5 border px-2 py-1 font-mono-tabular text-[10px] ${
                      checked ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200' : 'border-white/10 text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCleaningOps((prev) =>
                          prev.includes(op) ? prev.filter((x) => x !== op) : [...prev, op]
                        )
                      }
                    />
                    <span>{op}</span>
                  </label>
                );
              })}
            </div>

            {cleaningSnapshot && (
              <div className="border border-white/8 bg-[#03050a] p-2.5 font-mono-tabular text-xs space-y-1.5">
                <div>
                  Rows: {cleaningSnapshot.preview.rowsBefore} → {cleaningSnapshot.preview.rowsAfter} · Duplicates removed:{' '}
                  {cleaningSnapshot.preview.duplicatesRemoved} · Cells modified:{' '}
                  {cleaningSnapshot.preview.cellsModifiedCount}
                </div>
                {cleaningSnapshot.preview.sampleChanges.slice(0, 6).map((ch, idx) => (
                  <div key={idx} className="text-[11px] text-slate-400">
                    Row {ch.rowIndex} [{ch.column}]: {String(ch.before)} →{' '}
                    <span className="text-emerald-300">{String(ch.after)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'stats' && activeSession && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {activeSession.statsByColumn.map((s) => (
              <div key={s.column} className="border border-white/10 bg-[#060910] p-3 font-mono-tabular">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-100">{s.column}</span>
                  <span className={`border px-1.5 py-0.5 text-[10px] ${badgeTone(s.status)}`}>{s.status}</span>
                </div>
                {s.status === 'OK' ? (
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div>Count: {s.count}</div>
                    <div>Missing: {s.missingCount}</div>
                    <div>Mean: {s.mean}</div>
                    <div>Median: {s.median}</div>
                    <div>StdDev: {s.stdDev ?? 'n/a'}</div>
                    <div>IQR: {s.iqr}</div>
                    <div>Min: {s.min}</div>
                    <div>Max: {s.max}</div>
                    <div>P90: {s.percentiles.p90}</div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    Non-numeric / categorical frequencies:{' '}
                    {s.frequencyTop.map((f) => `${f.label} (${f.count})`).join(', ') || 'None'}
                  </div>
                )}
                <div className="mt-2 border-t border-white/6 pt-1.5 text-[10px] text-slate-500">
                  {s.formulas[0]}
                </div>
              </div>
            ))}
          </div>

          <div className="border border-white/10 bg-[#060910] p-3">
            <h3 className="mb-2 font-mono-tabular text-xs font-semibold text-slate-100">
              CORRELATION PAIRS &amp; LINEAR REGRESSION
            </h3>
            {activeSession.correlations.length === 0 ? (
              <p className="font-mono-tabular text-xs text-slate-500">Need at least 2 numeric columns for correlations.</p>
            ) : (
              <div className="space-y-2 font-mono-tabular text-xs">
                {activeSession.correlations.map((c, idx) => (
                  <div key={idx} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#03050a] p-2">
                    <span>
                      {c.columnA} ↔ {c.columnB} (n={c.pairCount})
                    </span>
                    <div className="flex items-center gap-3 text-[11px]">
                      <span>Pearson r={c.pearsonR ?? 'n/a'}</span>
                      <span>Spearman ρ={c.spearmanRho ?? 'n/a'}</span>
                      <span className={`border px-1.5 py-0.5 text-[10px] ${badgeTone(c.strengthLabel)}`}>{c.strengthLabel}</span>
                    </div>
                  </div>
                ))}
                <p className="text-[10px] text-amber-300/90">
                  Notice: Correlation does not establish causation.
                </p>
              </div>
            )}

            {activeSession.regressions.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-white/10 pt-2 font-mono-tabular text-xs">
                {activeSession.regressions.map((r, i) => (
                  <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-cyan-300">{r.equation}</span>
                    <span className="text-slate-400">
                      R²={r.rSquared ?? 'n/a'} · MAE={r.mae ?? 'n/a'} · RMSE={r.rmse ?? 'n/a'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'trends' && activeSession && (
        <div className="space-y-3">
          {activeSession.trends.map((t) => (
            <div key={t.column} className="border border-white/10 bg-[#060910] p-3 font-mono-tabular text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">Trend: {t.column}</span>
                <span className={`border px-1.5 py-0.5 text-[10px] uppercase ${badgeTone(t.direction)}`}>
                  {t.direction}
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                Slope/step: {t.slopePerStep ?? 'n/a'} · Window: {t.movingAverageWindow} · Change points:{' '}
                {t.changePointIndices.length > 0 ? t.changePointIndices.join(', ') : 'None'} · Cyclic:{' '}
                {t.seasonalCycleDetected ? `Yes (period ~${t.seasonalPeriod})` : 'No'}
              </div>
            </div>
          ))}

          {activeSession.anomalies.map((a) => (
            <div key={a.column} className="border border-white/10 bg-[#060910] p-3 font-mono-tabular text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-100">
                  Anomaly Monitor: {a.column} (|z| ≥ {a.zThreshold})
                </span>
                <span className="text-[11px] text-slate-400">
                  IQR Fence: [{a.iqrFences.lower ?? 'n/a'}, {a.iqrFences.upper ?? 'n/a'}]
                </span>
              </div>
              {a.anomalies.length === 0 ? (
                <div className="text-[11px] text-slate-500">No anomalies detected.</div>
              ) : (
                a.anomalies.map((item, idx) => (
                  <div key={idx} className="flex flex-wrap items-center justify-between border border-rose-500/20 bg-rose-950/15 px-2 py-1 text-[11px]">
                    <span>
                      Row {item.rowIndex}: val={item.value} (z={item.zScore})
                    </span>
                    <span className="text-amber-300">
                      {item.classification} · {item.reason}
                    </span>
                  </div>
                ))
              )}
            </div>
          ))}

          {activeSession.forecasts.map((f) => (
            <div key={f.column} className="border border-white/10 bg-[#060910] p-3 font-mono-tabular text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">
                  Forecast: {f.column} ({f.method}, horizon={f.horizon})
                </span>
                <span className={`border px-1.5 py-0.5 text-[10px] ${badgeTone(f.status)}`}>{f.status}</span>
              </div>
              <div className="text-[11px] text-slate-400">
                Walk-Forward Backtest → MAE: {f.errors.mae ?? 'n/a'} · RMSE: {f.errors.rmse ?? 'n/a'} · MAPE:{' '}
                {f.errors.mapePct !== null ? `${f.errors.mapePct}%` : 'n/a'}
              </div>
              {f.predictions.length > 0 && (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {f.predictions.map((p) => (
                    <div key={p.step} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
                      <div className="text-slate-400">Step +{p.step}</div>
                      <div className="text-cyan-300 font-bold">{p.pointForecast}</div>
                      {p.lower95 !== undefined && p.upper95 !== undefined && (
                        <div className="text-[10px] text-slate-500">
                          95% band: [{p.lower95}, {p.upper95}]
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="text-[10px] text-amber-300/90">{f.guaranteeDisclaimer}</div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'decision' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="space-y-2 border border-white/10 bg-[#060910] p-3 font-mono-tabular">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <GitCompare className="h-4 w-4 text-cyan-400" />
                <h3 className="text-xs font-semibold text-slate-100">COMPARATIVE ANALYTICS</h3>
              </div>
              <button
                type="button"
                onClick={runComparisonCheck}
                className="border border-cyan-400/50 bg-cyan-500/15 px-2.5 py-1 text-[10px] text-cyan-200"
              >
                COMPARE JSON METRICS
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <textarea
                rows={4}
                value={compareLeftInput}
                onChange={(e) => setCompareLeftInput(e.target.value)}
                className="border border-white/10 bg-[#03050a] p-2 text-[11px] text-slate-200"
              />
              <textarea
                rows={4}
                value={compareRightInput}
                onChange={(e) => setCompareRightInput(e.target.value)}
                className="border border-white/10 bg-[#03050a] p-2 text-[11px] text-slate-200"
              />
            </div>
            {comparisonResult && (
              <div className="space-y-1 text-[11px]">
                {comparisonResult.deltas.map((d) => (
                  <div key={d.metric} className="flex items-center justify-between border border-white/8 bg-[#03050a] p-1.5">
                    <span className="font-semibold text-slate-200">{d.metric}</span>
                    <span className="text-slate-400">
                      {String(d.leftValue)} → {String(d.rightValue)} ({d.note})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border border-white/10 bg-[#060910] p-3 font-mono-tabular">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Scale className="h-4 w-4 text-emerald-400" />
                <h3 className="text-xs font-semibold text-slate-100">MULTI-CRITERIA DECISION MATRIX</h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDecisionResult(
                    analyticsOrchestrator.evaluateDecision({ criteria, alternatives })
                  )
                }
                className="border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[10px] text-emerald-200"
              >
                RECALCULATE RANKING
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {criteria.map((c, idx) => (
                <label key={c.criterionId} className="border border-white/10 bg-[#03050a] px-2 py-1 text-[10px]">
                  {c.name} weight:
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={c.weight}
                    onChange={(e) => {
                      const w = Math.max(1, Number(e.target.value) || 1);
                      setCriteria((prev) => prev.map((x, i) => (i === idx ? { ...x, weight: w } : x)));
                    }}
                    className="ml-1.5 w-12 border border-white/15 bg-black px-1 py-0.5 text-center text-cyan-200"
                  />
                </label>
              ))}
            </div>

            {decisionResult && (
              <div className="space-y-1.5 text-[11px]">
                {decisionResult.ranked.map((opt, idx) => (
                  <div key={opt.alternativeId} className="border border-white/8 bg-[#03050a] p-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100">
                        #{idx + 1} {opt.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-cyan-300 font-bold">{opt.weightedScore} / 100</span>
                        <span className={`border px-1.5 py-0.5 text-[10px] ${badgeTone(opt.riskIndicator)}`}>
                          {opt.passedConstraints ? `RISK: ${opt.riskIndicator}` : 'CONSTRAINT FAILED'}
                        </span>
                      </div>
                    </div>
                    {opt.failedConstraints.length > 0 && (
                      <div className="mt-1 text-[10px] text-rose-300">{opt.failedConstraints.join('; ')}</div>
                    )}
                  </div>
                ))}
                <div className="text-[10px] text-slate-400">
                  Sensitivity (±20% weights):{' '}
                  {decisionResult.sensitivity.some((s) => s.topWinnerChanged)
                    ? 'Top option sensitive to criterion weight perturbation.'
                    : 'Top option stable under ±20% weight variations.'}
                </div>
                <div className="text-[10px] text-amber-300/90">{decisionResult.humanAuthorityNotice}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'charts' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {activeSession && activeSession.visualizations.length > 0 ? (
            activeSession.visualizations.map((spec) => (
              <SvgVisualizationCard key={spec.chartId} spec={spec} />
            ))
          ) : (
            <div className="col-span-full border border-white/10 bg-[#060910] p-4 font-mono-tabular text-xs text-slate-400">
              Run an analytics session to render deterministic SVG charts and accessible data tables.
            </div>
          )}
        </div>
      )}

      {subTab === 'evidence' && activeSession && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 font-mono-tabular">
          <div className="border border-white/10 bg-[#060910] p-3 space-y-2">
            <h3 className="text-xs font-semibold text-slate-100">
              LINKED RESEARCH EVIDENCE &amp; KNOWLEDGE CITATIONS
            </h3>
            {activeSession.report.researchEvidenceRefs.length === 0 &&
            activeSession.report.knowledgeCitations.length === 0 ? (
              <p className="text-xs text-slate-500">
                No matching Phase 35 research evidence or Phase 19 knowledge citations found for this dataset.
              </p>
            ) : (
              <>
                {activeSession.report.researchEvidenceRefs.map((ev) => (
                  <div key={ev.evidenceId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
                    <span className="text-emerald-300">[{ev.verificationStatus}]</span> {ev.supportingText} (
                    {ev.urlOrFileRef})
                  </div>
                ))}
                {activeSession.report.knowledgeCitations.map((c) => (
                  <div key={c.recordId} className="border border-white/8 bg-[#03050a] p-2 text-[11px]">
                    <span className="text-cyan-300">[Citation #{c.citationNumber}]</span> {c.sourceName}: {c.excerpt}
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="border border-white/10 bg-[#060910] p-3 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-100">
              21-AGENT DETERMINISTIC ANALYTICS ROSTER (ISOLATED)
            </h3>
            <div className="max-h-72 overflow-y-auto space-y-1 text-[11px]">
              {activeSession.agentAssignments.map((a) => (
                <div key={a.agentId} className="flex items-center justify-between border border-white/6 bg-[#03050a] px-2 py-1">
                  <span className="font-semibold uppercase text-cyan-300">{a.agentId}</span>
                  <span className="text-slate-400">{a.role}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'report' && activeSession && (
        <div className="space-y-3 border border-white/10 bg-[#060910] p-3 font-mono-tabular">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">{activeSession.report.title}</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  handleDownload(
                    activeSession.report.serializedMarkdown,
                    `${activeSession.dataset.name}.report.md`,
                    'text/markdown'
                  )
                }
                className="inline-flex items-center gap-1 border border-cyan-400/50 bg-cyan-500/15 px-2.5 py-1 text-[10px] text-cyan-200"
              >
                <Download className="h-3 w-3" />
                <span>EXPORT .MD</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDownload(
                    activeSession.report.serializedJson,
                    `${activeSession.dataset.name}.report.json`,
                    'application/json'
                  )
                }
                className="inline-flex items-center gap-1 border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[10px] text-emerald-200"
              >
                <Download className="h-3 w-3" />
                <span>EXPORT .JSON</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDownload(
                    exportAnalyticsDatasetCsv(activeSession.dataset),
                    `${activeSession.dataset.name}.redacted.csv`,
                    'text/csv'
                  )
                }
                className="inline-flex items-center gap-1 border border-violet-400/50 bg-violet-500/15 px-2.5 py-1 text-[10px] text-violet-200"
              >
                <Download className="h-3 w-3" />
                <span>EXPORT .CSV</span>
              </button>
            </div>
          </div>

          <pre className="max-h-96 overflow-auto border border-white/10 bg-[#03050a] p-3 text-[11px] text-slate-300 whitespace-pre-wrap">
            {activeSession.report.serializedMarkdown}
          </pre>
        </div>
      )}

      {subTab === 'history' && (
        <div className="border border-white/10 bg-[#060910] p-3 font-mono-tabular">
          <h3 className="mb-2 text-xs font-semibold text-slate-100">ANALYTICS SESSION HISTORY</h3>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500">No analytics sessions executed yet.</p>
          ) : (
            <div className="space-y-1.5 text-xs">
              {history.map((s) => (
                <button
                  key={s.sessionId}
                  type="button"
                  onClick={() => {
                    setSelectedSessionId(s.sessionId);
                    setSubTab('stats');
                  }}
                  className="flex w-full items-center justify-between border border-white/10 bg-[#03050a] px-3 py-2 text-left hover:border-cyan-400/40"
                >
                  <div>
                    <span className="font-semibold text-slate-100">{s.dataset.name}</span>
                    <span className="ml-2 text-[10px] text-slate-400">
                      {s.dataset.quality.totalRows}×{s.dataset.quality.totalColumns}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px]">
                    {s.haltedByEmergencyStop ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    <span className="text-slate-400">{new Date(s.createdAt).toLocaleTimeString()}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
