/**
 * Aetheris Phase 43 — Skill Execution, Composition & Governance Centre HUD View.
 * Deterministic local workflow composition, dry-run preview, single-use planHash approvals,
 * governance controls, recovery previews, evidence exports (JSON/Markdown), and HULK stop.
 */

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  GitBranch,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  Search,
  Layers,
  Activity,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { skillVersionManager } from '../core/knowledgeacquisition/skillVersionManager';
import type { ProceduralSkill } from '../core/knowledgeacquisition/knowledgeAcquisitionEngine';
import { skillExecutionOrchestrator } from '../core/skillexecution/skillExecutionOrchestrator';
import { skillExecutionGovernanceEngine } from '../core/skillexecution/skillExecutionGovernanceEngine';
import { skillExecutionHistory } from '../core/skillexecution/skillExecutionHistory';
import type {
  SkillWorkflow,
  WorkflowExecutionPlan,
  WorkflowExecutionRecord,
} from '../core/skillexecution/skillExecutionEngine';
import type { DryRunPreviewReport } from '../core/skillexecution/skillExecutionPlanner';
import type { RecoveryPreview } from '../core/skillexecution/skillRecoveryEngine';

type CentreTab = 'library' | 'compose' | 'execution' | 'governance' | 'evidence';

function seedStarterSkillsIfEmpty(): void {
  if (skillVersionManager.listAll().length > 0) return;
  const now = Date.now();
  const starterSkills: ProceduralSkill[] = [
    {
      skillId: 'normalize_spec',
      version: '1.0.0',
      name: 'Normalize Specification Input',
      description: 'Validates and trims deterministic specification strings before downstream composition.',
      enabled: true,
      requiredInputs: [{ name: 'specName', type: 'string', required: true }],
      preconditions: ['Input string is non-empty'],
      orderedOperations: [
        {
          stepNumber: 1,
          name: 'Normalize text',
          action: 'spec.normalize',
          targetResource: 'local:spec',
          expectedOutcome: 'Trimmed normalized spec string',
        },
      ],
      requiredCapabilities: ['local.validate'],
      permissionScopes: ['local.read'],
      expectedOutputs: [{ name: 'normalized', type: 'string' }],
      postconditions: ['normalized output is present'],
      failureHandling: 'Return validation error and block downstream steps.',
      rollbackStrategy: 'Pure read-only transform; no rollback required.',
      sourceEvidenceIds: ['ev_seed_1'],
      testFixtures: [{ input: { specName: 'aetheris' }, expectedSuccess: true }],
      createdAt: now,
      updatedAt: now,
    },
    {
      skillId: 'verify_artifact',
      version: '1.0.0',
      name: 'Verify Artifact Checksum',
      description: 'Computes deterministic integrity summary for a normalized artifact specification.',
      enabled: true,
      requiredInputs: [{ name: 'normalized', type: 'string', required: true }],
      preconditions: ['Normalized identifier is provided'],
      orderedOperations: [
        {
          stepNumber: 1,
          name: 'Verify integrity',
          action: 'artifact.verify',
          targetResource: 'local:artifact',
          expectedOutcome: 'Integrity verification status',
        },
      ],
      requiredCapabilities: ['local.verify'],
      permissionScopes: ['local.read'],
      expectedOutputs: [
        { name: 'summary', type: 'string' },
        { name: 'verified', type: 'boolean' },
      ],
      postconditions: ['verified flag is true'],
      failureHandling: 'Abort and record verification mismatch.',
      rollbackStrategy: 'Read-only verification; no rollback required.',
      sourceEvidenceIds: ['ev_seed_2'],
      testFixtures: [{ input: { normalized: 'aetheris' }, expectedSuccess: true }],
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const s of starterSkills) {
    skillExecutionOrchestrator.registerAndGovernSkill({
      skill: s,
      origin: 'local_verified',
      autoApproveIfValid: true,
      approverPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
  }
}

export function SkillExecutionCentreView() {
  const [activeTab, setActiveTab] = useState<CentreTab>('library');
  const [searchQuery, setSearchQuery] = useState('');
  const [specInput, setSpecInput] = useState('Aetheris-Release-Check');
  const [statusBanner, setStatusBanner] = useState<string>('');
  const [hulkStopped, setHulkStopped] = useState(skillExecutionOrchestrator.isEmergencyStopped());
  const [tick, setTick] = useState(0);

  const [selectedWorkflow, setSelectedWorkflow] = useState<SkillWorkflow | null>(null);
  const [previewReport, setPreviewReport] = useState<DryRunPreviewReport | null>(null);
  const [activePlan, setActivePlan] = useState<WorkflowExecutionPlan | null>(null);
  const [issuedApprovalId, setIssuedApprovalId] = useState<string | null>(null);
  const [selectedExecution, setSelectedExecution] = useState<WorkflowExecutionRecord | null>(null);
  const [recoveryPreview, setRecoveryPreview] = useState<RecoveryPreview | null>(null);
  const [exportPreview, setExportPreview] = useState<{ format: 'json' | 'md'; content: string } | null>(null);

  useEffect(() => {
    seedStarterSkillsIfEmpty();
    const unsub = skillExecutionOrchestrator.subscribe(() => {
      setHulkStopped(skillExecutionOrchestrator.isEmergencyStopped());
      setTick((t) => t + 1);
    });
    setTick((t) => t + 1);
    return unsub;
  }, []);

  const candidates = skillExecutionOrchestrator.discoverSkills({
    keywords: searchQuery.trim() ? searchQuery.trim().split(/\s+/) : undefined,
    includeUnavailable: true,
  });
  const approvedSkills = candidates.filter((c) => c.executable).map((c) => c.skill);
  const governanceRecords = skillExecutionOrchestrator.listGovernanceRecords();
  const workflows = skillExecutionOrchestrator.listWorkflows();
  const history = skillExecutionHistory.list();
  const evidenceList = skillExecutionOrchestrator.listEvidence();
  const metrics = skillExecutionOrchestrator.getEvaluationMetrics();
  const agents = skillExecutionOrchestrator.getAgentAssignments();

  const handleComposeSampleWorkflow = () => {
    if (approvedSkills.length < 2) {
      setStatusBanner('At least 2 approved skills are required to compose a sequential workflow.');
      return;
    }
    const first = approvedSkills[0];
    const second = approvedSkills[1];
    const firstInput = first.requiredInputs[0]?.name ?? 'specName';
    const firstOutput = first.expectedOutputs[0]?.name ?? 'normalized';
    const secondInput = second.requiredInputs[0]?.name ?? firstOutput;

    const wfId = `wf_demo_${Date.now().toString(36)}`;
    const res = skillExecutionOrchestrator.composeWorkflow({
      workflowId: wfId,
      version: '1.0.0',
      name: `${first.name} → ${second.name}`,
      description: 'Deterministic sequential workflow composed from approved local skills.',
      requiredWorkflowInputs: [{ name: firstInput, type: 'string', required: true }],
      steps: [
        {
          stepId: 'step_1',
          label: first.name,
          skillId: first.skillId,
          pinnedVersion: first.version,
          dependsOn: [],
          inputBindings: [{ targetInput: firstInput, source: 'workflow_input', refKey: firstInput, transform: 'trim' }],
          hasSideEffects: false,
          retryLimit: 1,
        },
        {
          stepId: 'step_2',
          label: second.name,
          skillId: second.skillId,
          pinnedVersion: second.version,
          dependsOn: ['step_1'],
          inputBindings: [
            {
              targetInput: secondInput,
              source: 'step_output',
              fromStepId: 'step_1',
              outputName: firstOutput,
            },
          ],
          hasSideEffects: false,
          postconditionKeys: second.expectedOutputs.map((o) => o.name),
          retryLimit: 1,
        },
      ],
    });

    if (!res.ok || !res.workflow) {
      setStatusBanner(`Composition failed: ${res.errors.join(' ')}`);
      return;
    }

    setSelectedWorkflow(res.workflow);
    setActivePlan(null);
    setIssuedApprovalId(null);
    setPreviewReport(null);
    setStatusBanner(`Composed workflow "${res.workflow.workflowId}@${res.workflow.version}" with cycle-free DAG.`);
    setActiveTab('compose');
  };

  const handleDryRunPreview = (wf: SkillWorkflow) => {
    const reqKey = wf.requiredWorkflowInputs[0]?.name ?? 'specName';
    const res = skillExecutionOrchestrator.planAndPreviewWorkflow({
      workflow: wf,
      workflowInputs: { [reqKey]: specInput },
    });
    if (!res.ok || !res.preview) {
      setStatusBanner(`Dry-run failed: ${res.errors.join(' ')}`);
      return;
    }
    setSelectedWorkflow(wf);
    setPreviewReport(res.preview);
    setActivePlan(res.preview.plan);
    setIssuedApprovalId(null);
    setStatusBanner(`Dry-run verified. Plan hash: ${res.preview.plan.planHash}`);
  };

  const handleIssueApproval = () => {
    if (!activePlan) {
      setStatusBanner('Run dry-run preview first to generate a deterministic planHash.');
      return;
    }
    const approval = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, activePlan, 120_000);
    setIssuedApprovalId(approval.approvalId);
    setStatusBanner(`Issued single-use approval ${approval.approvalId} bound to ${activePlan.planHash}.`);
  };

  const handleExecute = async () => {
    if (!selectedWorkflow || !activePlan) {
      setStatusBanner('Compose and preview a workflow first.');
      return;
    }
    if (!issuedApprovalId) {
      setStatusBanner('Issue an explicit single-use approval bound to this planHash before executing.');
      return;
    }
    const res = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: selectedWorkflow,
      plan: activePlan,
      runtimeInputs: activePlan.workflowInputsSnapshot,
      approvalId: issuedApprovalId,
    });
    setIssuedApprovalId(null); // Single-use consumed
    setSelectedExecution(res.record);
    setRecoveryPreview(skillExecutionOrchestrator.getRecoveryPreview(res.record.executionId));
    setStatusBanner(
      res.ok
        ? `Execution ${res.record.executionId} COMPLETED (${res.record.durationMs}ms). Evidence captured.`
        : `Execution ${res.record.status}: ${res.error ?? 'See execution timeline.'}`
    );
    setActiveTab('execution');
  };

  const handleToggleHulk = () => {
    const next = !hulkStopped;
    skillExecutionOrchestrator.setEmergencyStop(next);
    setHulkStopped(next);
    setStatusBanner(next ? 'HULK Emergency Stop ENGAGED. All workflow execution halted.' : 'HULK Emergency Stop released.');
  };

  const handleGovernanceAction = (skillId: string, version: string, action: 'approve' | 'disable' | 'revoke' | 'pin') => {
    if (action === 'approve') {
      const r = skillExecutionGovernanceEngine.approveSkill(skillId, version, LOCAL_OWNER_PRINCIPAL_ID);
      setStatusBanner(r.ok ? `Approved ${skillId}@${version}.` : `Approval rejected: ${r.reason}`);
    } else if (action === 'disable') {
      skillExecutionGovernanceEngine.disableSkill(skillId, version);
      setStatusBanner(`Disabled ${skillId}@${version}.`);
    } else if (action === 'revoke') {
      skillExecutionGovernanceEngine.revokeSkill(skillId, version, 'Manual revocation from HUD');
      setStatusBanner(`Revoked ${skillId}@${version}.`);
    } else if (action === 'pin') {
      const r = skillExecutionGovernanceEngine.pinVersion(skillId, version);
      setStatusBanner(r.ok ? `Pinned ${skillId} to version ${version}.` : `Pin failed: ${r.reason}`);
    }
    setTick((t) => t + 1);
  };

  const handleExport = (executionId: string, format: 'json' | 'md') => {
    if (format === 'json') {
      const res = skillExecutionOrchestrator.exportEvidenceJson(executionId);
      if (res.ok && res.json) setExportPreview({ format: 'json', content: res.json });
    } else {
      const res = skillExecutionOrchestrator.exportEvidenceMarkdown(executionId);
      if (res.ok && res.markdown) setExportPreview({ format: 'md', content: res.markdown });
    }
  };

  const statusTone = (status: string) => {
    if (status === 'COMPLETED' || status === 'APPROVED') return 'text-emerald-400';
    if (status === 'FAILED' || status === 'HALTED' || status === 'REVOKED') return 'text-rose-400';
    if (status === 'AWAITING_APPROVAL' || status === 'PARTIALLY_COMPLETED' || status === 'QUARANTINED_IMPORT' || status === 'RECOVERY_REQUIRED') {
      return 'text-amber-300';
    }
    return 'text-cyan-300';
  };

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 px-4 py-6 sm:px-6 space-y-6" data-tick={tick}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.22em] text-cyan-400">
            PHASE 43 // DETERMINISTIC WORKFLOW ORCHESTRATION
          </div>
          <h1 className="mt-1 font-display text-xl font-semibold tracking-[0.06em] text-slate-100">
            SKILL EXECUTION CENTRE
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Composable, version-pinned, approval-gated skill workflows with DAG validation, recovery checkpoints, and redacted evidence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-2 font-mono-tabular text-[11px] text-slate-400">
            AGENTS <span className="text-slate-100">{agents.length}</span> · APPROVED{' '}
            <span className="text-emerald-400">{approvedSkills.length}</span> · RUNS{' '}
            <span className="text-cyan-300">{metrics.totalExecutions}</span>
          </div>
          <button
            type="button"
            onClick={handleComposeSampleWorkflow}
            className="inline-flex items-center gap-1.5 border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.14em] text-cyan-200 hover:bg-cyan-500/20"
          >
            <GitBranch className="h-3.5 w-3.5" />
            COMPOSE WORKFLOW
          </button>
          <button
            type="button"
            onClick={handleToggleHulk}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] ${
              hulkStopped
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            {hulkStopped ? 'RELEASE HULK STOP' : 'HULK EMERGENCY STOP'}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="border-l-2 border-cyan-400 bg-[#080c12] px-4 py-2.5 font-mono-tabular text-[11px] text-slate-200">
          {statusBanner}
        </div>
      )}

      {/* Telemetry Row */}
      <div className="grid grid-cols-2 gap-4 border-b border-white/10 pb-4 sm:grid-cols-5">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">TOTAL RUNS</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-100">{metrics.totalExecutions}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">COMPLETED</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-emerald-400">{metrics.completedCount}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">SUCCESS RATE</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-cyan-300">{metrics.successRatePercent}%</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">AVG DURATION</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-200">{metrics.averageDurationMs} ms</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">WORKFLOWS</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-200">{workflows.length}</div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-white/10">
        {(
          [
            { id: 'library', label: 'SKILL LIBRARY & DISCOVERY', icon: Search },
            { id: 'compose', label: 'COMPOSE & DRY-RUN', icon: Layers },
            { id: 'execution', label: 'EXECUTION & RECOVERY', icon: Activity },
            { id: 'governance', label: 'GOVERNANCE & PINNING', icon: ShieldCheck },
            { id: 'evidence', label: 'HISTORY & EVIDENCE', icon: Download },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] transition-colors ${
                active
                  ? 'border-cyan-400 text-slate-100 bg-white/[0.025]'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Skill Library & Discovery */}
      {activeTab === 'library' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter skills by keyword (e.g., normalize, verify)..."
              className="w-full max-w-md border border-white/10 bg-[#080c12] px-3 py-2 font-mono-tabular text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-400/60 focus:outline-none"
            />
          </div>

          <div className="overflow-x-auto border border-white/10 bg-[#080c12]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">SKILL</th>
                  <th className="px-4 py-2.5">VERSION</th>
                  <th className="px-4 py-2.5">INPUTS</th>
                  <th className="px-4 py-2.5">OUTPUTS</th>
                  <th className="px-4 py-2.5">SCOPES</th>
                  <th className="px-4 py-2.5">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {candidates.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      No matching skills found.
                    </td>
                  </tr>
                ) : (
                  candidates.map((c) => (
                    <tr key={`${c.skill.skillId}@${c.skill.version}`} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-100">{c.skill.name}</div>
                        <div className="font-mono-tabular text-[10px] text-slate-500">{c.skill.skillId}</div>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-slate-300">{c.skill.version}</td>
                      <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-400">
                        {c.skill.requiredInputs.map((i) => `${i.name}:${i.type}`).join(', ') || 'none'}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[11px] text-cyan-300">
                        {c.skill.expectedOutputs.map((o) => `${o.name}:${o.type}`).join(', ') || 'none'}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-400">
                        {c.skill.permissionScopes.join(', ') || 'none'}
                      </td>
                      <td className={`px-4 py-3 font-mono-tabular text-[10px] tracking-[0.12em] ${c.executable ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {c.executable ? 'EXECUTABLE' : 'BLOCKED'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Compose & Dry-Run */}
      {activeTab === 'compose' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 border border-white/10 bg-[#080c12] p-5">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
              COMPOSED WORKFLOWS & DAG PREVIEW
            </div>
            <label className="block space-y-1">
              <span className="font-mono-tabular text-[10px] tracking-[0.14em] text-slate-400">WORKFLOW INPUT</span>
              <input
                type="text"
                value={specInput}
                onChange={(e) => setSpecInput(e.target.value)}
                className="w-full border border-white/10 bg-[#04060a] px-3 py-2 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400/60 focus:outline-none"
              />
            </label>

            {workflows.length === 0 ? (
              <div className="py-4 text-xs text-slate-500">
                No composed workflows yet. Click <span className="text-cyan-300">COMPOSE WORKFLOW</span> above to build a deterministic pipeline.
              </div>
            ) : (
              <div className="divide-y divide-white/10 border-t border-white/10">
                {workflows.map((wf) => (
                  <div key={`${wf.workflowId}@${wf.version}`} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <div className="text-sm font-medium text-slate-100">{wf.name}</div>
                      <div className="font-mono-tabular text-[10px] text-slate-500">
                        {wf.workflowId}@{wf.version} · {wf.steps.length} steps
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDryRunPreview(wf)}
                      className="border border-cyan-500/40 px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.12em] text-cyan-200 hover:bg-cyan-500/15"
                    >
                      DRY-RUN
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4 border border-white/10 bg-[#080c12] p-5">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
              PLAN HASH & SINGLE-USE APPROVAL
            </div>
            {!previewReport ? (
              <div className="py-4 text-xs text-slate-500">Run a dry-run preview to inspect DAG waves, scopes, side effects, and planHash.</div>
            ) : (
              <div className="space-y-4">
                <div className="font-mono-tabular text-[11px] text-slate-300 space-y-1">
                  <div>PLAN ID: <span className="text-slate-100">{previewReport.plan.planId}</span></div>
                  <div>PLAN HASH: <span className="text-cyan-300">{previewReport.plan.planHash}</span></div>
                  <div>SCOPES: <span className="text-slate-100">{previewReport.plan.permissionScopes.join(', ') || 'none'}</span></div>
                  <div>SIDE-EFFECT STEPS: <span className="text-amber-300">{previewReport.plan.sideEffectStepIds.length}</span></div>
                </div>

                <div className="border-t border-white/10 pt-3 space-y-2">
                  {previewReport.stepsPreview.map((s) => (
                    <div key={s.stepId} className="flex items-center justify-between text-xs border-l-2 border-cyan-500/40 pl-3 py-1">
                      <div>
                        <span className="font-mono-tabular text-cyan-300">{s.stepId}</span> · {s.label}
                        <div className="font-mono-tabular text-[10px] text-slate-500">
                          {s.skillId}@{s.pinnedVersion} · deps: {s.dependsOn.join(', ') || 'root'}
                        </div>
                      </div>
                      <span className="font-mono-tabular text-[10px] text-slate-400">
                        {s.hasSideEffects ? 'SIDE-EFFECT' : 'PURE'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleIssueApproval}
                    className="inline-flex items-center gap-1.5 border border-amber-400/50 bg-amber-500/10 px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-amber-200 hover:bg-amber-500/20"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    ISSUE SINGLE-USE APPROVAL
                  </button>
                  <button
                    type="button"
                    onClick={handleExecute}
                    disabled={!issuedApprovalId || hulkStopped}
                    className="inline-flex items-center gap-1.5 border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    EXECUTE APPROVED PLAN
                  </button>
                </div>

                {issuedApprovalId && (
                  <div className="font-mono-tabular text-[10px] text-amber-300">
                    Bound Approval Ready: {issuedApprovalId}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Execution & Recovery */}
      {activeTab === 'execution' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 border border-white/10 bg-[#080c12] p-5">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
              EXECUTION TIMELINE
            </div>
            {!selectedExecution ? (
              <div className="py-4 text-xs text-slate-500">Execute a workflow to inspect step-by-step outputs, checksums, and postconditions.</div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2 font-mono-tabular text-xs">
                  <span>{selectedExecution.executionId}</span>
                  <span className={statusTone(selectedExecution.status)}>{selectedExecution.status}</span>
                </div>
                {selectedExecution.stepResults.map((sr) => (
                  <div key={sr.stepId} className="border-l-2 border-white/15 pl-3 py-1.5 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono-tabular text-slate-100">
                        {sr.stepId} ({sr.skillId}@{sr.skillVersion})
                      </span>
                      <span className={`font-mono-tabular text-[10px] ${statusTone(sr.status)}`}>{sr.status}</span>
                    </div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">
                      attempts={sr.attempts} · duration={sr.durationMs}ms · outputValid={String(sr.outputValid)} · postconditions={String(sr.postconditionsVerified)}
                    </div>
                    {sr.outputChecksum && (
                      <div className="font-mono-tabular text-[10px] text-cyan-400">checksum: {sr.outputChecksum}</div>
                    )}
                    {sr.error && <div className="text-[11px] text-rose-300">{sr.error}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4 border border-white/10 bg-[#080c12] p-5">
            <div className="flex items-center gap-2 font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
              <RotateCcw className="h-3.5 w-3.5" />
              RECOVERY & CHECKPOINT PREVIEW
            </div>
            {!recoveryPreview ? (
              <div className="py-4 text-xs text-slate-500">No recovery preview available yet.</div>
            ) : (
              <div className="space-y-2 font-mono-tabular text-xs text-slate-300">
                <div>CHECKPOINT: <span className="text-slate-100">{recoveryPreview.checkpointId ?? 'none'}</span></div>
                <div>COMPLETED STEPS: <span className="text-emerald-400">{recoveryPreview.completedStepIds.join(', ') || 'none'}</span></div>
                <div>REMAINING STEPS: <span className="text-amber-300">{recoveryPreview.stepsToExecute.join(', ') || 'none'}</span></div>
                <div>FRESH APPROVAL REQUIRED: <span className="text-cyan-300">{String(recoveryPreview.requiresFreshApproval)}</span></div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Governance & Pinning */}
      {activeTab === 'governance' && (
        <div className="overflow-x-auto border border-white/10 bg-[#080c12]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-500">
              <tr>
                <th className="px-4 py-2.5">SKILL</th>
                <th className="px-4 py-2.5">ORIGIN</th>
                <th className="px-4 py-2.5">STATE</th>
                <th className="px-4 py-2.5">PINNED</th>
                <th className="px-4 py-2.5">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {governanceRecords.map((rec) => (
                <tr key={`${rec.skillId}@${rec.version}`}>
                  <td className="px-4 py-3 font-mono-tabular text-slate-100">{rec.skillId}@{rec.version}</td>
                  <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-400">{rec.origin}</td>
                  <td className={`px-4 py-3 font-mono-tabular text-[10px] ${statusTone(rec.state)}`}>{rec.state}</td>
                  <td className="px-4 py-3 font-mono-tabular text-[11px] text-cyan-300">{rec.pinnedVersion ?? '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleGovernanceAction(rec.skillId, rec.version, 'approve')}
                        className="inline-flex items-center gap-1 border border-emerald-500/30 px-2 py-0.5 font-mono-tabular text-[10px] text-emerald-300 hover:bg-emerald-500/15"
                      >
                        <CheckCircle2 className="h-3 w-3" /> APPROVE
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGovernanceAction(rec.skillId, rec.version, 'pin')}
                        className="border border-cyan-500/30 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-300 hover:bg-cyan-500/15"
                      >
                        PIN
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGovernanceAction(rec.skillId, rec.version, 'disable')}
                        className="border border-amber-500/30 px-2 py-0.5 font-mono-tabular text-[10px] text-amber-300 hover:bg-amber-500/15"
                      >
                        DISABLE
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGovernanceAction(rec.skillId, rec.version, 'revoke')}
                        className="inline-flex items-center gap-1 border border-rose-500/30 px-2 py-0.5 font-mono-tabular text-[10px] text-rose-300 hover:bg-rose-500/15"
                      >
                        <XCircle className="h-3 w-3" /> REVOKE
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 5: History & Evidence */}
      {activeTab === 'evidence' && (
        <div className="space-y-4">
          <div className="overflow-x-auto border border-white/10 bg-[#080c12]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">EXECUTION</th>
                  <th className="px-4 py-2.5">WORKFLOW</th>
                  <th className="px-4 py-2.5">STATUS</th>
                  <th className="px-4 py-2.5">DURATION</th>
                  <th className="px-4 py-2.5">EXPORT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      No execution records yet. ({evidenceList.length} evidence bundles stored)
                    </td>
                  </tr>
                ) : (
                  history.map((h) => (
                    <tr key={h.executionId}>
                      <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-200">{h.executionId}</td>
                      <td className="px-4 py-3 text-slate-300">{h.workflowName}</td>
                      <td className={`px-4 py-3 font-mono-tabular text-[10px] ${statusTone(h.status)}`}>{h.status}</td>
                      <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-400">{h.durationMs} ms</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleExport(h.executionId, 'json')}
                            className="border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/10"
                          >
                            JSON
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExport(h.executionId, 'md')}
                            className="border border-cyan-500/35 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                          >
                            MD
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {exportPreview && (
            <div className="border border-white/10 bg-[#080c12] p-4 space-y-2">
              <div className="flex items-center justify-between font-mono-tabular text-[10px] text-cyan-400">
                <span>REDACTED EVIDENCE EXPORT ({exportPreview.format.toUpperCase()})</span>
                <button
                  type="button"
                  onClick={() => setExportPreview(null)}
                  className="text-slate-400 hover:text-slate-100"
                >
                  CLOSE
                </button>
              </div>
              <pre className="max-h-72 overflow-auto bg-[#04060a] p-3 font-mono-tabular text-[11px] text-slate-200">
                {exportPreview.content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
