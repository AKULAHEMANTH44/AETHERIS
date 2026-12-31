/**
 * Aetheris Phase 41 — Project Intelligence Centre HUD Tab View.
 * 100% deterministic local intelligence, code analysis, quality metrics, and approved execution control.
 */

import React, { useState } from 'react';
import { continuousImprovementOrchestrator } from '../core/projectintelligence/continuousImprovementOrchestrator';
import type { ImprovementMode, ProjectFinding, ChangeSpecification } from '../core/projectintelligence/projectIntelligenceEngine';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';

export function ProjectIntelligenceCentreView() {
  const [mode, setModeState] = useState<ImprovementMode>(continuousImprovementOrchestrator.getMode());
  const [findings, setFindings] = useState<ProjectFinding[]>(continuousImprovementOrchestrator.listFindings());
  const [selectedFinding, setSelectedFinding] = useState<ProjectFinding | null>(null);
  const [changeSpec, setChangeSpec] = useState<ChangeSpecification | null>(null);
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [executionLog, setExecutionLog] = useState<any[]>(continuousImprovementOrchestrator.listHistory());
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [hulkStopped, setHulkStopped] = useState<boolean>(continuousImprovementOrchestrator.isEmergencyStopped());

  const sampleFilesMap = {
    'package.json': JSON.stringify({ name: 'aetheris-sample', version: '1.0.0' }, null, 2),
    'src/App.tsx': 'import React from "react";\n// TODO: refactor component\nexport function App() { console.log("render"); return <div>Aetheris Intelligence</div>; }\n',
  };

  const handleRunScan = () => {
    const res = continuousImprovementOrchestrator.runIntelligencePipeline({
      projectId: 'proj_sample_01',
      appName: 'Aetheris Workspace Sample',
      targetPlatform: 'react-app',
      filesMap: sampleFilesMap,
    });
    setFindings(res.prioritized);
    setStatusMsg(`Scan complete. Discovered ${res.findings.length} findings.`);
  };

  const handleSelectFinding = (f: ProjectFinding) => {
    setSelectedFinding(f);
    const spec = continuousImprovementOrchestrator.generateChangeSpec(f, sampleFilesMap);
    setChangeSpec(spec);
    const analysis = continuousImprovementOrchestrator.analyzeChange(spec);
    setAnalysisResult(analysis);
  };

  const handleExecuteChange = () => {
    if (!changeSpec) return;
    const approval = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'project.create',
      resource: `project:${changeSpec.projectId}`,
    });

    const res = continuousImprovementOrchestrator.executeImprovement({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      spec: changeSpec,
      approvalId: approval.approvalId,
      originalFilesMap: sampleFilesMap,
    });
    setExecutionLog(continuousImprovementOrchestrator.listHistory());
    setStatusMsg(`Execution status: ${res.status} (${res.stdout || res.stderr})`);
  };

  const handleToggleHulk = () => {
    const newState = !hulkStopped;
    continuousImprovementOrchestrator.setEmergencyStop(newState, LOCAL_OWNER_PRINCIPAL_ID);
    setHulkStopped(newState);
    setStatusMsg(newState ? 'HULK Emergency Stop Engaged.' : 'HULK Emergency Stop Released.');
  };

  const handleModeChange = (m: ImprovementMode) => {
    setModeState(m);
    continuousImprovementOrchestrator.setMode(m);
    setStatusMsg(`Operating mode switched to ${m}`);
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8 bg-slate-50 dark:bg-slate-950 min-h-screen text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Project Intelligence & Self-Optimization</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Deterministic code analysis, health inspection, and controlled human-approved self-optimization.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleToggleHulk}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              hulkStopped
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300'
            }`}
          >
            {hulkStopped ? 'HULK ENGAGED (STOPPED)' : 'Engage HULK Stop'}
          </button>
        </div>
      </div>

      {/* Mode Selector & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Mode:</span>
          {(['INSPECT_ONLY', 'PLAN_ONLY', 'APPROVED_EXECUTION'] as ImprovementMode[]).map((m) => (
            <button
              key={m}
              onClick={() => handleModeChange(m)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                mode === m
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {m.replace('_', ' ')}
            </button>
          ))}
        </div>

        <button
          onClick={handleRunScan}
          className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
        >
          Run Workspace Intelligence Scan
        </button>
      </div>

      {statusMsg && (
        <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-sm text-blue-800 dark:text-blue-300">
          {statusMsg}
        </div>
      )}

      {/* Main Grid: Findings & Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left 2 Cols: Findings & Recommendations */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Discovered Findings & Opportunities</h2>
            {findings.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No findings scanned yet. Click "Run Workspace Intelligence Scan" above.
              </p>
            ) : (
              <div className="space-y-3">
                {findings.map((f) => (
                  <div
                    key={f.findingId}
                    onClick={() => handleSelectFinding(f)}
                    className={`p-4 rounded-xl border transition-all cursor-pointer ${
                      selectedFinding?.findingId === f.findingId
                        ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded ${
                            f.severity === 'critical'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                              : f.severity === 'high'
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {f.severity}
                        </span>
                        <span className="text-xs text-slate-500 font-mono">{f.category}</span>
                      </div>
                      <span className="text-xs text-slate-400 font-mono">{f.classification}</span>
                    </div>
                    <h3 className="text-sm font-semibold mt-2">{f.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{f.description}</p>
                    <div className="flex items-center gap-2 text-xs text-slate-400 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <span>Source: {f.sourceLocation}</span>
                      <span>·</span>
                      <span>Confidence: {f.confidence}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Change Inspector & Execution */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Change Inspector & Patch</h2>
            {selectedFinding && changeSpec ? (
              <div className="space-y-4 text-sm">
                <div>
                  <span className="text-xs font-semibold text-slate-400 uppercase">Selected Finding</span>
                  <p className="font-medium mt-0.5">{selectedFinding.title}</p>
                </div>
                <div>
                  <span className="text-xs font-semibold text-slate-400 uppercase">Suggested Action</span>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{selectedFinding.suggestedAction}</p>
                </div>
                {analysisResult && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1 text-xs">
                    <div className="font-semibold text-slate-700 dark:text-slate-300">Impact Analysis:</div>
                    <div>{analysisResult.impact.summary}</div>
                    <div>Risk Score: {analysisResult.impact.riskScore}/100</div>
                  </div>
                )}
                <div>
                  <span className="text-xs font-semibold text-slate-400 uppercase">Diff Preview</span>
                  <pre className="mt-1 p-3 rounded-lg bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto">
                    {changeSpec.unifiedDiffPreview}
                  </pre>
                </div>
                <button
                  onClick={handleExecuteChange}
                  disabled={mode === 'INSPECT_ONLY' || hulkStopped}
                  className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors shadow-sm"
                >
                  {mode === 'INSPECT_ONLY' ? 'Execution Disabled in Inspect Mode' : 'Apply Approved Patch'}
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                Select a finding from the left to inspect proposed changes and diffs.
              </p>
            )}
          </div>

          {/* Execution History */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-lg font-semibold tracking-tight">Execution Audit Log</h2>
            {executionLog.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No patch executions recorded.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {executionLog.map((log) => (
                  <div key={log.executionId} className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-indigo-600 dark:text-indigo-400">{log.status}</span>
                      <span className="text-slate-400">{new Date(log.executedAt).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{log.stdout || log.stderr}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
